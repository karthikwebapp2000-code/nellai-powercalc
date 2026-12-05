/*
 * Firebase-backed compatibility layer for the existing app.js Supabase-shaped calls.
 * This keeps the UI's current Auth/History flow working while the persistence layer
 * moves to Firebase Authentication and Cloud Firestore. No Supabase service is used.
 */
(function () {
  const config = window.POWERCALC_CONFIG?.firebase || {};
  const configured = Boolean(config.apiKey && config.projectId && config.appId);
  let auth = null;
  let db = null;
  let initError = null;

  if (configured && window.firebase) {
    try {
      const app = window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(config);
      auth = window.firebase.auth(app);
      db = window.firebase.firestore(app);
    } catch (error) {
      initError = error;
    }
  }

  const failure = (error) => ({ data: null, error: { message: error?.message || 'Firebase is not configured.' } });
  const asUser = (user) => user ? { id: user.uid, email: user.email || null, user_metadata: { email: user.email || null } } : null;
  const asSession = (user) => user ? { user: asUser(user), access_token: null } : null;

  function createClient() {
    const authApi = {
      async getSession() {
        if (!auth) return { data: { session: null }, error: initError ? { message: initError.message } : null };
        return { data: { session: asSession(auth.currentUser) }, error: null };
      },
      onAuthStateChange(callback) {
        if (!auth) return { data: { subscription: { unsubscribe() {} } } };
        const unsubscribe = auth.onAuthStateChanged((user) => callback('SIGNED_IN', asSession(user)));
        return { data: { subscription: { unsubscribe } } };
      },
      async signOut() {
        if (!auth) return failure(initError || new Error('Firebase is not configured.'));
        try { await auth.signOut(); return { error: null }; } catch (error) { return { error: { message: error.message } }; }
      },
      async signUp({ email, password }) {
        if (!auth) return failure(initError || new Error('Firebase is not configured.'));
        try { const result = await auth.createUserWithEmailAndPassword(email, password); return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null }; }
        catch (error) { return failure(error); }
      },
      async signInWithPassword({ email, password }) {
        if (!auth) return failure(initError || new Error('Firebase is not configured.'));
        try { const result = await auth.signInWithEmailAndPassword(email, password); return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null }; }
        catch (error) { return failure(error); }
      }
    };

    return {
      auth: authApi,
      from(collectionName) {
        if (collectionName !== 'calculations') throw new Error('Unsupported Firebase collection.');
        let requestedLimit = 200;
        let sortDirection = 'desc';
        const query = {
          select() { return query; },
          order(_field, options = {}) { sortDirection = options.ascending ? 'asc' : 'desc'; return query; },
          limit(value) { requestedLimit = Math.min(Math.max(Number(value) || 200, 1), 200); return query; },
          async insert(record) {
            if (!db || !auth?.currentUser) return failure(initError || new Error('Sign in to save calculations to Firebase.'));
            try {
              await db.collection('calculations').add({
                user_id: auth.currentUser.uid,
                payload: record.payload,
                created_at: new Date().toISOString()
              });
              return { error: null };
            } catch (error) { return { error: { message: error.message } }; }
          },
          then(resolve, reject) {
            const result = (async () => {
              if (!db || !auth?.currentUser) return { data: null, error: initError ? { message: initError.message } : null };
              const uid = auth.currentUser.uid;
              try {
                const request = db.collection('calculations').where('user_id', '==', uid).orderBy('created_at', sortDirection).limit(requestedLimit);
                const snapshot = await request.get();
                return { data: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })), error: null };
              } catch (indexedQueryError) {
                // The compound index may not have been deployed yet. Query only this user's
                // records using Firestore's automatic single-field index, then sort locally.
                try {
                  const snapshot = await db.collection('calculations').where('user_id', '==', uid).get();
                  const records = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
                  records.sort((a, b) => {
                    const left = String(a.created_at || '');
                    const right = String(b.created_at || '');
                    return sortDirection === 'asc' ? left.localeCompare(right) : right.localeCompare(left);
                  });
                  return { data: records.slice(0, requestedLimit), error: null };
                } catch (fallbackError) {
                  return { data: null, error: { message: fallbackError.message || indexedQueryError.message } };
                }
              }
            })();
            return result.then(resolve, reject);
          }
        };
        return query;
      }
    };
  }

  function addVideoSuggestionForm() {
    const column = document.querySelector('.left-column');
    if (!column || document.getElementById('suggestionForm')) return;

    const card = document.createElement('section');
    card.className = 'card';
    card.innerHTML = `
      <div class="card-header"><h2>Suggest a video</h2><span class="chip">Community</span></div>
      <p class="field-note">Share a topic you would like us to cover.</p>
      <form id="suggestionForm">
        <div class="form-group"><label for="name">Name</label><input id="name" name="name" type="text" autocomplete="name" maxlength="100" required /></div>
        <div class="form-group"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required /></div>
        <div class="form-group"><label for="mobile">Mobile number</label><input id="mobile" name="mobile" type="tel" autocomplete="tel" maxlength="20" required /></div>
        <div class="form-group"><label for="qualification">Qualification (optional)</label><input id="qualification" name="qualification" type="text" maxlength="100" /></div>
        <div class="form-group"><label for="city">City</label><input id="city" name="city" type="text" autocomplete="address-level2" maxlength="100" required /></div>
        <div class="form-group"><label for="topic">Video topic</label><input id="topic" name="topic" type="text" maxlength="300" required /></div>
        <button class="calculate" type="submit">Send suggestion</button>
        <p id="suggestionStatus" class="error" role="status" aria-live="polite"></p>
      </form>`;
    column.append(card);

    const form = document.getElementById('suggestionForm');
    const status = document.getElementById('suggestionStatus');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const nameVal = document.getElementById('name').value.trim();
      const emailVal = document.getElementById('email').value.trim();
      const mobileVal = document.getElementById('mobile').value.trim();
      const qualificationVal = document.getElementById('qualification').value.trim();
      const cityVal = document.getElementById('city').value.trim();
      const topicVal = document.getElementById('topic').value.trim();

      if (!nameVal || !emailVal || !mobileVal || !cityVal || !topicVal) {
        status.textContent = 'Please fill all required fields.';
        return;
      }
      if (!form.reportValidity()) return;
      if (!db) {
        status.textContent = initError ? 'Firebase could not be initialized.' : 'Suggestions are unavailable because Firebase is not configured.';
        return;
      }

      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      status.className = 'field-note';
      status.textContent = 'Sending your suggestion…';
      try {
        await db.collection('videoSuggestions').add({
          name: nameVal,
          email: emailVal,
          mobile: mobileVal,
          qualification: qualificationVal || '',
          city: cityVal,
          topic: topicVal,
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        form.reset();
        status.textContent = 'Thanks! Your video suggestion was sent.';
      } catch (error) {
        console.error('Could not save video suggestion:', error);
        status.className = 'error';
        status.textContent = 'Could not send your suggestion. Please try again later.';
      } finally {
        submit.disabled = false;
      }
    });
  }

  // app.js currently consumes the Supabase client shape. The client returned here is
  // implemented exclusively with Firebase Auth and Cloud Firestore.
  window.supabase = { createClient };
  window.POWERCALC_CONFIG.supabaseUrl = 'firebase-compat';
  window.POWERCALC_CONFIG.supabaseAnonKey = 'firebase-compat';

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addVideoSuggestionForm, { once: true });
  } else {
    addVideoSuggestionForm();
  }
})();
