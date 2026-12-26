const admin = require('firebase-admin');

/**
 * Normalizes FIREBASE_PRIVATE_KEY across .env, Vercel, and Render paste formats:
 * - Strips accidental surrounding quotes ("..." or '...')
 * - Converts literal "\n" / "\\n" sequences into real newlines
 * - Ensures proper PEM header/footer line breaks for OpenSSL 3
 */
function normalizePrivateKey(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let key = raw.trim();
  // Strip surrounding quotes if copied directly from .env ("-----BEGIN...")
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r/g, '');

  // If header/footer exist but body got flattened with spaces instead of newlines, restore PEM lines
  const m = key.match(/(-----BEGIN [A-Z ]+-----)\s*([\s\S]+?)\s*(-----END [A-Z ]+-----)/);
  if (m) {
    const body = m[2].replace(/\s+/g, '');
    const wrapped = body.match(/.{1,64}/g)?.join('\n') || body;
    return `${m[1]}\n${wrapped}\n${m[3]}\n`;
  }
  return key;
}

function initFirebase() {
  if (admin.apps.length) return admin;

  if (!process.env.FIREBASE_PROJECT_ID) {
    console.warn(
      '[firebase] WARNING: FIREBASE_PROJECT_ID not set — Firebase Admin not initialised. ' +
      'Memory, auth, and file routes will be unavailable until you add Firebase env vars.'
    );
    return null;
  }

  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim().replace(/^["']|["']$/g, '');
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY || '');
  if (!clientEmail || !privateKey) {
    console.warn(
      '[firebase] WARNING: FIREBASE_CLIENT_EMAIL or FIREBASE_PRIVATE_KEY not set — Firebase Admin not initialised.'
    );
    return null;
  }

  try {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail,
        privateKey,
      }),
    });
    return admin;
  } catch (err) {
    console.error('[firebase] initFirebase failed:', err.message);
    return null;
  }
}

const firebaseAdmin = initFirebase();

let db = null;
if (firebaseAdmin) {
  db = firebaseAdmin.firestore();
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch (err) {
    console.warn('[firebase] Could not set ignoreUndefinedProperties:', err.message);
  }
}
const auth = firebaseAdmin ? firebaseAdmin.auth() : null;

module.exports = { firebaseAdmin, db, auth, normalizePrivateKey };
