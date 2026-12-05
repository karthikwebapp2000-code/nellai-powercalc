// Firebase web configuration is public by design. Configure Firebase Authentication and
// Firestore security rules; never place an Admin SDK service-account key in this file.
window.POWERCALC_CONFIG = {
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: ''
  },
  // Cloudflare Worker endpoint (Workers AI); keep AI credentials server-side.
  aiEndpoint: '/api/advice'
};
