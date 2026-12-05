// Firebase web configuration is public by design. Never add an Admin SDK key here.
window.POWERCALC_CONFIG = {
  firebase: {
    apiKey: 'YOUR_ACTUAL_API_KEY',
    authDomain: 'power-db36f.firebaseapp.com',
    projectId: 'power-db36f',
    storageBucket: 'power-db36f.firebasestorage.app',
    messagingSenderId: '439826376365',
    appId: 'YOUR_ACTUAL_APP_ID'
  },
  // Cloudflare Worker endpoint (Workers AI); keep AI credentials server-side.
  aiEndpoint: '/api/advice'
};
