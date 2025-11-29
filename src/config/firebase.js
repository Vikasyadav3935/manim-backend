const admin = require('firebase-admin');

// Initialize Firebase Admin without service account (for token verification only)
// This works when deployed, or you can add a service account JSON for local dev
if (!admin.apps.length) {
  admin.initializeApp({
    projectId: 'manimai-e54d2',
  });
}

module.exports = admin;
