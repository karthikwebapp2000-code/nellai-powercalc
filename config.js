// Firebase web configuration is public by design. Copy the complete web app config
// from Firebase Console → Project settings → Your apps. Never add an Admin SDK key.
window.POWERCALC_CONFIG = {
  firebase: {
    apiKey: '', // Replace with the Web API key from your Firebase app config.
    authDomain: 'power-db36f.firebaseapp.com',
    projectId: 'power-db36f',
    storageBucket: '',
    messagingSenderId: '',
    appId: '' // Required: copy this from the same Firebase web app config.
  },
  // Cloudflare Worker endpoint (Workers AI); keep AI credentials server-side.
  aiEndpoint: '/api/advice'
};
