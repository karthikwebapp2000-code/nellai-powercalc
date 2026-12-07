/* Firebase Authentication plus browser-local history and collection services. */
(function () {
  const config = window.POWERCALC_CONFIG?.firebase || {};
  const configured = Boolean(config.apiKey && config.projectId && config.appId);
  const GUEST_HISTORY = 'eb_guest_history';
  const GUEST_COLLECTIONS = 'eb_guest_collections';
  const legacyHistoryKey = 'nellaiPowerCalcHistory';
  const legacyCollectionsKey = 'nellaiPowerCalcCollections';
  const randomId = () => globalThis.crypto?.randomUUID?.() || `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const safeUid = (uid) => String(uid || '').replace(/[^A-Za-z0-9_-]/g, '_');
  const keyFor = (uid, type) => uid
    ? `eb_user_${safeUid(uid)}_${type}`
    : (type === 'history' ? GUEST_HISTORY : GUEST_COLLECTIONS);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const readArray = (key) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(value)) throw new Error('Stored data is not a list.');
      return value;
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(`Saved browser data in ${key} is unreadable; it was not removed.`);
      throw error;
    }
  };
  const writeArray = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  // Import the app's former guest-history key into the requested guest namespace once.
  // The old collection key is also retained as guest-only data; it is never copied into
  // an authenticated user's namespace.
  try {
    if (localStorage.getItem(GUEST_HISTORY) === null && localStorage.getItem(legacyHistoryKey)) {
      localStorage.setItem(GUEST_HISTORY, localStorage.getItem(legacyHistoryKey));
    }
    if (localStorage.getItem(GUEST_COLLECTIONS) === null && localStorage.getItem(legacyCollectionsKey)) {
      localStorage.setItem(GUEST_COLLECTIONS, localStorage.getItem(legacyCollectionsKey));
    }
  } catch (error) { console.error('Could not migrate legacy browser storage:', error); }

  // app.js currently reads/writes its old history key directly. Redirect those accesses
  // to eb_guest_history while leaving every unrelated localStorage key unchanged.
  try {
    const storage = window.localStorage;
    const prototype = Storage.prototype;
    const nativeGet = prototype.getItem;
    const nativeSet = prototype.setItem;
    const nativeRemove = prototype.removeItem;
    const oldGet = storage.getItem.bind(storage);
    const oldSet = storage.setItem.bind(storage);
    const oldRemove = storage.removeItem.bind(storage);
    const translate = (key) => key === legacyHistoryKey ? GUEST_HISTORY : key;
    prototype.getItem = function (key) {
      const actual = translate(String(key));
      let value = nativeGet.call(this, actual);
      if (String(key) === legacyHistoryKey && value === null) value = nativeGet.call(this, legacyHistoryKey);
      return value;
    };
    prototype.setItem = function (key, value) { return nativeSet.call(this, translate(String(key)), value); };
    prototype.removeItem = function (key) {
      nativeRemove.call(this, translate(String(key)));
      if (String(key) === legacyHistoryKey) nativeRemove.call(this, legacyHistoryKey);
    };
    // Keep references explicitly used above to avoid relying on patched methods during migration.
    void oldGet; void oldSet; void oldRemove;
  } catch (error) { console.error('Could not configure guest history storage alias:', error); }

  let auth = null;
  let currentUser = null;
  let authError = null;
  let firebaseApp = null;
  let firestoreSdk = null;
  let firestoreDb = null;
  let authModulePromise = Promise.resolve(null);
  const authListeners = new Set();
  let initialAuthReady;

  if (configured) {
    authModulePromise = Promise.all([
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js')
    ]).then(([appSdk, authSdk, dbSdk]) => {
      firebaseApp = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(config);
      auth = authSdk.getAuth(firebaseApp);
      firestoreSdk = dbSdk;
      firestoreDb = dbSdk.getFirestore(firebaseApp);
      initialAuthReady = new Promise((resolve) => {
        let first = true;
        authSdk.onAuthStateChanged(auth, async (user) => {
          currentUser = user;
          if (user) { try { await migrateGuestData(user.uid); } catch (error) { console.error('Guest data cloud migration failed; local data was preserved:', error); } }
          for (const listener of authListeners) listener(user);
          if (first) { first = false; resolve(user); }
        }, (error) => {
          authError = error;
          if (first) { first = false; resolve(null); }
          for (const listener of authListeners) listener(null, error);
        });
      });
      return authSdk;
    }).catch((error) => {
      authError = error;
      console.error('Firebase Authentication initialization failed:', error);
      return null;
    });
  } else {
    authError = new Error('Firebase Authentication is not configured in config.js.');
  }

  const authService = {
    async ready() {
      await authModulePromise;
      return initialAuthReady ? initialAuthReady : null;
    },
    onStateChanged(callback) {
      authListeners.add(callback);
      if (currentUser !== null) callback(currentUser);
      return () => authListeners.delete(callback);
    },
    async signIn(email, password) {
      const authSdk = await authModulePromise;
      if (!authSdk || !auth) throw authError || new Error('Firebase Authentication is unavailable.');
      return authSdk.signInWithEmailAndPassword(auth, email, password);
    },
    async signUp(email, password) {
      const authSdk = await authModulePromise;
      if (!authSdk || !auth) throw authError || new Error('Firebase Authentication is unavailable.');
      return authSdk.createUserWithEmailAndPassword(auth, email, password);
    },
    async signOut() {
      const authSdk = await authModulePromise;
      if (!authSdk || !auth) throw authError || new Error('Firebase Authentication is unavailable.');
      return authSdk.signOut(auth);
    },
    async resetPassword(email) {
      const authSdk = await authModulePromise;
      if (!authSdk || !auth) throw authError || new Error('Firebase Authentication is unavailable.');
      return authSdk.sendPasswordResetEmail(auth, email);
    }
  };

  function activeUid() { return currentUser?.uid || null; }
  function historyServiceFor(uid = activeUid()) {
    const key = keyFor(uid, 'history');
    return {
      list() { return readArray(key).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))); },
      create(record) {
        if (!record || typeof record !== 'object') throw new Error('Calculation data is missing.');
        const rows = readArray(key);
        const entry = { ...clone(record), id: String(record.id || randomId()), createdAt: record.createdAt || new Date().toISOString() };
        const existing = rows.findIndex((item) => item.id === entry.id);
        if (existing >= 0) rows.splice(existing, 1);
        rows.unshift(entry);
        writeArray(key, rows.slice(0, 2000));
        return entry;
      },
      update(id, changes) {
        const rows = readArray(key);
        const index = rows.findIndex((item) => item.id === id);
        if (index < 0) throw new Error('That calculation no longer exists.');
        rows[index] = { ...rows[index], ...clone(changes), id, updatedAt: new Date().toISOString() };
        writeArray(key, rows);
        return rows[index];
      },
      delete(id) { writeArray(key, readArray(key).filter((item) => item.id !== id)); }
    };
  }
  function collectionServiceFor(uid = activeUid()) {
    const key = keyFor(uid, 'collections');
    return {
      list() { return readArray(key).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))); },
      create(value) {
        const name = String(value?.name || '').trim();
        if (!name) throw new Error('Enter a collection name.');
        const rows = readArray(key);
        const item = {
          id: String(value.id || randomId()), name: name.slice(0, 100),
          recordIds: [...new Set((Array.isArray(value.recordIds) ? value.recordIds : []).map(String))],
          createdAt: value.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        if (rows.some((entry) => entry.id === item.id)) throw new Error('A collection with that ID already exists.');
        rows.unshift(item);
        writeArray(key, rows);
        return item;
      },
      update(id, changes) {
        const rows = readArray(key);
        const index = rows.findIndex((item) => item.id === id);
        if (index < 0) throw new Error('That collection no longer exists.');
        const patch = {};
        if (typeof changes.name === 'string') {
          const name = changes.name.trim();
          if (!name) throw new Error('Enter a collection name.');
          patch.name = name.slice(0, 100);
        }
        if (Array.isArray(changes.recordIds)) patch.recordIds = [...new Set(changes.recordIds.map(String))];
        rows[index] = { ...rows[index], ...patch, updatedAt: new Date().toISOString() };
        writeArray(key, rows);
        return rows[index];
      },
      delete(id) { writeArray(key, readArray(key).filter((item) => item.id !== id)); }
    };
  }

  const localHistoryService = {
    list() { return historyServiceFor().list(); },
    create(record) { return historyServiceFor().create(record); },
    update(id, changes) { return historyServiceFor().update(id, changes); },
    delete(id) { return historyServiceFor().delete(id); }
  };
  const localCollectionService = {
    list() { return collectionServiceFor().list(); },
    create(value) { return collectionServiceFor().create(value); },
    update(id, changes) { return collectionServiceFor().update(id, changes); },
    delete(id) { return collectionServiceFor().delete(id); },
    listHistory() { return historyServiceFor().list(); }
  };

  async function cloudList(type, uid = activeUid()) {
    if (!uid || !firestoreSdk || !firestoreDb) throw new Error('Sign in to use cloud storage.');
    const ref = firestoreSdk.collection(firestoreDb, 'users', uid, type);
    // Sort client-side so older documents without updatedAt are still visible.
    const snapshot = await firestoreSdk.getDocs(ref);
    return snapshot.docs
      .map((entry) => ({ id: entry.id, ...entry.data() }))
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  }
  async function cloudWrite(type, id, value, uid = activeUid()) {
    if (!uid || !firestoreSdk || !firestoreDb) throw new Error('Sign in to use cloud storage.');
    const documentId = String(id || randomId());
    const ref = firestoreSdk.doc(firestoreDb, 'users', uid, type, documentId);
    await firestoreSdk.setDoc(ref, {
      ...clone(value), id: documentId, updatedAt: new Date().toISOString()
    }, { merge: true });
    // Confirm the server accepted the write before reporting success to the UI.
    const saved = await firestoreSdk.getDoc(ref);
    if (!saved.exists()) throw new Error('Firestore write could not be verified. Please try again.');
  }
  async function migrateStoredArray(key, type, uid) {
    const original = readArray(key);
    const normalized = original.map((item) => ({ ...item, id: String(item.id || randomId()) }));
    // Persist generated IDs locally so retries are idempotent and never duplicate records.
    if (normalized.some((item, index) => item.id !== original[index]?.id)) writeArray(key, normalized);
    for (const item of normalized) {
      await cloudWrite(type, item.id, item, uid);
      const saved = await firestoreSdk.getDoc(firestoreSdk.doc(firestoreDb, 'users', uid, type, item.id));
      if (!saved.exists()) throw new Error(`A saved ${type} record could not be verified in Firestore.`);
    }
  }
  async function migrateGuestData(uid) {
    if (!uid || !firestoreSdk || !firestoreDb) return;
    // Preserve browser records and copy both guest and older account-scoped records.
    await migrateStoredArray(GUEST_HISTORY, 'calculations', uid);
    await migrateStoredArray(GUEST_COLLECTIONS, 'collections', uid);
    await migrateStoredArray(keyFor(uid, 'history'), 'calculations', uid);
    await migrateStoredArray(keyFor(uid, 'collections'), 'collections', uid);
  }
  const cloudHistoryService = {
    async list() { return cloudList('calculations'); },
    async create(record) {
      if (!record || typeof record !== 'object') throw new Error('Calculation data is missing.');
      const id = String(record.id || randomId());
      await cloudWrite('calculations', id, { ...record, id, createdAt: record.createdAt || new Date().toISOString() });
      return { ...record, id };
    },
    async delete(id) {
      const uid = activeUid();
      if (!uid || !firestoreSdk || !firestoreDb) throw new Error('Sign in to use cloud storage.');
      await firestoreSdk.deleteDoc(firestoreSdk.doc(firestoreDb, 'users', uid, 'calculations', String(id)));
    }
  };
  const cloudCollectionService = {
    async list() { return cloudList('collections'); },
    async create(value) {
      const name = String(value?.name || '').trim();
      if (!name) throw new Error('Enter a collection name.');
      const id = String(value.id || randomId());
      const item = { id, name: name.slice(0, 100), recordIds: [...new Set((Array.isArray(value.recordIds) ? value.recordIds : []).map(String))], createdAt: value.createdAt || new Date().toISOString() };
      await cloudWrite('collections', id, item);
      return item;
    },
    async update(id, changes) {
      const patch = {};
      if (typeof changes.name === 'string') {
        const name = changes.name.trim();
        if (!name) throw new Error('Enter a collection name.');
        patch.name = name.slice(0, 100);
      }
      if (Array.isArray(changes.recordIds)) patch.recordIds = [...new Set(changes.recordIds.map(String))];
      await cloudWrite('collections', id, patch);
      return { id, ...patch };
    },
    async delete(id) {
      const uid = activeUid();
      if (!uid || !firestoreSdk || !firestoreDb) throw new Error('Sign in to use cloud storage.');
      await firestoreSdk.deleteDoc(firestoreSdk.doc(firestoreDb, 'users', uid, 'collections', String(id)));
    },
    async listHistory() { return cloudHistoryService.list(); }
  };
  const api = {
    app: null,
    get auth() { return { get currentUser() { return currentUser; } }; },
    authService, historyService: localHistoryService, collectionService: localCollectionService,
    getStorageKey: keyFor,
    firestore: { history: cloudHistoryService, collections: cloudCollectionService, migrateGuestData }
  };
  window.powercalcServices = api;

  const authErrorText = (error) => {
    const messages = {
      'auth/invalid-email': 'Enter a valid email address.',
      'auth/user-disabled': 'This account has been disabled.',
      'auth/user-not-found': 'No account was found for that email.',
      'auth/wrong-password': 'The email or password is incorrect.',
      'auth/invalid-credential': 'The email or password is incorrect.',
      'auth/email-already-in-use': 'An account already exists for that email.',
      'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
      'auth/too-many-requests': 'Too many attempts. Wait a little and try again.'
    };
    return messages[error?.code] || error?.message || 'Firebase Authentication failed.';
  };
  const asUser = (user) => user ? { id: user.uid, uid: user.uid, email: user.email || null, user_metadata: { email: user.email || null } } : null;
  const asSession = (user) => user ? { user: asUser(user), access_token: null } : null;
  function createClient() {
    const authApi = {
      async getSession() {
        const user = await authService.ready();
        return { data: { session: asSession(user) }, error: null };
      },
      onAuthStateChange(callback) {
        const unsubscribe = authService.onStateChanged((user, error) => callback(user ? 'SIGNED_IN' : 'SIGNED_OUT', asSession(user), error));
        return { data: { subscription: { unsubscribe } } };
      },
      async signOut() { try { await authService.signOut(); return { error: null }; } catch (error) { return { error: { message: authErrorText(error) } }; } },
      async signUp({ email, password }) { try { const result = await authService.signUp(email, password); return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null }; } catch (error) { return { data: null, error: { message: authErrorText(error) } }; } },
      async signInWithPassword({ email, password }) { try { const result = await authService.signIn(email, password); return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null }; } catch (error) { return { data: null, error: { message: authErrorText(error) } }; } }
    };
    return {
      auth: authApi,
      from(name) {
        if (name !== 'calculations') throw new Error('Unsupported local history collection.');
        let limit = 200;
        const query = {
          select() { return query; }, order() { return query; }, limit(value) { limit = Math.max(1, Math.min(Number(value) || 200, 2000)); return query; },
          async insert(record) { try { if (currentUser) await cloudHistoryService.create(record.payload); else localHistoryService.create(record.payload); return { error: null }; } catch (error) { return { error: { message: error.message } }; } },
          then(resolve, reject) {
            try {
              const load = currentUser ? cloudHistoryService.list() : Promise.resolve(localHistoryService.list());
              return load.then((items) => ({ data: items.slice(0, limit).map((payload) => ({ id: payload.id, payload, created_at: payload.createdAt })), error: null })).then(resolve, reject);
            } catch (error) { return Promise.resolve({ data: null, error: { message: error.message } }).then(resolve, reject); }
          }
        };
        return query;
      }
    };
  }
  window.supabase = { createClient };
  window.POWERCALC_CONFIG = window.POWERCALC_CONFIG || {};
  window.POWERCALC_CONFIG.supabaseUrl = 'local-storage-auth-adapter';
  window.POWERCALC_CONFIG.supabaseAnonKey = 'local-storage-auth-adapter';

  function installCollectionsUI() {
    const historyList = document.getElementById('historyList');
    if (!historyList || document.getElementById('savedCollections')) return;
    const root = document.createElement('section');
    root.className = 'card';
    root.id = 'savedCollections';
    root.innerHTML = `
      <div class="card-header"><h2>Saved collections</h2><span class="chip" id="collectionStorageMode">This device</span></div>
      <p class="field-note" id="collectionStatus" role="status" aria-live="polite"></p>
      <form id="collectionForm"><label for="collectionName">Collection name</label>
        <input id="collectionName" maxlength="100" required placeholder="For example, Monthly bills" />
        <label for="collectionRecords">Calculations to include</label>
        <select id="collectionRecords" multiple size="4" aria-label="Select calculations for this collection"></select>
        <button class="calculate" type="submit">Save collection</button>
      </form>
      <div id="collectionList" class="history-list" aria-live="polite"><p class="empty-state">Loading collections…</p></div>`;
    historyList.parentNode.append(root);
    const form = root.querySelector('#collectionForm');
    const status = root.querySelector('#collectionStatus');
    const collectionList = root.querySelector('#collectionList');
    const recordsSelect = root.querySelector('#collectionRecords');
    const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const history = () => localHistoryService.list();

    async function updateRecordOptions(uid) {
      const bills = uid ? await cloudHistoryService.list() : history();
      recordsSelect.innerHTML = bills.map((bill) => `<option value="${escape(bill.id)}">${escape(bill.state || 'Calculation')} · ${Number(bill.units || 0)} kWh · ${escape(bill.period || '')}</option>`).join('');
    }
    async function refresh() {
      const uid = activeUid();
      try {
        await updateRecordOptions(uid);
        const items = uid ? await cloudCollectionService.list() : collectionServiceFor(null).list();
        root.querySelector('#collectionStorageMode').textContent = uid ? 'Cloud account' : 'This device';
        status.textContent = uid ? 'Connected to Firestore. Collections are loaded from your private account.' : 'Saved on this device in guest browser storage. Sign in to sync.';
        if (!items.length) { collectionList.innerHTML = '<p class="empty-state">No saved collections yet.</p>'; return; }
        const bills = uid ? await cloudHistoryService.list() : historyServiceFor(null).list();
        collectionList.innerHTML = items.map((item) => `
          <article class="history-item collection-item" data-collection="${escape(item.id)}">
            <div class="collection-main"><strong>${escape(item.name)}</strong><small>${(item.recordIds || []).length} calculation(s)</small>
              <label for="members-${escape(item.id)}">Calculations in this collection</label>
              <select id="members-${escape(item.id)}" class="collection-members" multiple size="4" data-id="${escape(item.id)}">
                ${bills.map((bill) => `<option value="${escape(bill.id)}" ${(item.recordIds || []).includes(bill.id) ? 'selected' : ''}>${escape(bill.state || 'Calculation')} · ${Number(bill.units || 0)} kWh</option>`).join('')}
              </select>
            </div>
            <div><button class="history-load collection-rename" data-id="${escape(item.id)}" type="button">Rename</button>
              <button class="history-load collection-update" data-id="${escape(item.id)}" type="button">Update calculations</button>
              <button class="history-load collection-delete" data-id="${escape(item.id)}" type="button">Delete</button></div>
          </article>`).join('');
        collectionList.querySelectorAll('.collection-rename').forEach((button) => button.addEventListener('click', async () => {
          const item = items.find((entry) => entry.id === button.dataset.id);
          const name = prompt('Collection name', item?.name || '');
          if (!name || !name.trim()) return;
          try { if (uid) await cloudCollectionService.update(item.id, { name }); else collectionServiceFor(null).update(item.id, { name }); await refresh(); }
          catch (error) { status.textContent = `Could not rename collection: ${error.message}`; }
        }));
        collectionList.querySelectorAll('.collection-update').forEach((button) => button.addEventListener('click', async () => {
          const select = collectionList.querySelector(`.collection-members[data-id="${CSS.escape(button.dataset.id)}"]`);
          try { const changes = { recordIds: [...select.selectedOptions].map((option) => option.value) }; if (uid) await cloudCollectionService.update(button.dataset.id, changes); else collectionServiceFor(null).update(button.dataset.id, changes); await refresh(); }
          catch (error) { status.textContent = `Could not update calculations: ${error.message}`; }
        }));
        collectionList.querySelectorAll('.collection-delete').forEach((button) => button.addEventListener('click', async () => {
          if (!confirm('Delete this saved collection? Its calculations will remain in history.')) return;
          try { if (uid) await cloudCollectionService.delete(button.dataset.id); else collectionServiceFor(null).delete(button.dataset.id); await refresh(); }
          catch (error) { status.textContent = `Could not delete collection: ${error.message}`; }
        }));
      } catch (error) {
        status.textContent = `Could not load collections: ${error.message}`;
        collectionList.innerHTML = '<p class="empty-state">Collections could not be loaded.</p>';
      }
    }
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Saving collection…';
      try {
        const uid = activeUid();
        const value = {
          name: root.querySelector('#collectionName').value,
          recordIds: [...recordsSelect.selectedOptions].map((option) => option.value)
        };
        if (uid) await cloudCollectionService.create(value); else collectionServiceFor(null).create(value);
        form.reset();
        status.textContent = uid ? 'Collection saved to Firebase Cloud Firestore.' : 'Collection saved on this device.';
        await refresh();
      } catch (error) { status.textContent = `Could not save collection: ${error.message}`; }
      finally { button.disabled = false; }
    });
    api.collectionsUI = { refresh };
    refresh();
  }

  authService.onStateChanged(() => {
    // Account-specific key selection is synchronous, so no previous user's data remains
    // in the collection view while the new namespace is loaded.
    if (api.collectionsUI) api.collectionsUI.refresh();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installCollectionsUI, { once: true });
  else installCollectionsUI();
})();
