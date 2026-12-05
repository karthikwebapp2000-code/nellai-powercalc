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
      async signInWithGoogle() {
        if (!auth) return failure(initError || new Error('Complete the Firebase web config in config.js first.'));
        try {
          const provider = new window.firebase.auth.GoogleAuthProvider();
          const result = await auth.signInWithPopup(provider);
          return { data: { user: asUser(result.user), session: asSession(result.user) }, error: null };
        } catch (error) { return failure(error); }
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
    window.POWERCALC_AUTH = authApi;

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
              try {
                const request = db.collection('calculations').where('user_id', '==', auth.currentUser.uid).orderBy('created_at', sortDirection).limit(requestedLimit);
                const snapshot = await request.get();
                return { data: snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })), error: null };
              } catch (error) { return { data: null, error: { message: error.message } }; }
            })();
            return result.then(resolve, reject);
          }
        };
        return query;
      }
    };
  }

  // app.js currently consumes the Supabase client shape. The client returned here is
  // implemented exclusively with Firebase Auth and Firestore.
  window.supabase = { createClient };
  window.POWERCALC_CONFIG.supabaseUrl = 'firebase-compat';
  window.POWERCALC_CONFIG.supabaseAnonKey = 'firebase-compat';

  // Add Google sign-in to the existing auth dialog without changing its email form.
  const installGoogleButton = () => {
    const dialog = document.getElementById('authDialog');
    const form = document.getElementById('authForm');
    if (!dialog || !form || document.getElementById('googleSignIn')) return;
    const button = document.createElement('button');
    button.id = 'googleSignIn';
    button.type = 'button';
    button.className = 'text-button';
    button.textContent = 'Continue with Google';
    button.addEventListener('click', async () => {
      const error = document.getElementById('authError');
      button.disabled = true;
      if (error) error.textContent = '';
      const result = await window.POWERCALC_AUTH?.signInWithGoogle();
      if (result?.error && error) error.textContent = result.error.message;
      button.disabled = false;
    });
    form.before(button);
  };
  installGoogleButton();
})();
