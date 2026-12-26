require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const chatRoute          = require('./routes/chat');
const sessionsRoute      = require('./routes/sessions');
const memoryRoute        = require('./routes/memory');
const filesRoute         = require('./routes/files');
const researchRoute      = require('./routes/research');
const schedulerRoute     = require('./routes/scheduler');
const liveRoute          = require('./routes/live');
const builderRoute       = require('./routes/builder');
const hackathonsRoute    = require('./routes/hackathons');
const stalkingRoute      = require('./routes/stalking');
const routinesRoute      = require('./routes/routines');
const hqRoute            = require('./routes/hq');
const selfEditRoute      = require('./routes/selfEdit');
const keysRoute          = require('./routes/keys');
const seoRoute           = require('./routes/seo');
const keywordsRoute      = require('./routes/keywords');
const resumeRoute        = require('./routes/resume');
const websiteTesterRoute = require('./routes/websiteTester');
const reelWebRoute       = require('./routes/reelWeb');
const bragRoute          = require('./routes/brag');
const clipsRoute         = require('./routes/clips');
const studioRoute        = require('./routes/studio');

const app = express();

const rawAllowedOrigin = String(process.env.ALLOWED_ORIGIN || '').trim();
const allowedOrigins = rawAllowedOrigin && rawAllowedOrigin !== '*'
  ? rawAllowedOrigin.split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean)
  : [];

app.use(cors({
  origin(origin, callback) {
    // Allow clients without Origin header (mobile apps, desktop/Electron, server-to-server)
    if (!origin) return callback(null, true);
    if (rawAllowedOrigin === '*') return callback(null, true);
    const normalized = origin.replace(/\/+$/, '');
    if (allowedOrigins.length > 0) {
      return callback(null, allowedOrigins.includes(normalized));
    }
    // Same-origin / local dev fallback when ALLOWED_ORIGIN is unset
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized) || normalized === 'null') {
      return callback(null, true);
    }
    const knownHosts = [
      process.env.PUBLIC_BOB_BASE_URL,
      process.env.RENDER_EXTERNAL_URL,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '',
      process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '',
    ].map(u => String(u || '').trim().replace(/\/+$/, '')).filter(Boolean);
    if (knownHosts.includes(normalized)) {
      return callback(null, true);
    }
    return callback(null, false);
  },
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Minimal security headers (no extra dependency)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

// Serve the frontend from public/
app.use(express.static(path.join(__dirname, '../public')));

app.get('/privacy', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/privacy.html'));
});

app.get('/terms', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/terms.html'));
});

// Health check — useful to verify the deploy is alive
app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'bob-backend' }));

// Config endpoint — serves Firebase client config from env vars.
// This keeps API keys OUT of the committed frontend JS file.
app.get('/api/config', (req, res) => {
  const cfg = {
    apiKey:            process.env.FIREBASE_CLIENT_API_KEY,
    authDomain:        process.env.FIREBASE_AUTH_DOMAIN,
    projectId:         process.env.FIREBASE_PROJECT_ID,
    storageBucket:     process.env.FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
    appId:             process.env.FIREBASE_APP_ID,
  };
  // Only expose if the key is actually configured
  if (!cfg.apiKey) {
    return res.status(503).json({ error: 'Firebase client config not set in environment.' });
  }
  res.json(cfg);
});

// Secure endpoint for authorized accounts to set/update their password and get instant custom token
const { auth: adminAuth } = require('./config/firebase');
const { requireAuth } = require('./middleware/auth');
const ALLOWED_EMAILS = String(process.env.ALLOWED_EMAILS || '')
  .split(',')
  .map(e => e.trim().toLowerCase())
  .filter(Boolean);

app.post('/api/auth/set-password', requireAuth, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || typeof email !== 'string' || !password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Valid email and password (minimum 6 characters) required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (req.userEmail !== cleanEmail) {
      return res.status(403).json({ error: 'Access Denied: You can only set the password for your own authenticated account.' });
    }
    if (!ALLOWED_EMAILS.includes(cleanEmail)) {
      return res.status(403).json({ error: 'Access Denied: Email is not in authorized list.' });
    }
    
    if (!adminAuth) {
      return res.status(503).json({ error: 'Firebase Admin not initialized on server.' });
    }

    let userRecord;
    try {
      userRecord = await adminAuth.getUserByEmail(cleanEmail);
      await adminAuth.updateUser(userRecord.uid, { password });
    } catch (userErr) {
      if (userErr.code === 'auth/user-not-found') {
        userRecord = await adminAuth.createUser({ email: cleanEmail, password });
      } else {
        throw userErr;
      }
    }

    const customToken = await adminAuth.createCustomToken(userRecord.uid);
    res.json({ success: true, customToken, message: 'Password set successfully.' });
  } catch (err) {
    console.error('[auth] Set password error:', err.message);
    res.status(500).json({ error: 'Failed to set password.' });
  }
});

// Mint a Firebase custom token for mobile web-auth handoff
app.post('/api/auth/mobile-handoff', requireAuth, async (req, res) => {
  try {
    if (!adminAuth) {
      return res.status(503).json({ error: 'Firebase Admin not initialized on server.' });
    }
    const customToken = await adminAuth.createCustomToken(req.userId);
    res.json({ customToken });
  } catch (err) {
    console.error('[auth] Mobile handoff error:', err.message);
    res.status(500).json({ error: 'Failed to create mobile handoff token.' });
  }
});

app.use('/api/chat',          chatRoute);
app.use('/api/sessions',      sessionsRoute);
app.use('/api/memory',        memoryRoute);
app.use('/api/files',         filesRoute);
app.use('/api/research',      researchRoute);
app.use('/api/scheduler',     schedulerRoute);
app.use('/api/live',          liveRoute);
app.use('/api/builder',       builderRoute);
app.use('/api/hackathons',    hackathonsRoute);
app.use('/api/stalking',      stalkingRoute);
app.use('/api/routines',      routinesRoute);
app.use('/api/hq',            hqRoute);
app.use('/api/self-edit',     selfEditRoute);
app.use('/api/keys',          keysRoute);
app.use('/api/seo',           seoRoute);
app.use('/api/keywords',      keywordsRoute);
app.use('/api/resume',        resumeRoute);
app.use('/api/website-tester', websiteTesterRoute);
app.use('/api/reel-web',      reelWebRoute);
app.use('/api/brag',          bragRoute);
app.use('/api/clips',         clipsRoute);
app.use('/api/studio',        studioRoute);

// 404 handler for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Catch-all error handler
app.use((err, req, res, next) => {
  console.error('[Server Error]', err);
  if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
    return res.status(413).json({ error: 'Payload too large. Please upload smaller files or batches.' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'File size too large. Individual file limit exceeded.' });
  }
  const status = Number(err.status || err.statusCode) || 500;
  const safeError = status < 500 && err.message ? err.message : 'Internal server error';
  res.status(status).json({ error: safeError });
});

const PORT = process.env.PORT || 3000;

// Vercel imports this file as a serverless function (module.exports = app),
// but app.listen also lets it run standalone locally with `npm run dev`.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Bob backend running on port ${PORT}`);
    // Drive enabled Studio Loops automatically on persistent Node servers (local/Render).
    if (!process.env.VERCEL) {
      const studioService = require('./services/studioService');
      const localBaseUrl = (
        process.env.PUBLIC_BOB_BASE_URL
        || process.env.RENDER_ORCHESTRATOR_URL
        || `http://localhost:${PORT}`
      ).replace(/\/+$/, '');
      const runBackgroundStudioTick = () => {
        studioService.runLoopTickForAll(localBaseUrl).catch((err) => {
          console.warn('[studio] background tick error:', err.message);
        });
      };
      setTimeout(runBackgroundStudioTick, 15 * 1000);
      setInterval(runBackgroundStudioTick, 3 * 60 * 1000);
    }
  });
}

module.exports = app;
