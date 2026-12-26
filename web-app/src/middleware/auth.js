const { auth } = require('../config/firebase');

/**
 * Expects header: Authorization: Bearer <firebase-id-token>
 * The frontend gets this token after Firebase Auth login (signInWithEmailAndPassword, etc.)
 * On success, attaches req.userId (Firebase UID) so every route can scope data to that user.
 */
// Allowed emails — set ALLOWED_EMAILS in .env as comma-separated list
// e.g. ALLOWED_EMAILS=nikhil@gmail.com,other@gmail.com
const ALLOWED_EMAILS = String(process.env.ALLOWED_EMAILS || '')
  .split(',')
  .map(e => e.trim().toLowerCase())
  .filter(Boolean);

if (ALLOWED_EMAILS.length === 0) {
  console.error(
    '[auth] ERROR: ALLOWED_EMAILS is not set (or empty) in your environment. ' +
    'Requests requiring auth will return 503 until ALLOWED_EMAILS is configured.'
  );
}

// Single master ID so all your authorized accounts share the EXACT same chats, memory, and files
const SHARED_ADMIN_ID = process.env.SHARED_ADMIN_ID || 'nikhil_master_workspace';

async function requireAuth(req, res, next) {
  if (ALLOWED_EMAILS.length === 0 || !auth) {
    return res.status(503).json({ error: 'Authentication service unavailable: server auth configuration incomplete.' });
  }

  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization Bearer token' });
  }

  try {
    const decoded = await auth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();

    if (!ALLOWED_EMAILS.includes(email)) {
      return res.status(403).json({ error: 'Access Denied: Your account is not authorized.' });
    }

    // Map all authorized admin accounts to the shared master ID
    req.userId = SHARED_ADMIN_ID;
    req.userEmail = email;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

module.exports = { requireAuth };
