// Firebase web configuration is public by design. Configure Firebase Authentication and
// Firestore security rules; never place an Admin SDK service-account key in this file.
window.POWERCALC_CONFIG = {
  firebase: {
    apiKey: 'AIzaSyA3CGA41Z3Pq2B3jUun2feH5ZYp2tamQvs',
    authDomain: 'power-dec54.firebaseapp.com',
    projectId: 'power-dec54',
    storageBucket: 'power-dec54.firebasestorage.app',
    messagingSenderId: '117284106411',
    appId: '1:117284106411:web:5e0de47e47d5e4c761c7ee'
  },
  // Cloudflare Worker endpoint (Workers AI); keep AI credentials server-side.
  aiEndpoint: '/api/advice'
};
