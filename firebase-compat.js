/*
 * Firebase modular-SDK services behind the small compatibility API used by app.js.
 * Auth and Firestore use the same Firebase 10.12.2 modular SDK version. The browser
 * configuration is public; no Admin SDK or service-account credentials belong here.
 */
(function () {
  const firebaseConfig = window.POWERCALC_CONFIG?.firebase || {};
  const configured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
  const HISTORY_KEY = 'nellaiPowerCalcHistory';
  const COLLECTIONS_KEY = 'nellaiPowerCalcCollections';
  const COLLECTION_LIMIT = 200;
  const errorMessage = (error) => {
    const messages = {
      'auth/invalid-email': 'Enter a valid email address.',
      'auth/user-disabled': 'This account has been disabled.',
      'auth/user-not-found': 'No account was found for that email.',
      'auth/wrong-password': 'The email or password is incorrect.',
      'auth/invalid-credential': 'The email or password is incorrect.',
      'auth/email-already-in-use': 'An account already exists for that email.',
      'auth/weak-password': 'Choose a stronger password (at least 8 characters).',
      'auth/too-many-requests': 'Too many attempts. Wait a little and try again.',
      'permission-denied': 'Firebase denied access. Check the deployed Firestore rules.',
      'unavailable': 'Firebase is temporarily unavailable. Your local data has been kept.'
    };
    return messages[error?.code] || error?.message || 'Firebase operation failed.';
  };
  const readLocal = (key) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(value)) throw new Error(`${key} must contain a list.`);
      return value;
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error(`Could not read local saved data (${key}). It has not been removed.`);
      throw error;
    }
  };
  const writeLocal = (key, items) => localStorage.setItem(key, JSON.stringify(items));
  const stableId = (value) => {
    const id = String(value || '').trim();
    if (!id) throw new Error('A saved record is missing its stable ID. Local data was kept.');
    const safe = id.replaceAll('/', '%2F');
    if (safe.length > 1400) throw new Error('A saved record ID is too long. Local data was kept.');
    return safe;
  };
  const timeString = (value, fallback) => {
    if (typeof value === 'string' && value) return value;
    if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    return fallback;
  };
  const clone = (value) => JSON.parse(JSON.stringify(value));

  let api = null;
  let initializationError = null;
  let modulesReady = Promise.resolve(null);
  let authReadyPromise = null;
  let currentUser = null;
  let observedUid = null;
  let migrationNotice = '';

  if (configured) {
    modulesReady = Promise.all([
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js')
    ]).then(([appSdk, authSdk, storeSdk]) => {
      const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(firebaseConfig);
      const auth = authSdk.getAuth(app);
      const db = storeSdk.getFirestore(app);
      const firstAuthState = new Promise((resolve) => {
        const unsubscribe = authSdk.onAuthStateChanged(auth, (user) => {
          currentUser = user;
          unsubscribe();
          resolve(user);
        }, (error) => {
          initializationError = error;
          unsubscribe();
          resolve(null);
        });
      });
      authReadyPromise = firstAuthState;

      const userHistory = (uid) => storeSdk.collection(db, 'users', uid, 'history');
      const userCollections = (uid) => storeSdk.collection(db, 'users', uid, 'collections');
      const signedUid = () => {
        if (!auth.currentUser) throw new Error('Sign in before accessing cloud data.');
        return auth.currentUser.uid;
      };
      const sortedDocs = (snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));

      async function listHistory(uid = signedUid(), limit = COLLECTION_LIMIT) {
        if (uid !== signedUid()) throw new Error('The active account changed. Reload your data.');
        const request = storeSdk.query(userHistory(uid), storeSdk.orderBy('createdAt', 'desc'), storeSdk.limit(limit));
        const rows = sortedDocs(await storeSdk.getDocs(request));
        return rows.map((row) => ({ ...(row.payload || {}), id: row.id, createdAt: row.createdAt || row.payload?.createdAt || null }));
      }

      async function saveHistory(bill) {
        const uid = signedUid();
        if (!bill || typeof bill !== 'object') throw new Error('Calculation data is missing.');
        const id = stableId(bill.id);
        const ref = storeSdk.doc(userHistory(uid), id);
        const previous = await storeSdk.getDoc(ref);
        const now = new Date().toISOString();
        const createdAt = previous.exists() ? previous.data().createdAt : (bill.createdAt || now);
        await storeSdk.setDoc(ref, {
          payload: clone(bill),
          createdAt: timeString(createdAt, now),
          updatedAt: now
        }, { merge: true });
      }

      async function updateHistory(id, changes) {
        const uid = signedUid();
        const ref = storeSdk.doc(userHistory(uid), stableId(id));
        const existing = await storeSdk.getDoc(ref);
        if (!existing.exists()) throw new Error('That calculation no longer exists.');
        const payload = { ...existing.data().payload, ...changes, id };
        await storeSdk.updateDoc(ref, { payload, updatedAt: new Date().toISOString() });
      }

      async function deleteHistory(id) {
        const uid = signedUid();
        await storeSdk.deleteDoc(storeSdk.doc(userHistory(uid), stableId(id)));
      }

      async function listCollections(uid = signedUid()) {
        if (uid !== signedUid()) throw new Error('The active account changed. Reload your data.');
        const request = storeSdk.query(userCollections(uid), storeSdk.orderBy('updatedAt', 'desc'));
        return sortedDocs(await storeSdk.getDocs(request));
      }

      async function saveCollection(collection) {
        const uid = signedUid();
        if (!collection || typeof collection.name !== 'string' || !collection.name.trim()) throw new Error('Enter a collection name.');
        const id = stableId(collection.id || crypto.randomUUID());
        const ref = storeSdk.doc(userCollections(uid), id);
        const previous = await storeSdk.getDoc(ref);
        const now = new Date().toISOString();
        await storeSdk.setDoc(ref, {
          name: collection.name.trim().slice(0, 100),
          recordIds: [...new Set((Array.isArray(collection.recordIds) ? collection.recordIds : []).map(stableId))],
          createdAt: previous.exists() ? previous.data().createdAt : (collection.createdAt || now),
          updatedAt: now
        }, { merge: true });
        return id;
      }

      async function updateCollection(id, changes) {
        const uid = signedUid();
        const ref = storeSdk.doc(userCollections(uid), stableId(id));
        const patch = { updatedAt: new Date().toISOString() };
        if (typeof changes.name === 'string') patch.name = changes.name.trim().slice(0, 100);
        if (Array.isArray(changes.recordIds)) patch.recordIds = [...new Set(changes.recordIds.map(stableId))];
        await storeSdk.updateDoc(ref, patch);
      }

      async function deleteCollection(id) {
        const uid = signedUid();
        await storeSdk.deleteDoc(storeSdk.doc(userCollections(uid), stableId(id)));
      }

      async function migrateGuestData(uid) {
        migrationNotice = '';
        const guestHistory = readLocal(HISTORY_KEY);
        const guestCollections = readLocal(COLLECTIONS_KEY);
        if (!guestHistory.length && !guestCollections.length) return;

        // Read destination datasets before writes. Existing account documents always win
        // ID conflicts; no guest write overwrites an existing account record.
        const [nestedHistorySnapshot, nestedCollectionsSnapshot] = await Promise.all([
          storeSdk.getDocs(userHistory(uid)),
          storeSdk.getDocs(userCollections(uid))
        ]);
        const knownHistory = new Map(sortedDocs(nestedHistorySnapshot).map((row) => [row.id, row]));
        const knownCollections = new Map(sortedDocs(nestedCollectionsSnapshot).map((row) => [row.id, row]));

        // Preserve this app version's previous Firestore history path as a migration source.
        const legacySnapshot = await storeSdk.getDocs(storeSdk.query(
          storeSdk.collection(db, 'calculations'), storeSdk.where('user_id', '==', uid)
        ));
        for (const legacy of sortedDocs(legacySnapshot)) {
          if (!legacy.payload || typeof legacy.payload !== 'object') continue;
          const id = stableId(legacy.payload.id || legacy.id);
          if (!knownHistory.has(id)) {
            knownHistory.set(id, {
              payload: legacy.payload,
              createdAt: timeString(legacy.created_at || legacy.payload.createdAt, new Date().toISOString()),
              updatedAt: timeString(legacy.created_at, new Date().toISOString())
            });
          }
        }

        const historyToWrite = [];
        for (const bill of guestHistory) {
          if (!bill || typeof bill !== 'object' || !bill.id) throw new Error('A guest calculation is invalid. Local history was kept.');
          const id = stableId(bill.id);
          if (!knownHistory.has(id)) {
            const createdAt = timeString(bill.createdAt, new Date().toISOString());
            historyToWrite.push({ id, data: { payload: bill, createdAt, updatedAt: createdAt } });
            knownHistory.set(id, { payload: bill, createdAt, updatedAt: createdAt });
          }
        }

        const collectionToWrite = [];
        for (const collection of guestCollections) {
          if (!collection || typeof collection !== 'object' || !collection.id || typeof collection.name !== 'string') {
            throw new Error('A guest collection is invalid. Local collections were kept.');
          }
          const id = stableId(collection.id);
          if (!knownCollections.has(id)) {
            const createdAt = timeString(collection.createdAt, new Date().toISOString());
            const recordIds = [...new Set((Array.isArray(collection.recordIds) ? collection.recordIds : []).map(stableId))];
            collectionToWrite.push({ id, data: { name: collection.name.slice(0, 100), recordIds, createdAt, updatedAt: timeString(collection.updatedAt, createdAt) } });
            knownCollections.set(id, collection);
          }
        }

        // Firestore batches cap at 500 operations; use smaller chunks. Local data is
        // removed only after every batch commits successfully, so retry is idempotent.
        const writes = [
          ...historyToWrite.map((item) => ({ ref: storeSdk.doc(userHistory(uid), item.id), data: item.data })),
          ...collectionToWrite.map((item) => ({ ref: storeSdk.doc(userCollections(uid), item.id), data: item.data }))
        ];
        for (let offset = 0; offset < writes.length; offset += 400) {
          const batch = storeSdk.writeBatch(db);
          writes.slice(offset, offset + 400).forEach((item) => batch.set(item.ref, item.data, { merge: false }));
          await batch.commit();
        }
        // Verify all guest IDs exist before clearing either local dataset.
        const [verifyHistory, verifyCollections] = await Promise.all([
          storeSdk.getDocs(userHistory(uid)),
          storeSdk.getDocs(userCollections(uid))
        ]);
        const historyIds = new Set(verifyHistory.docs.map((item) => item.id));
        const collectionIds = new Set(verifyCollections.docs.map((item) => item.id));
        if (guestHistory.some((item) => !historyIds.has(stableId(item.id))) || guestCollections.some((item) => !collectionIds.has(stableId(item.id)))) {
          throw new Error('Migration verification did not find every saved item. Guest data was retained for retry.');
        }
        localStorage.removeItem(HISTORY_KEY);
        localStorage.removeItem(COLLECTIONS_KEY);
      }

      const authService = {
        ready: () => authReadyPromise,
        onStateChanged(callback) {
          return authSdk.onAuthStateChanged(auth, async (user) => {
            currentUser = user;
            const nextUid = user?.uid || null;
            const previousUid = observedUid;
            observedUid = nextUid;
            if (nextUid && nextUid !== previousUid) {
              try { await migrateGuestData(nextUid); }
              catch (error) {
                migrationNotice = `Guest data has not been removed and will be available to retry: ${errorMessage(error)}`;
                console.error('Guest data migration failed:', error);
              }
            }
            callback(user, { previousUid, migrationNotice });
          });
        },
        signIn: (email, password) => authSdk.signInWithEmailAndPassword(auth, email, password),
        signUp: (email, password) => authSdk.createUserWithEmailAndPassword(auth, email, password),
        signOut: () => authSdk.signOut(auth),
        resetPassword: (email) => authSdk.sendPasswordResetEmail(auth, email)
      };

      const historyService = {
        list: listHistory,
        create: saveHistory,
        update: updateHistory,
        delete: deleteHistory
      };
      const collectionService = {
        list: listCollections,
        create: saveCollection,
        update: updateCollection,
        delete: deleteCollection,
        async listGuest() { return readLocal(COLLECTIONS_KEY); },
        async createGuest(value) {
          const rows = readLocal(COLLECTIONS_KEY);
          const entry = { id: value.id || crypto.randomUUID(), name: value.name.trim().slice(0, 100), recordIds: [...new Set(value.recordIds || [])], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
          rows.unshift(entry); writeLocal(COLLECTIONS_KEY, rows); return entry;
        },
        async updateGuest(id, changes) {
          const rows = readLocal(COLLECTIONS_KEY);
          const index = rows.findIndex((item) => item.id === id);
          if (index < 0) throw new Error('That collection no longer exists.');
          rows[index] = { ...rows[index], ...changes, updatedAt: new Date().toISOString() };
          writeLocal(COLLECTIONS_KEY, rows); return rows[index];
        },
        async deleteGuest(id) { writeLocal(COLLECTIONS_KEY, readLocal(COLLECTIONS_KEY).filter((item) => item.id !== id)); }
      };

      api = { app, auth, db, authService, historyService, collectionService, migrateGuestData, serverTimestamp: storeSdk.serverTimestamp };
      window.powercalcServices = api;
      return api;
    }).catch((error) => {
      initializationError = error;
      console.error('Firebase initialization failed:', error);
      return null;
    });
  } else {
    initializationError = new Error('Firebase is not configured in config.js.');
  }

  const failure = (error) => ({ data: null, error: { message: errorMessage(error) } });
  const asUser = (user) => user ? { id: user.uid, uid: user.uid, email: user.email || null, user_metadata: { email: user.email || null } } : null;
  const asSession = (user) => user ? { user: asUser(user), access_token: null } : null;

  function createClient() {
    const authApi = {
      async getSession() {
        const services = await modulesReady;
        if (!services) return { data: { session: null }, error: initializationError ? { message: errorMessage(initializationError) } : null };
        const user = await services.authService.ready();
        return { data: { session: asSession(user) }, error: null };
      },
      onAuthStateChange(callback) {
        let unsubscribe = () => {};
        modulesReady.then((services) => {
          if (!services) return;
          unsubscribe = services.authService.onStateChanged((user, metadata) => {
            callback(user ? 'SIGNED_IN' : 'SIGNED_OUT', asSession(user), metadata);
          });
        });
        return { data: { subscription: { unsubscribe: () => unsubscribe() } } };
      },
      async signOut() {
        try { const services = await modulesReady; if (!services) throw initializationError; await services.authService.signOut(); return { error: null }; }
        catch (error) { return { error: { message: errorMessage(error) } }; }
      },
      async signUp({ email, password }) {
        try { const services = await modulesReady; if (!services) throw initializationError; const result = await services.authService.signUp(email, password); return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null }; }
        catch (error) { return failure(error); }
      },
      async signInWithPassword({ email, password }) {
        try { const services = await modulesReady; if (!services) throw initializationError; const result = await services.authService.signIn(email, password); return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null }; }
        catch (error) { return failure(error); }
      }
    };

    return {
      auth: authApi,
      from(collectionName) {
        if (collectionName !== 'calculations') throw new Error('Unsupported Firebase history collection.');
        let requestedLimit = COLLECTION_LIMIT;
        const query = {
          select() { return query; },
          order() { return query; },
          limit(value) { requestedLimit = Math.min(Math.max(Number(value) || COLLECTION_LIMIT, 1), COLLECTION_LIMIT); return query; },
          async insert(record) {
            try {
              const services = await modulesReady;
              if (!services || !services.auth.currentUser) throw initializationError || new Error('Sign in to save calculations.');
              await services.historyService.create(record.payload);
              return { error: null };
            } catch (error) { return { error: { message: errorMessage(error) } }; }
          },
          then(resolve, reject) {
            const result = (async () => {
              try {
                const services = await modulesReady;
                if (!services) throw initializationError || new Error('Firebase is not configured.');
                await services.authService.ready();
                if (!services.auth.currentUser) return { data: null, error: null };
                const rows = await services.historyService.list(services.auth.currentUser.uid, requestedLimit);
                return { data: rows.map((payload) => ({ id: payload.id, payload, created_at: payload.createdAt })), error: null };
              } catch (error) { return { data: null, error: { message: errorMessage(error) } }; }
            })();
            return result.then(resolve, reject);
          }
        };
        return query;
      }
    };
  }

  // Keep the existing app.js call surface while removing all Supabase dependencies.
  window.supabase = { createClient };
  window.POWERCALC_CONFIG = window.POWERCALC_CONFIG || {};
  window.POWERCALC_CONFIG.supabaseUrl = 'firebase-modular-compat';
  window.POWERCALC_CONFIG.supabaseAnonKey = 'firebase-modular-compat';

  function installCollectionsUI() {
    const historyList = document.getElementById('historyList');
    if (!historyList || document.getElementById('savedCollections')) return;
    const root = document.createElement('section');
    root.className = 'card';
    root.id = 'savedCollections';
    root.innerHTML = `
      <div class="card-header"><h2>Saved collections</h2><span class="chip">Sync</span></div>
      <p class="field-note" id="collectionStatus" role="status" aria-live="polite">Collections are saved in this browser or synced to your signed-in account.</p>
      <form id="collectionForm">
        <label for="collectionName">Collection name</label>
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

    function updateRecordOptions() {
      const bills = typeof state !== 'undefined' && Array.isArray(state.history) ? state.history : [];
      recordsSelect.innerHTML = bills.map((bill) => `<option value="${escape(bill.id)}">${escape(bill.state || 'Calculation')} · ${Number(bill.units || 0)} kWh · ${escape(bill.period || '')}</option>`).join('');
    }
    async function refresh() {
      if (!api) { collectionList.innerHTML = '<p class="empty-state">Collections are available after Firebase initializes.</p>'; return; }
      updateRecordOptions();
      const user = api.auth.currentUser;
      try {
        const items = user ? await api.collectionService.list(user.uid) : await api.collectionService.listGuest();
        status.textContent = migrationNotice || (user ? 'Collections sync to your Firebase account.' : 'Collections are saved in this browser. Sign in to sync them.');
        if (!items.length) { collectionList.innerHTML = '<p class="empty-state">No saved collections yet.</p>'; return; }
        collectionList.innerHTML = items.map((item) => `<article class="history-item"><div><strong>${escape(item.name)}</strong><small>${(item.recordIds || []).length} calculation(s)</small></div><div><button class="history-load collection-edit" data-id="${escape(item.id)}" type="button">Edit name</button> <button class="history-load collection-delete" data-id="${escape(item.id)}" type="button">Delete</button></div></article>`).join('');
        collectionList.querySelectorAll('.collection-edit').forEach((button) => button.addEventListener('click', async () => {
          const item = items.find((entry) => entry.id === button.dataset.id);
          const name = prompt('Collection name', item?.name || '');
          if (!name || !name.trim()) return;
          try { user ? await api.collectionService.update(item.id, { name }) : await api.collectionService.updateGuest(item.id, { name }); await refresh(); }
          catch (error) { status.textContent = `Could not update collection: ${errorMessage(error)}`; }
        }));
        collectionList.querySelectorAll('.collection-delete').forEach((button) => button.addEventListener('click', async () => {
          if (!confirm('Delete this saved collection? Its calculation history will not be deleted.')) return;
          try { user ? await api.collectionService.delete(button.dataset.id) : await api.collectionService.deleteGuest(button.dataset.id); await refresh(); }
          catch (error) { status.textContent = `Could not delete collection: ${errorMessage(error)}`; }
        }));
      } catch (error) { status.textContent = `Could not load collections: ${errorMessage(error)}`; collectionList.innerHTML = '<p class="empty-state">Collections could not be loaded. Please retry.</p>'; }
    }
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = root.querySelector('#collectionName').value.trim();
      const recordIds = [...recordsSelect.selectedOptions].map((option) => option.value);
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      status.textContent = 'Saving collection…';
      try {
        if (api.auth.currentUser) await api.collectionService.create({ name, recordIds });
        else await api.collectionService.createGuest({ name, recordIds });
        form.reset();
        status.textContent = 'Collection saved.';
        await refresh();
      } catch (error) { status.textContent = `Could not save collection: ${errorMessage(error)}`; }
      finally { button.disabled = false; }
    });
    window.powercalcCollections = { refresh };
    refresh();
  }

  modulesReady.then(() => {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installCollectionsUI, { once: true });
    else installCollectionsUI();
  });
})();
