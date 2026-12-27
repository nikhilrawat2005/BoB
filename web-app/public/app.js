async function getAuthTokenSafe() {
  if (typeof idToken !== "undefined" && idToken) return idToken;
  if (typeof currentUser !== "undefined" && currentUser) {
    try { return await currentUser.getIdToken(); } catch (e) {}
  }
  return "";
}

/* ═══════════════════════════════════════════════════════
   BOB — Frontend App
   Firebase Auth (client) + Backend API calls
═══════════════════════════════════════════════════════

SECURITY: Firebase config is loaded from the backend
   (/api/config) at runtime — no API keys are hardcoded here.
   All secrets live in the server's .env file only.
═══════════════════════════════════════════════════════ */

// ── API base (same origin since Express serves both) ─
const API = '';

let auth = null;
let currentUser = null;
let idToken = null;
let currentSession = null;
let pendingFile = null;
let tokenRefreshTimer = null;
let isSending = false;
let currentHqSection = localStorage.getItem('bob_hq_section') === 'automate' ? 'automate' : 'bob'; // 'bob' | 'automate'

// ── DOM refs ─────────────────────────────────────────
const screens = {
  login:    document.getElementById('login-screen'),
  register: document.getElementById('register-screen'),
  app:      document.getElementById('app-screen'),
};

function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ── Dynamic Firebase Initialization ──────────────────
async function initFirebaseApp() {
  try {
    const res = await fetch(API + '/api/config');
    if (!res.ok) throw new Error('Failed to load server configuration');
    const firebaseConfig = await res.json();
    
    if (!firebase.apps.length) {
      firebase.initializeApp(firebaseConfig);
    }
    auth = firebase.auth();
    
    auth.onAuthStateChanged(async (user) => {
      if (user) {
        await handleAuthUser(user);
      } else {
        await handleSignOut();
      }
    });
  } catch (err) {
    console.error('Firebase config init error:', err);
    alert('Security / Config Error: Server configuration could not be loaded.');
  }
}

// Start initialization on DOM load
document.addEventListener('DOMContentLoaded', initFirebaseApp);

// ═══════════════════════════════════════════════════════
// AUTH
// ═══════════════════════════════════════════════════════

// Switch between login / register
document.getElementById('goto-register').addEventListener('click', e => { e.preventDefault(); showScreen('register'); });
document.getElementById('goto-login').addEventListener('click',    e => { e.preventDefault(); showScreen('login'); });

// Login
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email    = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl    = document.getElementById('login-error');
  const btnText  = document.getElementById('login-btn-text');
  const spinner  = document.getElementById('login-spinner');

  errEl.classList.add('hidden');
  btnText.classList.add('hidden');
  spinner.classList.remove('hidden');
  document.getElementById('login-btn').disabled = true;

  try {
    if (!auth) throw new Error('Auth is still initializing. Please try again in a moment.');
    await auth.signInWithEmailAndPassword(email, password);
    // onAuthStateChanged handles the rest
  } catch (err) {
    console.error('Login error:', err);
    errEl.textContent = friendlyAuthError(err.code) || err.message;
    errEl.classList.remove('hidden');
  } finally {
    btnText.classList.remove('hidden');
    spinner.classList.add('hidden');
    document.getElementById('login-btn').disabled = false;
  }
});

// Register
document.getElementById('register-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email    = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  const errEl    = document.getElementById('reg-error');
  const btnText  = document.getElementById('reg-btn-text');
  const spinner  = document.getElementById('reg-spinner');

  errEl.classList.add('hidden');
  btnText.classList.add('hidden');
  spinner.classList.remove('hidden');
  document.getElementById('reg-btn').disabled = true;

  try {
    if (!auth) throw new Error('Auth is still initializing. Please try again in a moment.');
    await auth.createUserWithEmailAndPassword(email, password);
  } catch (err) {
    errEl.textContent = friendlyAuthError(err.code) || err.message;
    errEl.classList.remove('hidden');
  } finally {
    btnText.classList.remove('hidden');
    spinner.classList.add('hidden');
    document.getElementById('reg-btn').disabled = false;
  }
});

// Google Sign-In
const googleBtn = document.getElementById('google-login-btn');
if (googleBtn) {
  googleBtn.addEventListener('click', async () => {
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');
    if (!auth) {
      errEl.textContent = 'Auth is still initializing. Please try again in a moment.';
      errEl.classList.remove('hidden');
      return;
    }
    const provider = new firebase.auth.GoogleAuthProvider();
    try {
      await auth.signInWithPopup(provider);
    } catch (err) {
      errEl.textContent = friendlyAuthError(err.code) || err.message;
      errEl.classList.remove('hidden');
    }
  });
}

// Logout
document.getElementById('logout-btn').addEventListener('click', () => {
  if (auth) auth.signOut();
});

// Auth state handler — runs once per auth change (single source of truth)
// Server requireAuth enforces ALLOWED_EMAILS authorization.
async function handleAuthUser(user) {
  const email = (user.email || '').toLowerCase();

  currentUser = user;
  idToken     = await user.getIdToken();

  // Mobile App Auth Bridge: if opened from mobile with ?mobile=1, mint customToken and redirect to bobmobile://auth only
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('mobile') === '1') {
    const requestedRedirect = urlParams.get('redirect');
    if (requestedRedirect && requestedRedirect !== 'bobmobile://auth') {
      const errEl = document.getElementById('login-error');
      if (errEl) {
        errEl.textContent = 'Access Denied: Invalid mobile redirect target.';
        errEl.classList.remove('hidden');
      }
      showScreen('login');
      return;
    }
    try {
      const res = await apiFetch('/api/auth/mobile-handoff', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      if (!res?.customToken) throw new Error('Failed to create mobile handoff token');
      window.location.href = `bobmobile://auth?customToken=${encodeURIComponent(res.customToken)}&email=${encodeURIComponent(email)}`;
    } catch (err) {
      const errEl = document.getElementById('login-error');
      if (errEl) {
        errEl.textContent = err.message || 'Mobile auth handoff failed.';
        errEl.classList.remove('hidden');
      }
      if (auth) await auth.signOut().catch(() => {});
      showScreen('login');
    }
    return;
  }

  // Refresh token every 50 min (expires at 60)
  if (tokenRefreshTimer) clearInterval(tokenRefreshTimer);
  tokenRefreshTimer = setInterval(async () => {
    if (currentUser) idToken = await currentUser.getIdToken(true);
  }, 50 * 60 * 1000);

  // Update UI
  document.getElementById('user-email-label').textContent = email;
  document.getElementById('user-avatar').textContent      = email[0]?.toUpperCase() || 'U';

  showScreen('app');
  await initApp();
}

async function handleSignOut() {
  currentUser = null; idToken = null; currentSession = null;
  if (tokenRefreshTimer) {
    clearInterval(tokenRefreshTimer);
    tokenRefreshTimer = null;
  }
  stopBackgroundPolling();
  stopAllWorkspaceTimers('');
  showScreen('login');
}

async function initApp() {
  await loadSessions();
  await loadNotifications();
  fetchProactiveGreeting();
  startBackgroundPolling();
  restoreWorkspaceState();
}

function friendlyAuthError(code) {
  const map = {
    'auth/invalid-email':          'Invalid email address.',
    'auth/user-not-found':         'No account found with this email.',
    'auth/wrong-password':         'Incorrect password.',
    'auth/email-already-in-use':   'An account with this email already exists.',
    'auth/weak-password':          'Password must be at least 6 characters.',
    'auth/too-many-requests':      'Too many attempts. Please try again later.',
    'auth/invalid-credential':     'Invalid email or password.',
    'auth/configuration-not-found':'Firebase not configured yet — check app.js firebaseConfig.',
  };
  return map[code] || 'Something went wrong. Please try again.';
}

// ═══════════════════════════════════════════════════════
// API HELPERS
// ═══════════════════════════════════════════════════════

async function apiFetch(path, options = {}, isRetry = false) {
  const headers = {
    'Authorization': `Bearer ${idToken}`,
    ...(options.headers || {}),
  };
  if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(API + path, {
    ...options,
    headers
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const errorMsg = data.error || `HTTP ${res.status}`;

    // Auto-refresh token and retry once if token is expired/invalid
    if ((res.status === 401 || errorMsg.includes('expired')) && !isRetry && currentUser) {
      try {
        console.log('Token expired. Refreshing token and retrying request...');
        idToken = await currentUser.getIdToken(true);
        return await apiFetch(path, options, true);
      } catch (refreshErr) {
        console.error('Failed to refresh token:', refreshErr);
      }
    }

    if (res.status === 403 && errorMsg.includes('Access Denied')) {
      const errEl = document.getElementById('login-error');
      if (errEl) {
        errEl.textContent = errorMsg;
        errEl.classList.remove('hidden');
      }
      if (auth) auth.signOut().catch(() => {});
    }

    throw new Error(errorMsg);
  }
  return res.json();
}

function sanitizeHref(url) {
  const raw = String(url || '').trim();
  if (!raw) return '#';
  if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return raw;
    }
  } catch (_) {}
  return '#';
}

/**
 * Triggers a browser download for a URL (blob:, data: or same-origin).
 *
 * BUGFIX: five call sites used to build a detached <a> and call a.click() on it
 * without ever inserting it into the document. Chrome tolerates that; Firefox
 * requires the element to be in the DOM for a synthetic click to start a
 * download, so those downloads silently did nothing there. Centralising the
 * append/click/remove dance means the mistake can't come back.
 */
function triggerDownload(url, filename, revokeAfterMs) {
  const a = document.createElement('a');
  a.href = url;
  if (filename) a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  if (revokeAfterMs) setTimeout(() => URL.revokeObjectURL(url), revokeAfterMs);
}

// ═══════════════════════════════════════════════════════
// SESSIONS
// ═══════════════════════════════════════════════════════

async function loadSessions() {
  try {
    const { sessions } = await apiFetch('/api/sessions');
    renderSessions(sessions || []);
  } catch (err) {
    console.error('loadSessions error:', err);
  }
}

// ═══════════════════════════════════════════════════════
// NOTIFICATIONS (Cleaned / Disabled)
// ═══════════════════════════════════════════════════════

async function loadNotifications() {
  // Notifications view/card removed from HQ
}

function renderHqNotifications() {
  // Strip removed from HQ
}

function renderSessions(sessions) {
  const list = document.getElementById('sessions-list');
  
  // Filter out hackathon (🏆), stalker (🕵️) and SEO (🔍) workspace chats from main sidebar
  const normalSessions = (sessions || []).filter(s => {
    if (s.type === 'hackathon' || s.type === 'stalker' || s.type === 'seo') return false;
    const title = s.title || '';
    if (title.startsWith('🏆') || title.startsWith('🕵️') || title.startsWith('🔎') || title.startsWith('🔍')) return false;
    return true;
  });

  if (!normalSessions.length) {
    list.innerHTML = '<div class="empty-sessions">No chats yet</div>';
    return;
  }

  // Check if top session was updated within the last 24h for auto-pulse highlight
  const now = Date.now();

  list.innerHTML = normalSessions.map((s, idx) => {
    const isRecent = idx === 0 && (now - (s.updatedAt || 0)) < 24 * 60 * 60 * 1000;
    const titleLc = (s.title || '').toLowerCase();
    const isAutoActive = isRecent && (titleLc.includes('goal') || titleLc.includes('dsa'));
    return `
      <div class="session-item ${currentSession?.id === s.id ? 'active' : ''} ${isAutoActive ? 'auto-active' : ''}"
           data-id="${s.id}" data-title="${escHtml(s.title || 'Chat')}">
        <span class="session-title">${escHtml(s.title || 'Chat')}</span>
        <button class="btn-rename-session" data-id="${s.id}" data-title="${escHtml(s.title || 'Chat')}" title="Rename chat"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
        <button class="btn-delete-session" data-id="${s.id}" title="Delete chat">×</button>
      </div>
    `;
  }).join('');

  list.querySelectorAll('.session-item').forEach(el => {
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('btn-delete-session') || e.target.classList.contains('btn-rename-session')) return;
      selectSession({ id: el.dataset.id, title: el.dataset.title });
    });
  });

  list.querySelectorAll('.btn-rename-session').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await renameSession(btn.dataset.id, btn.dataset.title);
    });
  });

  list.querySelectorAll('.btn-delete-session').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const sessionId = btn.dataset.id;
      if (confirm('Delete this chat?')) {
        await apiFetch(`/api/sessions/${sessionId}`, { method: 'DELETE' });
        if (currentSession?.id === sessionId) {
          currentSession = null;
          clearMessages();
          showWelcome();
          document.getElementById('chat-session-title').textContent = 'Select a chat';
          const topbarRenameBtn = document.getElementById('btn-rename-current-session');
          if (topbarRenameBtn) topbarRenameBtn.style.display = 'none';
        }
        await loadSessions();
      }
    });
  });
}

async function renameSession(sessionId, currentTitle = '') {
  const newTitle = prompt('Enter new chat name:', currentTitle || '');
  if (!newTitle || !newTitle.trim() || newTitle.trim() === currentTitle) return;
  const cleanTitle = newTitle.trim();

  try {
    await apiFetch(`/api/sessions/${sessionId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: cleanTitle }),
    });

    if (currentSession && currentSession.id === sessionId) {
      currentSession.title = cleanTitle;
      const titleEl = document.getElementById('chat-session-title');
      if (titleEl) titleEl.textContent = cleanTitle;
    }
    await loadSessions();
    if (typeof loadFacts === 'function') {
      loadFacts().catch(() => {});
    }
  } catch (err) {
    alert('Failed to rename: ' + err.message);
  }
}

// Topbar rename button listener
const topbarRenameCurrentSessionBtn = document.getElementById('btn-rename-current-session');
if (topbarRenameCurrentSessionBtn) {
  topbarRenameCurrentSessionBtn.addEventListener('click', () => {
    if (currentSession && currentSession.id) {
      renameSession(currentSession.id, currentSession.title);
    }
  });
}

async function selectSession(session) {
  closeViews();
  if (typeof closeMobileSidebar === 'function') closeMobileSidebar();
  currentSession = session;
  localStorage.setItem('bob_chat_session', session.id);
  document.getElementById('chat-session-title').textContent = session.title;
  const topbarRenameBtn = document.getElementById('btn-rename-current-session');
  if (topbarRenameBtn) topbarRenameBtn.style.display = 'inline-flex';
  document.getElementById('welcome-screen')?.remove();

  // Mark active
  document.querySelectorAll('.session-item').forEach(el => {
    el.classList.toggle('active', el.dataset.id === session.id);
  });

  clearMessages();
  await loadMessages(session.id);
}

async function fetchProactiveGreeting() {
  try {
    const { greeting } = await apiFetch('/api/chat/proactive-greeting');
    const welcomeEl = document.getElementById('welcome-screen');
    if (welcomeEl && greeting) {
      const p = welcomeEl.querySelector('p');
      if (p) p.textContent = greeting;
    }
  } catch (err) {
    console.error('Proactive greeting error:', err);
  }
}

async function createNewSession() {
  closeViews();
  if (typeof closeMobileSidebar === 'function') closeMobileSidebar();
  try {
    const title    = 'New Chat ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const { session } = await apiFetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    await loadSessions();
    await selectSession(session);
  } catch (err) {
    console.error('createNewSession error:', err);
  }
}

document.getElementById('new-chat-btn').addEventListener('click', createNewSession);
document.getElementById('welcome-new-chat')?.addEventListener('click', createNewSession);

// ═══════════════════════════════════════════════════════
// MESSAGES
// ═══════════════════════════════════════════════════════

function clearMessages() {
  const c = document.getElementById('messages-container');
  c.innerHTML = '';
}

async function loadMessages(sessionId) {
  try {
    const res = await apiFetch(`/api/sessions/${sessionId}/messages`);
    const messages = res.messages || [];

    messages.forEach(m => {
      const timeStr = m.timestamp || (m.createdAt ? new Date(m.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
      appendMessage(m.role, m.content, false, null, timeStr);
    });

    scrollToBottom();
  } catch (err) {
    console.error('loadMessages error:', err);
  }
}

async function downloadProjectZip(sessionId, projectName) {
  try {
    const token = await freshIdToken();
    const res = await fetch(`/api/builder/projects/${sessionId}/zip`, {
      headers: { Authorization: token ? `Bearer ${token}` : '' }
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || errJson.details || 'Zip generation failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${(projectName || 'builder_project').replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`, 2000);
  } catch (err) {
    alert('ZIP Download failed: ' + err.message);
  }
}

function renderProjectHeaderCard(sessionId, project) {
  const container = document.getElementById('messages-container');
  if (!container) return;
  const existing = container.querySelector('.builder-project-banner-card');
  if (existing) existing.remove();

  const card = document.createElement('div');
  card.className = 'builder-project-banner-card';
  card.style.cssText = 'background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 12px; padding: 14px 18px; margin: 10px 0 18px 0; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;';

  const titleText = escHtml(project.name || 'Builder Project');
  const fileCount = (project.files || []).length;

  card.innerHTML = `
    <div style="display: flex; align-items: center; gap: 12px;">
      <span style="font-family:var(--font-mono);font-size:12px;color:var(--accent2);font-weight:700;">ZIP</span>
      <div>
        <div style="font-weight: 700; color: var(--text-main, #f3f4f6); font-size: 15px;">${titleText}</div>
        <div style="font-size: 12px; color: var(--text-sub, #9ca3af); font-weight: 500;">${fileCount} Codebase Files Generated</div>
      </div>
    </div>
    <button class="download-zip-btn" style="background: #f59e0b; color: #000; border: none; font-weight: 700; padding: 9px 18px; border-radius: 8px; cursor: pointer; display: flex; align-items: center; gap: 8px; font-size: 13px; transition: all 0.2s ease;">
Download Full Codebase (.zip)
    </button>
  `;

  card.querySelector('.download-zip-btn').addEventListener('click', () => {
    downloadProjectZip(sessionId, project.name);
  });

  container.insertBefore(card, container.firstChild);
}

// ── File type metadata ──────────────────────────────
const FILE_TYPE_META = {
  // Spreadsheets
  csv:        { icon: 'CSV', label: 'CSV Spreadsheet',   ext: 'csv',  mime: 'text/csv' },
  tsv:        { icon: 'TSV', label: 'TSV Data',          ext: 'tsv',  mime: 'text/tab-separated-values' },
  // Documents
  markdown:   { icon: 'MD', label: 'Markdown Document', ext: 'md',   mime: 'text/markdown' },
  md:         { icon: 'MD', label: 'Markdown Document', ext: 'md',   mime: 'text/markdown' },
  text:       { icon: 'TXT', label: 'Text File',         ext: 'txt',  mime: 'text/plain' },
  txt:        { icon: 'TXT', label: 'Text File',         ext: 'txt',  mime: 'text/plain' },
  html:       { icon: 'HTML', label: 'HTML Page',         ext: 'html', mime: 'text/html' },
  // Data / Config
  json:       { icon: 'JSON', label: 'JSON Data',         ext: 'json', mime: 'application/json' },
  yaml:       { icon: 'YAML', label: 'YAML Config',       ext: 'yaml', mime: 'text/yaml' },
  yml:        { icon: 'YML', label: 'YAML Config',       ext: 'yml',  mime: 'text/yaml' },
  xml:        { icon: 'XML', label: 'XML Data',          ext: 'xml',  mime: 'application/xml' },
  toml:       { icon: 'TOML', label: 'TOML Config',       ext: 'toml', mime: 'text/plain' },
  env:        { icon: 'ENV', label: 'Env Config',        ext: 'env',  mime: 'text/plain' },
  // Code
  python:     { icon: 'PY', label: 'Python Script',     ext: 'py',   mime: 'text/x-python' },
  py:         { icon: 'PY', label: 'Python Script',     ext: 'py',   mime: 'text/x-python' },
  javascript: { icon: 'JS', label: 'JavaScript',        ext: 'js',   mime: 'text/javascript' },
  js:         { icon: 'JS', label: 'JavaScript',        ext: 'js',   mime: 'text/javascript' },
  typescript: { icon: 'TS', label: 'TypeScript',        ext: 'ts',   mime: 'text/typescript' },
  ts:         { icon: 'TS', label: 'TypeScript',        ext: 'ts',   mime: 'text/typescript' },
  sql:        { icon: 'SQL', label: 'SQL Query',         ext: 'sql',  mime: 'text/plain' },
  bash:       { icon: 'SH', label: 'Shell Script',      ext: 'sh',   mime: 'text/x-shellscript' },
  sh:         { icon: 'SH', label: 'Shell Script',      ext: 'sh',   mime: 'text/x-shellscript' },
  cpp:        { icon: 'CPP', label: 'C++ Program',       ext: 'cpp',  mime: 'text/x-c++src' },
  c:          { icon: 'C', label: 'C Program',         ext: 'c',    mime: 'text/x-csrc' },
  java:       { icon: 'JAVA', label: 'Java Program',      ext: 'java', mime: 'text/x-java-source' },
  css:        { icon: 'CSS', label: 'CSS Stylesheet',    ext: 'css',  mime: 'text/css' },
  dockerfile: { icon: 'DKR', label: 'Dockerfile',        ext: '',     mime: 'text/plain' },
  makefile:   { icon: 'MAKE', label: 'Makefile',          ext: '',     mime: 'text/plain' },
  rust:       { icon: 'RS', label: 'Rust Program',      ext: 'rs',   mime: 'text/plain' },
  go:         { icon: 'GO', label: 'Go Program',        ext: 'go',   mime: 'text/plain' },
  php:        { icon: 'PHP', label: 'PHP Script',        ext: 'php',  mime: 'application/x-php' },
  kotlin:     { icon: 'KT', label: 'Kotlin Program',    ext: 'kt',   mime: 'text/plain' },
  swift:      { icon: 'SWF', label: 'Swift Program',     ext: 'swift',mime: 'text/plain' },
};

// ── Background Polling Timer ─────────────────────────
// Debounced & only runs when tab is active (saves massive Firestore reads)
let pollInterval = null;
function startBackgroundPolling() {
  stopBackgroundPolling();
  // Poll only every 5 minutes and only if document is visible
  pollInterval = setInterval(async () => {
    if (!currentUser || document.visibilityState === 'hidden') return;
    try {
      await loadNotifications();
    } catch (e) { /* silent */ }
  }, 5 * 60 * 1000);
}
function stopBackgroundPolling() {
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = null;
}

// ── Parse Bob's message for downloadable file & schedule blocks ─
function parseFileBlocks(text) {
  // Match ```<lang> filename=<filename>\n<content>\n```, ```schedule\n{...}\n```,
  // ```chart\n{...}\n```, ```mermaid\n<diagram>\n```, ```builder\n{...}\n```,
  // ```hackathon\n{...}\n```, or ```filespec\n{...}\n``` (real .xlsx/.docx/.pdf/.pptx spec)
  const regex = /```(?:([\w.+-]+)?[ \t]+(?:filename|file)=["']?([^"'\n\r]+)["']?|([\w.+-]+)[:\/]([^\n\r]+)|(schedule)|(chart)|(mermaid)|(builder)|(hackathon)|(filespec))[\n\r]?([\s\S]*?)```/gi;
  const blocks = [];
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: 'text', content: text.slice(lastIndex, match.index) });
    }

    const lang1 = match[1];
    const filename1 = match[2];
    const lang2 = match[3];
    const filename2 = match[4];
    const isSchedule = match[5] === 'schedule';
    const isChart = match[6] === 'chart';
    const isMermaid = match[7] === 'mermaid';
    const isBuilder = match[8] === 'builder';
    const isHackathon = match[9] === 'hackathon';
    const isFilespec = match[10] === 'filespec';
    const blockContent = (match[11] || '').trim();

    const lang = lang1 || lang2;
    const filename = filename1 || filename2;

    if (isSchedule) {
      try {
        const data = JSON.parse(blockContent);
        blocks.push({ type: 'schedule', data });
      } catch {
        blocks.push({ type: 'text', content: match[0] });
      }
    } else if (isChart) {
      try {
        const data = JSON.parse(blockContent);
        blocks.push({ type: 'chart', data });
      } catch {
        blocks.push({ type: 'text', content: match[0] });
      }
    } else if (isMermaid) {
      blocks.push({ type: 'mermaid', source: blockContent });
    } else if (isBuilder) {
      let data = null;
      const trimmed = (blockContent || '').trim();
      try {
        data = JSON.parse(trimmed);
      } catch {
        const titleMatch = trimmed.match(/"title"\s*:\s*"([^"]+)"/i) || trimmed.match(/title\s*[:=]\s*(.+?)(?:\n|$)/i);
        const instrMatch = trimmed.match(/"instruction"\s*:\s*"([\s\S]*?)"\s*}/i) || trimmed.match(/instruction\s*[:=]\s*([\s\S]+)/i);
        const title = (titleMatch ? titleMatch[1].trim() : trimmed.split('\n')[0].replace(/[{}"']/g, '').trim()) || 'Project Delegation';
        const instruction = (instrMatch ? instrMatch[1].trim() : trimmed.replace(/^{?\s*"title":.*?,?/i, '').replace(/}?$/, '').trim()) || trimmed;
        if (instruction) {
          data = { title: title.slice(0, 80), instruction };
        }
      }
      if (data && data.instruction && typeof data.instruction === 'string' && data.instruction.trim().length > 5) {
        blocks.push({ type: 'builder', data });
      } else if (trimmed.length > 15 && !trimmed.startsWith('{') && !trimmed.startsWith('```')) {
        blocks.push({ type: 'builder', data: { title: 'Builder Task', instruction: trimmed } });
      } else if (trimmed.length > 0) {
        blocks.push({ type: 'text', content: match[0] });
      }
    } else if (isHackathon) {
      try {
        const data = JSON.parse(blockContent);
        blocks.push({ type: 'hackathon', data });
      } catch {
        blocks.push({ type: 'text', content: match[0] });
      }
    } else if (isFilespec) {
      try {
        const data = JSON.parse(blockContent);
        if (!data.format || !data.filename) {
          blocks.push({ type: 'text', content: match[0] });
        } else {
          blocks.push({ type: 'filespec', data });
        }
      } catch {
        blocks.push({ type: 'text', content: match[0] });
      }
    } else if (filename && filename.trim()) {
      blocks.push({
        type:     'file',
        lang:     (lang || 'text').toLowerCase().trim(),
        filename: filename.trim().replace(/^["']|["']$/g, ''),
        content:  match[11] || '',
      });
    } else {
      blocks.push({ type: 'text', content: match[0] });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    blocks.push({ type: 'text', content: text.slice(lastIndex) });
  }

  return blocks.length > 0 ? blocks : [{ type: 'text', content: text }];
}

// ── Create a REAL Office/PDF file download card (xlsx/docx/pdf/pptx) ──
// Unlike createFileCard() above (which builds a Blob straight from LLM
// text — correct for csv/md/json/code but NOT for binary formats), this
// card sends the LLM's `filespec` JSON to the backend, which builds a
// genuine binary file with ExcelJS/docx/pdfkit/pptxgenjs and returns a
// real Cloudinary URL. The download button downloads THAT URL's bytes —
// nothing here ever turns the spec JSON directly into a Blob.
const FILESPEC_META = {
  xlsx: { icon: '', label: 'Excel Workbook' },
  docx: { icon: '', label: 'Word Document' },
  pdf:  { icon: '', label: 'PDF Document' },
  pptx: { icon: '', label: 'PowerPoint Presentation' },
};

function createFilespecCard(spec) {
  const meta = FILESPEC_META[spec.format] || { icon: '', label: (spec.format || 'FILE').toUpperCase() };
  const filename = spec.filename && spec.filename.includes('.')
    ? spec.filename
    : `${spec.filename || 'download'}.${spec.format}`;

  const card = document.createElement('div');
  card.className = 'file-gen-card';
  card.innerHTML = `
    <div class="file-gen-header">
      <div class="file-gen-icon">${meta.icon}</div>
      <div class="file-gen-info">
        <div class="file-gen-name">${escHtml(filename)}</div>
        <div class="file-gen-meta">${escHtml(meta.label)} &bull; generated by Bob</div>
      </div>
    </div>
    <div class="file-gen-actions">
      <button class="file-gen-download-btn">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Generate &amp; Download ${escHtml(filename)}
      </button>
    </div>
  `;

  const btn = card.querySelector('.file-gen-download-btn');
  btn.addEventListener('click', async () => {
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    const originalHtml = btn.innerHTML;
    btn.innerHTML = 'Building real file…';

    try {
      // 1. Ask the backend to build the real binary and store it.
      const { file } = await apiFetch('/api/files/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format: spec.format, filename, spec }),
      });

      // 2. Fetch the actual bytes from the returned Cloudinary URL and
      //    trigger a normal browser download — no text-Blob involved.
      btn.innerHTML = 'Downloading…';
      const fileRes = await fetch(file.url);
      if (!fileRes.ok) throw new Error(`Could not fetch generated file (HTTP ${fileRes.status})`);
      const blob = await fileRes.blob();
      const url = URL.createObjectURL(blob);
      triggerDownload(url, file.originalName || filename, 2000);

      btn.innerHTML = 'Downloaded!';
      btn.style.background = 'rgba(34, 197, 94, 0.2)';
      btn.style.borderColor = '#22c55e';
      setTimeout(() => {
        btn.innerHTML = originalHtml;
        btn.style.background = '';
        btn.style.borderColor = '';
        btn.dataset.busy = '';
      }, 2500);
    } catch (err) {
      console.error('[filespec] generation/download failed:', err);
      btn.innerHTML = 'Failed — retry';
      btn.style.background = 'rgba(var(--red-rgb), 0.2)';
      btn.style.borderColor = 'var(--red)';
      setTimeout(() => {
        btn.innerHTML = originalHtml;
        btn.style.background = '';
        btn.style.borderColor = '';
        btn.dataset.busy = '';
      }, 3000);
    }
  });

  return card;
}

// ── Create a schedule card element ───────────────────
function createScheduleCard(data) {
  const card = document.createElement('div');
  card.className = 'file-gen-card schedule-card';
  const fireDate = new Date(data.scheduledAt);
  const formattedTime = isNaN(fireDate.getTime())
    ? data.scheduledAt
    : fireDate.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

  card.innerHTML = `
    <div class="file-gen-header">
      <div class="file-gen-icon"></div>
      <div class="file-gen-info">
        <div class="file-gen-name">Scheduled: ${escHtml(data.title || 'Bob Task')}</div>
        <div class="file-gen-meta">${escHtml(formattedTime)} ${data.repeat && data.repeat !== 'none' ? `&bull; Repeat: ${data.repeat}` : ''}</div>
      </div>
    </div>
    <div class="file-gen-actions">
      <div style="font-size: 11.5px; color: var(--text2); flex:1; align-self:center;">
        Bob will autonomously generate this message and send a notification at the scheduled time!
      </div>
    </div>
  `;
  return card;
}

// ── Create an interactive Hackathon detection card element ─
function createHackathonDetectedCard(data) {
  const card = document.createElement('div');
  card.className = 'hack-detected-card';
  const title = data.title || 'Untitled Hackathon';
  const prize = data.prize || 'Prize Pool specified';
  const link = data.link || '';
  const desc = data.description || '';

  card.innerHTML = `
    <div class="hack-detected-header">
      <div class="hack-detected-badge">HACKATHON DETECTED</div>
      <div class="hack-detected-title">${escHtml(title)}</div>
    </div>
    <div class="hack-detected-body">
      ${prize ? `<div class="hack-detected-meta"><strong>Prize:</strong> ${escHtml(prize)}</div>` : ''}
      ${data.mode ? `<div class="hack-detected-meta"><strong>Mode:</strong> ${escHtml(data.mode)}</div>` : ''}
      ${desc ? `<div class="hack-detected-desc">${escHtml(desc)}</div>` : ''}
    </div>
    <div class="hack-detected-actions">
      <button class="btn-primary add-to-workspace-btn">Add to Hackathon Workspace</button>
      ${link && sanitizeHref(link) !== '#' ? `<a href="${escHtml(sanitizeHref(link))}" target="_blank" rel="noopener noreferrer" class="btn-secondary link-btn">Official Link</a>` : ''}
    </div>
  `;

  const btn = card.querySelector('.add-to-workspace-btn');
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Adding to Workspace…';
    try {
      await apiFetch('/api/hackathons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: data.title,
          link: data.link,
          startDate: data.startDate,
          endDate: data.endDate,
          prize: data.prize,
          mode: data.mode,
          description: data.description,
          rules: data.rules,
          participating: true, // auto turn on participate so Bob remembers!
          tracking: true
        })
      });
      btn.textContent = 'Added to Workspace!';
      btn.style.background = 'var(--green)';
      btn.style.color = '#000';
      await loadHackathons();
    } catch (err) {
      alert('Error adding hackathon: ' + err.message);
      btn.disabled = false;
      btn.textContent = 'Add to Hackathon Workspace';
    }
  });

  return card;
}

// ── Create a chart card element (Chart.js inline render) ───
function createChartCard(chartData) {
  const card = document.createElement('div');
  card.className = 'chart-card';

  const type = (chartData.type || 'bar').toLowerCase();
  const datasets = (chartData.data && Array.isArray(chartData.data.datasets)) ? chartData.data.datasets : [];

  if (typeof Chart === 'undefined') {
    card.innerHTML = '<div class="chart-fallback">Chart.js load nahi hua — internet connection check karo.</div>';
    return card;
  }
  if (!datasets.length) {
    card.innerHTML = '<div class="chart-fallback">Chart data invalid — Bob ka chart format galat hai.</div>';
    return card;
  }

  // Toolbar: title (left) + Download PNG (right)
  const toolbar = document.createElement('div');
  toolbar.className = 'chart-title-row';
  const title = document.createElement('span');
  title.className = 'chart-title';
  title.textContent = chartData.title || 'Chart';
  toolbar.appendChild(title);
  const pngBtn = document.createElement('button');
  pngBtn.className = 'file-gen-download-btn';
  pngBtn.textContent = 'PNG';
  pngBtn.title = 'Download chart as image';
  toolbar.appendChild(pngBtn);
  card.appendChild(toolbar);

  const wrap = document.createElement('div');
  wrap.className = 'chart-wrap';
  const canvas = document.createElement('canvas');
  wrap.appendChild(canvas);
  card.appendChild(wrap);

  // Client-side quick stats strip for the first numeric dataset
  const stats = computeQuickStats(datasets[0]);
  if (stats) {
    const strip = document.createElement('div');
    strip.className = 'chart-stats';
    strip.textContent = stats;
    card.appendChild(strip);
  }

  requestAnimationFrame(() => {
    try {
      new Chart(canvas.getContext('2d'), chartConfig(chartData));
    } catch (err) {
      card.innerHTML = '<div class="chart-fallback">Chart render error: ' + escHtml(err.message) + '</div>';
    }
  });

  pngBtn.addEventListener('click', () => {
    try {
      triggerDownload(canvas.toDataURL('image/png'), (chartData.title || 'chart').replace(/\s+/g, '_') + '.png');      pngBtn.textContent = 'Saved!';
      setTimeout(() => { pngBtn.textContent = 'PNG'; }, 1800);
    } catch (e) { /* ignore */ }
  });

  return card;
}

// ── Create a Mermaid diagram card (roadmap/flow/timeline) ───
function createMermaidCard(source) {
  const card = document.createElement('div');
  card.className = 'mermaid-card';
  const src = (source || '').trim();

  if (typeof mermaid === 'undefined') {
    card.innerHTML = '<div class="chart-fallback">Mermaid load nahi hua — internet connection check karo.</div>';
    return card;
  }
  if (!src) {
    card.innerHTML = '<div class="chart-fallback">Diagram source empty.</div>';
    return card;
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'chart-title-row';
  const title = document.createElement('span');
  title.className = 'chart-title';
  title.textContent = 'Diagram / Roadmap';
  toolbar.appendChild(title);
  const pngBtn = document.createElement('button');
  pngBtn.className = 'file-gen-download-btn';
  pngBtn.textContent = 'PNG';
  pngBtn.title = 'Download diagram as image';
  toolbar.appendChild(pngBtn);
  card.appendChild(toolbar);

  const wrap = document.createElement('div');
  wrap.className = 'mermaid-wrap';
  wrap.textContent = 'Rendering diagram…';
  card.appendChild(wrap);

  const uid = 'mmd' + Date.now() + '_' + Math.floor(Math.random() * 99999);
  mermaid.initialize({ startOnLoad: false, theme: 'dark', fontFamily: 'Inter, sans-serif' });
  mermaid.render(uid, src)
    .then(({ svg }) => {
      wrap.innerHTML = svg;
      wrap.dataset.svg = svg;
      pngBtn.addEventListener('click', () => downloadSvgAsPng(svg, 'diagram'));
    })
    .catch(err => {
      wrap.innerHTML = `<div class="chart-fallback">Diagram render error: ${escHtml(err.message)}</div><pre class="plain-code"><code>${escHtml(src)}</code></pre>`;
    });

  return card;
}

function downloadSvgAsPng(svgText, name) {
  try {
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width  = Math.max(1, Math.round(img.width * 2));
      canvas.height = Math.max(1, Math.round(img.height * 2));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#0d0f14';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      triggerDownload(canvas.toDataURL('image/png'), (name || 'diagram').replace(/\s+/g, '_') + '.png');
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  } catch (e) { /* ignore */ }
}

function chartConfig(chartData) {
  const type = (chartData.type || 'bar').toLowerCase();
  const cfg = {
    type,
    data: chartData.data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#c9d1d9' } },
      },
    },
  };
  if (chartData.title) {
    cfg.options.plugins.title = { display: true, text: chartData.title, color: '#e2e8f0', font: { size: 13 } };
  }
  if (['bar', 'line', 'scatter', 'bubble'].includes(type)) {
    cfg.options.scales = {
      x: { ticks: { color: '#9ca3af' }, grid: { color: 'rgba(255,255,255,0.06)' } },
      y: { ticks: { color: '#9ca3af' }, grid: { color: 'rgba(255,255,255,0.06)' } },
    };
  }
  return cfg;
}

function computeQuickStats(dataset) {
  const data = (dataset && dataset.data) || [];
  const nums = data.filter(v => typeof v === 'number' && isFinite(v));
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = nums.reduce((a, b) => a + b, 0);
  const mean = sum / nums.length;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const fmt = n => Math.round(n * 100) / 100;
  return `${dataset.label ? dataset.label + ': ' : ''}n=${nums.length} · total=${fmt(sum)} · avg=${fmt(mean)} · min=${fmt(sorted[0])} · max=${fmt(sorted[sorted.length - 1])} · median=${fmt(median)}`;
}

// ── Create a download card element ───────────────────
function createFileCard(lang, filename, content) {
  const meta = FILE_TYPE_META[lang] || { icon: '', label: lang.toUpperCase() + ' File', ext: lang, mime: 'text/plain' };
  // Determine final filename
  let finalName = filename;
  if (meta.ext && !filename.includes('.')) {
    finalName = filename + '.' + meta.ext;
  }
  // Handle special filenames like Dockerfile / Makefile
  if (lang === 'dockerfile' && !filename.includes('.')) finalName = 'Dockerfile';
  if (lang === 'makefile'   && !filename.includes('.')) finalName = 'Makefile';

  const fileContent = String(content || '');
  const lineCount = fileContent.split('\n').length;
  const byteSize  = new TextEncoder().encode(fileContent).length;

  const card = document.createElement('div');
  card.className = 'file-gen-card';
  card.innerHTML = `
    <div class="file-gen-header">
      <div class="file-gen-icon">${meta.icon}</div>
      <div class="file-gen-info">
        <div class="file-gen-name">${escHtml(finalName)}</div>
        <div class="file-gen-meta">${escHtml(meta.label)} &bull; ${lineCount} lines &bull; ${formatBytes(byteSize)}</div>
      </div>
      <button class="file-gen-preview-btn" title="Toggle preview"></button>
    </div>
    <div class="file-gen-preview">
      ${buildFilePreview(lang, content)}
    </div>
    <div class="file-gen-actions">
      <button class="file-gen-download-btn">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Download ${escHtml(finalName)}
      </button>
      <button class="file-gen-copy-btn">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        Copy
      </button>
      <button class="file-gen-save-btn" title="Store this file in My Files (only when you click)">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
        Save to My Files
      </button>
    </div>
  `;

  // Preview toggle (expanded by default)
  card.querySelector('.file-gen-preview-btn').addEventListener('click', () => {
    const prev = card.querySelector('.file-gen-preview');
    prev.classList.toggle('hidden');
    card.querySelector('.file-gen-preview-btn').textContent = prev.classList.contains('hidden') ? '' : '';
  });

  // Download
  card.querySelector('.file-gen-download-btn').addEventListener('click', () => {
    const blob = new Blob([content], { type: meta.mime });
    const url  = URL.createObjectURL(blob);
    triggerDownload(url, finalName, 2000);
    // Animate button
    const btn = card.querySelector('.file-gen-download-btn');
    btn.textContent = 'Downloaded!';
    btn.style.background = 'rgba(34, 197, 94, 0.2)';
    btn.style.borderColor = '#22c55e';
    setTimeout(() => {
      btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Download ${escHtml(finalName)}`;
      btn.style.background = '';
      btn.style.borderColor = '';
    }, 2500);
  });

  // Copy
  card.querySelector('.file-gen-copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(content);
      const btn = card.querySelector('.file-gen-copy-btn');
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy`;
      }, 1800);
    } catch (e) { /* ignore */ }
  });

  // Save to My Files (opt-in — only stores when Master clicks)
  card.querySelector('.file-gen-save-btn').addEventListener('click', async () => {
    const btn = card.querySelector('.file-gen-save-btn');
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    btn.textContent = 'Saving…';
    const ok = await saveGeneratedFile(finalName, content, meta.mime);
    delete btn.dataset.busy;
    btn.textContent = ok ? 'Saved to My Files' : 'Save failed';
    if (ok) setTimeout(() => { btn.textContent = 'Save to My Files'; }, 3000);
  });

  return card;
}

// ── Render a rich live preview for a generated file ───
function buildFilePreview(lang, content) {
  const lines = content.trimEnd().split('\n');
  if (lang === 'csv' || lang === 'tsv') {
    const sep = lang === 'tsv' ? /\t/ : /,/;
    const rows = lines.slice(0, 9).map(l => l.split(sep).map(c => c.trim()));
    if (rows.length && rows.some(r => r.length > 0)) {
      const maxCols = Math.max(...rows.map(r => r.length));
      let t = '<table class="md-table"><thead><tr>';
      rows[0].forEach(c => { t += `<th>${escHtml(c)}</th>`; });
      t += '</tr></thead><tbody>';
      rows.slice(1).forEach(r => {
        t += '<tr>';
        for (let i = 0; i < maxCols; i++) t += `<td>${escHtml(r[i] || '')}</td>`;
        t += '</tr>';
      });
      t += '</tbody></table>';
      if (lines.length > 9) t += `<div class="file-preview-note">… +${lines.length - 9} more rows</div>`;
      return t;
    }
    return `<pre class="file-gen-code"><code>${escHtml(content.trimEnd())}</code></pre>`;
  }
  if (lang === 'json') {
    try {
      const pretty = JSON.stringify(JSON.parse(content), null, 2);
      const shown = pretty.length > 2500 ? pretty.slice(0, 2500) + '\n… (truncated)' : pretty;
      return `<pre class="file-gen-code"><code>${escHtml(shown)}</code></pre>`;
    } catch (e) {
      return `<pre class="file-gen-code"><code>${escHtml(content.trimEnd())}</code></pre>`;
    }
  }
  if (lang === 'markdown' || lang === 'md') {
    return `<div class="file-gen-md-preview">${renderTextContent(content.trim())}</div>`;
  }
  const shown = lines.slice(0, 40).join('\n');
  const extra = lines.length > 40 ? `\n… +${lines.length - 40} more lines` : '';
  return `<pre class="file-gen-code"><code>${escHtml(shown + extra)}</code></pre>`;
}

// ── Store a generated file into My Files (Firestore + Cloudinary) ───
async function saveGeneratedFile(name, content, mime) {
  try {
    const file = new File([content], name, { type: mime || 'text/plain' });
    const formData = new FormData();
    formData.append('file', file);
    await apiFetch('/api/files/upload', {
      method: 'POST',
      body: formData,
    });
    return true;
  } catch (err) {
    return false;
  }
}

// ── Simple text → HTML (basic markdown + code blocks) ─
function renderTextContent(text) {
  // Escape HTML first
  let html = text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  // Protect code blocks + inline code so markdown inside them stays raw
  const stash = [];
  const stashToken = () => `\u0000STASH${stash.length - 1}\u0000`;
  const unstash = (s) => s.replace(/\u0000STASH(\d+)\u0000/g, (_, i) => stash[+i]);

  html = html.replace(/```[\w]*\n([\s\S]*?)```/g, (_, c) => {
    stash.push(`<pre class="plain-code"><code>${c.trimEnd()}</code></pre>`);
    return stashToken();
  });
  html = html.replace(/`([^`]+)`/g, (_, c) => {
    stash.push(`<code class="inline-code">${c}</code>`);
    return stashToken();
  });

  // ── Markdown links [text](url) → clickable <a> — MUST run before plain URL auto-linker
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, linkText, url) => {
    // Strip any accidental trailing punctuation from URL
    const cleanUrl = url.replace(/[.,;:!?<>]+$/, '').replace(/<.*$/, '').replace(/\)+$/, (m) => {
      const opens  = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      return closes > opens ? '' : m;
    });
    const safeUrl = sanitizeHref(cleanUrl);
    // Stash immediately so the auto-linker below never re-processes this <a> tag
    stash.push(`<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="md-link">${linkText}</a>`);
    return stashToken();
  });

  // Auto-link bare URLs (clickable) — runs after Markdown link step so [text](url) is already consumed
  html = html.replace(/(https?:\/\/[^\s<>"'(\[]+)/g, (url) => {
    // Skip if this URL is already inside an href (already linked by Markdown pass)
    let clean = url.replace(/[.,;:!?]+$/, '');
    clean = clean.replace(/[)\]}]+$/, (m) => {
      const opens  = (clean.match(/[(\[{]/g) || []).length;
      const closes = (clean.match(/[)\]}]/g) || []).length;
      return closes > opens ? '' : m;
    });
    const safeUrl = sanitizeHref(clean);
    return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${clean}</a>`;
  });


  // Bold **text**
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
  // Headers
  html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
  html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  // Bullet + numbered lists (group consecutive items into one list)
  html = html.replace(/^(?:[-*] |\d+\. )(.+)$/gm, (line) => `<li>${line.replace(/^(?:[-*] |\d+\. )/, '')}</li>`);
  html = html.replace(/((?:<li>.*?<\/li>\n?)+)/g, '<ul>$1</ul>');
  html = html.replace(/<ul>([\s\S]*?)<\/ul>/g, (_, inner) => '<ul>' + inner.replace(/\n/g, '') + '</ul>');
  // Markdown tables (| a | b |) — grouped into styled <table>
  html = html.replace(/((?:^\|.*\|(?:\n|$))+)/gm, (tableBlock) => {
    const lines = tableBlock.trim().split('\n').filter(l => l.trim().startsWith('|') && l.trim().endsWith('|'));
    if (lines.length < 2) return tableBlock;
    const parseRow = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const header = parseRow(lines[0]);
    const sep    = parseRow(lines[1]);
    const isSep  = sep.length > 0 && sep.every(c => /^:?-{2,}:?$/.test(c));
    if (!isSep) return tableBlock;
    let out = '<table class="md-table"><thead><tr>';
    header.forEach(h => { out += `<th>${h}</th>`; });
    out += '</tr></thead><tbody>';
    lines.slice(2).forEach(line => {
      out += '<tr>';
      parseRow(line).forEach(c => { out += `<td>${c}</td>`; });
      out += '</tr>';
    });
    out += '</tbody></table>';
    return out;
  });
  // Line breaks (collapse 3+ blank lines so spacing stays tight)
  html = html.replace(/\n{3,}/g, '\n\n');
  html = html.replace(/\n/g, '<br>');

  return unstash(html);
}

function appendMessage(role, content, animate = true, sender = null, timeStr = null) {
  const container = document.getElementById('messages-container');

  // Remove welcome screen if present
  const welcome = document.getElementById('welcome-screen');
  if (welcome) welcome.remove();

  const row = document.createElement('div');
  row.className = `message-row ${role}`;
  if (!animate) row.style.animation = 'none';

  const bubbleWrapper = document.createElement('div');
  bubbleWrapper.className = 'message-bubble-wrapper';

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  if (sender === 'bob') bubble.classList.add('bob');

  if (role === 'assistant' && content) {
    // Parse for downloadable file blocks
    const blocks = parseFileBlocks(content);
    const hasFileBlocks = blocks.some(b => b.type === 'file' || b.type === 'filespec');

    blocks.forEach(block => {
      if (block.type === 'file') {
        bubble.appendChild(createFileCard(block.lang, block.filename, block.content));
      } else if (block.type === 'schedule') {
        bubble.appendChild(createScheduleCard(block.data));
      } else if (block.type === 'chart') {
        bubble.appendChild(createChartCard(block.data));
      } else if (block.type === 'mermaid') {
        bubble.appendChild(createMermaidCard(block.source));
      } else if (block.type === 'builder') {
        bubble.appendChild(createBuilderDelegationCard(block.data));
      } else if (block.type === 'builder-invalid') {
        bubble.appendChild(createBuilderInvalidCard(block));
      } else if (block.type === 'hackathon') {
        bubble.appendChild(createHackathonDetectedCard(block.data));
      } else if (block.type === 'filespec') {
        bubble.appendChild(createFilespecCard(block.data));
      } else if (block.content && block.content.trim()) {
        const textDiv = document.createElement('div');
        textDiv.className = 'msg-text-content';
        textDiv.innerHTML = renderTextContent(block.content);
        bubble.appendChild(textDiv);
      }
    });

    // If only file cards (no accompanying text), add a tiny label above
    if (hasFileBlocks && blocks.filter(b => b.type === 'text' && b.content.trim()).length === 0) {
      const label = document.createElement('div');
      label.className = 'file-gen-label';
      label.textContent = 'File generated — ready to download:';
      bubble.insertBefore(label, bubble.firstChild);
    }
    // Add Speak Audio Button for Bob's responses
    const speakBtn = document.createElement('button');
    speakBtn.className = 'bubble-speak-btn';
    speakBtn.title = 'Listen to Bob (Hinglish)';
    speakBtn.innerHTML = 'Listen';
    speakBtn.addEventListener('click', () => speakHinglishText(content, speakBtn));
    bubble.appendChild(speakBtn);

    // ── GitHub Direct Link Buttons ──────────────────────────────
    const ghLinkRe = /\[([^\]]+)\]\((https?:\/\/github\.com\/[^)\s]+)\)/g;
    const ghLinks = [];
    let ghMatch;
    while ((ghMatch = ghLinkRe.exec(content)) !== null) {
      const label = ghMatch[1].trim();
      let url = ghMatch[2].replace(/[.,;:!?<>]+$/, '').replace(/<.*$/, '');
      if (!ghLinks.find(l => l.url === url)) ghLinks.push({ label, url });
    }
    if (ghLinks.length > 0) {
      const linkStrip = document.createElement('div');
      linkStrip.className = 'gh-link-strip';
      ghLinks.forEach(({ label, url }) => {
        const btn = document.createElement('a');
        btn.href = sanitizeHref(url);
        btn.target = '_blank';
        btn.rel = 'noopener noreferrer';
        btn.className = 'gh-link-btn';
        const repoPath = url.replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
        btn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;margin-top:1px"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61-.546-1.385-1.335-1.755-1.335-1.755-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 21.795 24 17.295 24 12c0-6.63-5.37-12-12-12"/></svg><span>${escHtml(repoPath)}</span>`;
        linkStrip.appendChild(btn);
      });
      bubble.appendChild(linkStrip);
    }
    // ────────────────────────────────────────────────────────────

    // Auto-speak if TTS is enabled
    if (isTTSEnabled && animate && sender !== 'bob') {
      speakHinglishText(content, speakBtn);
    }
  } else {
    bubble.textContent = content;
  }

  bubbleWrapper.appendChild(bubble);

  // Timestamp badge under message
  const nowDisplayTime = timeStr || new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  const timeBadge = document.createElement('div');
  timeBadge.className = 'message-time-badge';
  timeBadge.textContent = nowDisplayTime;
  bubbleWrapper.appendChild(timeBadge);

  row.appendChild(bubbleWrapper);
  container.appendChild(row);
  scrollToBottom();
  return row;
}


// ── Bob → Builder delegation card ───────────────────
function createBuilderDelegationCard(data) {
  const card = document.createElement('div');
  card.className = 'builder-delegation-card';
  card.innerHTML = `
    <div class="file-gen-header">
      <div class="file-gen-icon"></div>
      <div class="file-gen-info">
        <div class="file-gen-name">Bob the Builder — ${escHtml(data.title || 'Project')}</div>
        <div class="file-gen-meta">Bob Builder ko de raha hai…</div>
      </div>
    </div>
    <div class="builder-delegation-body">Builder se baat ho rahi hai — jawab ka wait karo…</div>
  `;
  delegateToBuilder(data, card);
  return card;
}

function createBuilderInvalidCard(block) {
  const card = document.createElement('div');
  card.className = 'builder-delegation-card builder-invalid';
  card.innerHTML = `
    <div class="file-gen-header">
      <div class="file-gen-icon"></div>
      <div class="file-gen-info">
        <div class="file-gen-name">Builder delegation incomplete</div>
        <div class="file-gen-meta">Bob ka builder block adhoora tha</div>
      </div>
    </div>
    <div class="builder-delegation-body">${escHtml(block.error || 'invalid builder block')}. Builder ko kuch nahi bheja gaya. Bob se dobara kahna ki pura 'instruction' ke saath builder block bheje.</div>
  `;
  return card;
}

async function delegateToBuilder(data, card) {
  try {
    if (!data.instruction || typeof data.instruction !== 'string' || !data.instruction.trim()) {
      throw new Error('instruction is required');
    }
    const out = await apiFetch('/api/builder/delegate', {
      method: 'POST',
      body: JSON.stringify({
        title: data.title,
        instruction: data.instruction,
        sessionId: data.sessionId || null,
      }),
    });
    const body = card.querySelector('.builder-delegation-body');
    const meta = card.querySelector('.file-gen-meta');

    meta.textContent = 'Builder ne jawab de diya';
    body.innerHTML = '';
    const replyDiv = document.createElement('div');
    replyDiv.className = 'msg-text-content';
    const isLong = out.reply.length > 700;
    const preview = isLong ? out.reply.slice(0, 700) + '\n\n…' : out.reply;
    replyDiv.innerHTML = renderTextContent(preview);
    body.appendChild(replyDiv);

    if (isLong) {
      let expanded = false;
      const expandBtn = document.createElement('button');
      expandBtn.className = 'builder-open-btn';
      expandBtn.textContent = 'Show Full Output';
      expandBtn.addEventListener('click', () => {
        expanded = !expanded;
        replyDiv.innerHTML = renderTextContent(expanded ? out.reply : preview);
        expandBtn.textContent = expanded ? 'Collapse Output' : 'Show Full Output';
      });
      body.appendChild(expandBtn);
    }
  } catch (err) {
    const body = card.querySelector('.builder-delegation-body');
    body.textContent = 'Builder delegation failed: ' + err.message;
  }
}

// ═══════════════════════════════════════════════════════
// HINGLISH VOICE SPEECH ENGINE (Web Speech API - 100% Free & Private)
// ═══════════════════════════════════════════════════════
let isTTSEnabled = true;
let currentUtterance = null;
let currentSpeechBtn = null;

const ttsBtn   = document.getElementById('tts-toggle-btn');
const ttsIcon  = document.getElementById('tts-icon');
const ttsLabel = document.getElementById('tts-label');

if (ttsBtn) {
  ttsBtn.addEventListener('click', () => {
    isTTSEnabled = !isTTSEnabled;
    if (!isTTSEnabled && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    ttsIcon.textContent  = isTTSEnabled ? '' : '';
    ttsLabel.textContent = isTTSEnabled ? 'Voice ON' : 'Voice OFF';
    ttsBtn.style.opacity = isTTSEnabled ? '1' : '0.6';
  });
}

function cleanTextForSpeech(rawText) {
  return rawText
    .replace(/```[\s\S]*?```/g, '') // strip code blocks
    .replace(/`([^`]+)`/g, '$1')     // inline code
    .replace(/[*_#~]/g, '')           // markdown formatting
    .replace(/(https?:\/\/[^\s]+)/g, '') // URLs
    // Strip all emojis & pictographic unicode (they sound ridiculous when spoken)
    .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')  // Supplemental symbols, Emoji
    .replace(/[\u{2600}-\u{27BF}]/gu, '')    // Misc symbols, Dingbats
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, '') // All emoji ranges
    .replace(/[\u{200D}\u{FE0F}]/gu, '')     // ZWJ & variation selectors
    .replace(/\s{2,}/g, ' ')                 // Collapse extra spaces left by removed emojis
    .trim();
}

function speakHinglishText(text, btnElement = null) {
  if (!('speechSynthesis' in window)) return;

  // If this bubble is already speaking, treat the click as STOP — don't restart.
  if (btnElement && currentSpeechBtn === btnElement && window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
    currentSpeechBtn = null;
    currentUtterance = null;
    btnElement.innerHTML = 'Listen';
    return;
  }

  const speechText = cleanTextForSpeech(text);
  if (!speechText) return;

  window.speechSynthesis.cancel(); // stop previous speech

  const utterance = new SpeechSynthesisUtterance(speechText);
  currentUtterance = utterance;
  currentSpeechBtn = btnElement || null;

  // Rate & Pitch tuned for natural Hinglish conversational tone
  utterance.rate  = 1.05;
  utterance.pitch = 1.0;

  // Get available browser voices
  const voices = window.speechSynthesis.getVoices();

  // Smart Voice Picker: Preference: hi-IN (Hindi India) > en-IN (English India) > Default
  const hindiVoice = voices.find(v => v.lang === 'hi-IN' || v.lang === 'hi_IN');
  const indianEngVoice = voices.find(v => v.lang === 'en-IN' || v.lang === 'en_IN' || v.name.includes('India'));

  if (hindiVoice) {
    utterance.voice = hindiVoice;
    utterance.lang  = 'hi-IN';
  } else if (indianEngVoice) {
    utterance.voice = indianEngVoice;
    utterance.lang  = 'en-IN';
  } else {
    utterance.lang  = 'hi-IN'; // Fallback
  }

  if (btnElement) {
    btnElement.innerHTML = 'Stop';
    utterance.onend = () => { btnElement.innerHTML = 'Listen'; if (currentSpeechBtn === btnElement) currentSpeechBtn = null; };
    utterance.onerror = () => { btnElement.innerHTML = 'Listen'; if (currentSpeechBtn === btnElement) currentSpeechBtn = null; };
  }

  window.speechSynthesis.speak(utterance);
}

// Pre-load voices on browser ready
if ('speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}

function showTypingIndicator() {
  const container = document.getElementById('messages-container');
  const row = document.createElement('div');
  row.className = 'message-row assistant';
  row.id = 'typing-row';
  row.innerHTML = `<div class="message-bubble"><div class="typing-indicator"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="typing-label">Bob is thinking…</span></div></div>`;
  container.appendChild(row);
  scrollToBottom();
}

function removeTypingIndicator() {
  const row = document.getElementById('typing-row');
  if (!row) return;
  row.classList.add('typing-fade');
  setTimeout(() => row.remove(), 260);
}

function scrollToBottom() {
  const c = document.getElementById('messages-container');
  requestAnimationFrame(() => {
    c.scrollTop = c.scrollHeight;
    setTimeout(() => { c.scrollTop = c.scrollHeight; }, 50);
  });
}

// ═══════════════════════════════════════════════════════
// SEND MESSAGE
// ═══════════════════════════════════════════════════════

const messageInput = document.getElementById('message-input');
const sendBtn      = document.getElementById('send-btn');

function adjustTextareaHeight(el, maxH = 180) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, maxH) + 'px';
}

function attachAutoResizeTextarea(id, sendFn) {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('input', () => adjustTextareaHeight(el));
  el.addEventListener('paste', () => setTimeout(() => adjustTextareaHeight(el), 0));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendFn();
    }
  });
}

messageInput.addEventListener('input', () => {
  adjustTextareaHeight(messageInput);
  updateSendBtnState();
});

messageInput.addEventListener('paste', () => {
  setTimeout(() => adjustTextareaHeight(messageInput), 0);
});

messageInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (!isSending && !sendBtn.disabled) sendMessage();
  }
});

// ── Multi-File & Paste Support (Ctrl+V) ─────────────────
let pendingFiles = [];
let pendingPasteImages = [];

messageInput.addEventListener('paste', (e) => {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;

  let hasFile = false;
  for (const item of items) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (!file) continue;
      hasFile = true;
      if (file.type.startsWith('image/')) {
        pendingPasteImages.push(file);
      } else {
        pendingFiles.push(file);
      }
    }
  }

  if (hasFile) {
    e.preventDefault();
    renderAllPreviews();
    updateSendBtnState();
  }
});

let pendingHackPasteImage = null;
let pendingStalkPasteImage = null;

function setupPasteImageSupport(textareaId, previewId, setPendingFn, clearFn) {
  const ta = document.getElementById(textareaId);
  if (!ta) return;
  ta.addEventListener('paste', (e) => {
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (!file) return;
        setPendingFn(file);
        const reader = new FileReader();
        reader.onload = (ev) => {
          const preview = document.getElementById(previewId);
          preview.classList.remove('hidden');
          preview.innerHTML = `
            <div class="paste-img-preview">
              <img src="${ev.target.result}" alt="Screenshot preview" class="paste-thumb" />
              <div class="paste-img-info">
                <span class="file-type-badge"></span>
                <span>Screenshot pasted <span style="color:var(--text3)">(${formatBytes(file.size)})</span></span>
              </div>
              <button class="remove-file">✕</button>
            </div>
          `;
          preview.querySelector('.remove-file').addEventListener('click', clearFn);
        };
        reader.readAsDataURL(file);
        return;
      }
    }
  });
}

setupPasteImageSupport('hack-chat-input', 'hack-file-preview', (f) => { pendingHackPasteImage = f; }, clearPastedHackImage);
setupPasteImageSupport('stalk-chat-input', 'stalk-file-preview', (f) => { pendingStalkPasteImage = f; }, clearPastedStalkImage);

function clearPastedHackImage() {
  pendingHackPasteImage = null;
  const p = document.getElementById('hack-file-preview');
  if (p && !pendingHackFile) { p.classList.add('hidden'); p.innerHTML = ''; }
}

function clearPastedStalkImage() {
  pendingStalkPasteImage = null;
  const p = document.getElementById('stalk-file-preview');
  if (p && !pendingStalkFile) { p.classList.add('hidden'); p.innerHTML = ''; }
}

sendBtn.addEventListener('click', sendMessage);

// ── Welcome screen suggestion chips ───────────────────
const WELCOME_SUGGESTIONS = [
  { icon: '', label: 'Aaj ka market batao' },
  { icon: '', label: 'Mumbai ka weather' },
  { icon: '', label: 'Meri memory kya hai' },
  { icon: '', label: 'DSA roadmap banao' },
  { icon: '', label: 'Ek data chart banao' },
];
function renderWelcomeSuggestions() {
  const wrap = document.getElementById('welcome-suggestions');
  if (!wrap) return;
  wrap.innerHTML = '';
  WELCOME_SUGGESTIONS.forEach(s => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'welcome-chip';
    chip.innerHTML = `<span>${s.icon}</span> ${s.label}`;
    chip.addEventListener('click', () => {
      messageInput.value = s.label;
      sendBtn.disabled = false;
      sendMessage();
    });
    wrap.appendChild(chip);
  });
}
renderWelcomeSuggestions();

// ── HQ Section switcher (Bob HQ ⇄ Builder HQ) ────────
function updateWelcomeText() {
  const title = document.getElementById('welcome-title');
  const sub   = document.getElementById('welcome-sub');
  const btn   = document.getElementById('welcome-new-chat');
  if (!title) return;
  title.textContent = "Hi, I'm Bob";
  sub.textContent = 'Your personal AI assistant with memory. Start a new chat or select one from the sidebar.';
  if (btn) btn.textContent = 'Start New Chat';
}

function showWelcome() {
  const c = document.getElementById('messages-container');
  c.innerHTML = `
    <div class="welcome-screen" id="welcome-screen">
      <img src="/logo.png" class="welcome-cat-logo" alt="Bob" />
      <h1 id="welcome-title">Hi, I'm Bob</h1>
      <p id="welcome-sub">Your personal AI assistant with memory. Start a new chat or select one from the sidebar.</p>
      <button id="welcome-new-chat" class="btn-primary">Start New Chat</button>
      <div class="welcome-suggestions" id="welcome-suggestions"></div>
    </div>
  `;
  document.getElementById('welcome-new-chat').addEventListener('click', createNewSession);
  updateWelcomeText();
  renderWelcomeSuggestions();
}

function syncHqSwitchUI() {
  document.querySelectorAll('#hq-switch .persona-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.hq === currentHqSection);
  });
}

function shiftHqSection(section, { openHq = true } = {}) {
  const next = section === 'automate' ? 'automate' : 'bob';
  currentHqSection = next;
  localStorage.setItem('bob_hq_section', next);
  syncHqSwitchUI();
  if (openHq) {
    showView('hq', { force: true });
    loadHQSummary();
  }
}

document.body.classList.remove('persona-builder');
syncHqSwitchUI();
document.querySelectorAll('#hq-switch .persona-btn').forEach(btn => {
  btn.addEventListener('click', () => shiftHqSection(btn.dataset.hq, { openHq: true }));
});

async function sendMessage() {
  if (isSending) return;

  const text  = messageInput.value.trim();
  const model = document.getElementById('model-selector').value || undefined;

  if (!text && pendingFiles.length === 0 && pendingPasteImages.length === 0 && !pendingStorageFile) return;

  isSending = true;
  sendBtn.disabled = true;

  try {
    if (!currentSession) {
      await createNewSession();
      if (!currentSession) return;
    }

    // Collect image URLs and documents for Bob
    const imageUrls = [];
    const documents = [];

    // Upload pasted screenshots if any
    if (pendingPasteImages.length > 0) {
      const pasteUploads = await Promise.all(
        pendingPasteImages.map(img => uploadImageFile(img, 'pasted-screenshot'))
      );
      pasteUploads.filter(Boolean).forEach(url => imageUrls.push(url));
      clearPastedImage();
    }

    // Attach file chosen from Storage (No re-upload needed)
    if (pendingStorageFile) {
      const isImg = pendingStorageFile.resourceType === 'image' || (pendingStorageFile.originalName || '').match(/\.(jpg|jpeg|png|gif|webp)$/i);
      if (isImg && pendingStorageFile.url) {
        imageUrls.push(pendingStorageFile.url);
      } else {
        documents.push({
          id: pendingStorageFile.id || pendingStorageFile._id,
          url: pendingStorageFile.url,
          name: pendingStorageFile.originalName || pendingStorageFile.publicId || 'Storage File',
          extractedText: pendingStorageFile.extractedText || '',
          textExtracted: !!pendingStorageFile.textExtracted,
          extractionError: pendingStorageFile.extractionError || null,
        });
      }
      clearPendingStorageFile();
    }

    // Upload newly attached files from disk if any
    if (pendingFiles.length > 0) {
      const uploadedRecords = await uploadPendingFile();
      for (const uploadedRecord of uploadedRecords) {
        if (!uploadedRecord) continue;
        const isImage = uploadedRecord.resourceType === 'image' || (uploadedRecord.originalName || '').match(/\.(jpg|jpeg|png|gif|webp)$/i);
        if (isImage) {
          imageUrls.push(uploadedRecord.url);
        } else {
          documents.push({
            id: uploadedRecord.id,
            url: uploadedRecord.url,
            name: uploadedRecord.originalName,
            extractedText: uploadedRecord.extractedText || '',
            textExtracted: !!uploadedRecord.textExtracted,
            extractionError: uploadedRecord.extractionError || null,
          });
        }
      }
    }

    // If only an image/document was sent with no text, add a default prompt
    const finalText = text
      || (imageUrls.length ? 'Yeh screenshot dekho aur mujhe samjhao ismein kya hai.' : '')
      || (documents.length ? 'Is document ko dekho aur mujhe samjhao ismein kya hai.' : '');
    if (!finalText) return;

    // Clear input
    messageInput.value = '';
    messageInput.style.height = 'auto';
    messageInput.focus();

    // Show user message (with image/doc indicators if applicable)
    let prefix = '';
    if (imageUrls.length > 0 && documents.length > 0) {
      prefix = `[${imageUrls.length} image(s), ${documents.length} document(s) attached]\n`;
    } else if (imageUrls.length > 1) {
      prefix = `[${imageUrls.length} images attached]\n`;
    } else if (imageUrls.length === 1) {
      prefix = `[Screenshot attached]\n`;
    } else if (documents.length > 1) {
      prefix = `[${documents.length} documents attached]\n`;
    } else if (documents.length === 1) {
      prefix = `[Document attached: ${documents[0].name}]\n`;
    }

    const displayText = prefix ? `${prefix}${text || 'Yeh dekho aur samjhao'}` : text;
    appendMessage('user', displayText);

    // Show typing
    showTypingIndicator();

    const payload = { sessionId: currentSession.id, message: finalText, model };
    if (imageUrls.length) payload.imageUrls = imageUrls;
    if (documents.length) payload.documents = documents;
    if (collabMode) payload.collab = true;

    const data = await apiFetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (data.updatedTitle && currentSession) {
      currentSession.title = data.updatedTitle;
      const titleEl = document.getElementById('chat-session-title');
      if (titleEl) titleEl.textContent = data.updatedTitle;
      const activeItem = document.querySelector(`.session-item[data-id="${currentSession.id}"]`);
      if (activeItem) {
        activeItem.dataset.title = data.updatedTitle;
        const titleSpan = activeItem.querySelector('.session-title');
        if (titleSpan) titleSpan.textContent = data.updatedTitle;
      }
      await loadSessions();
      if (typeof loadFacts === 'function') {
        loadFacts().catch(() => {});
      }
    }

    removeTypingIndicator();
    appendMessage('assistant', data.reply);

    // Surface which model actually ran. `routing` is non-empty ONLY when the
    // server shifted off the requested model — e.g. an image attached while
    // DeepSeek (text-only) was picked, or a prompt too big for its context.
    if (data.model) {
      const selEl = document.getElementById('model-selector');
      const shifted = Array.isArray(data.routing) && data.routing.length > 0;
      if (selEl) {
        selEl.title = shifted
          ? `Auto-switched to ${data.model} — ${data.routing.join(' | ')}`
          : `Preferred model — Bob auto-switches if it can't handle your input (images, huge docs). Last used: ${data.model}`;
      }
      if (shifted) console.info('[Bob] model auto-switched →', data.model, data.routing);
    }
  } catch (err) {
    removeTypingIndicator();
    appendMessage('assistant', `Error: ${err.message}`);
  } finally {
    isSending = false;
    updateSendBtnState();
  }
}

// ═══════════════════════════════════════════════════════
// FILE UPLOAD
// ═══════════════════════════════════════════════════════

function setupFileInputHandlers(inputId, previewId, clearFn) {
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;
  inputEl.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let icon = '';
    const type = file.type || '', name = file.name.toLowerCase();
    if (type.startsWith('image/')) icon = '';
    else if (type.startsWith('audio/')) icon = '';
    else if (type.startsWith('video/')) icon = '';
    else if (type.includes('pdf')) icon = '';
    else if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.xlsx') || name.endsWith('.xls')) icon = '';
    else if (name.endsWith('.json') || name.endsWith('.py') || name.endsWith('.js') || name.endsWith('.ts')) icon = '';

    const preview = document.getElementById(previewId);
    preview.classList.remove('hidden');
    preview.innerHTML = `
      <span class="file-type-badge">${icon}</span>
      <span>${escHtml(file.name)} <span style="color:var(--text3)">(${formatBytes(file.size)})</span></span>
      <button class="remove-file">✕</button>
    `;
    preview.querySelector('.remove-file').addEventListener('click', () => clearFn(previewId, inputId));
  });
}

let pendingHackFile = null;
let pendingStalkFile = null;
let pendingStorageFile = null;

function getAttachedFileIcon(file) {
  const type = file.type || '';
  const name = (file.name || '').toLowerCase();
  if (type.startsWith('image/')) return '';
  if (type.startsWith('audio/')) return '';
  if (type.startsWith('video/')) return '';
  if (type.includes('pdf')) return '';
  if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.xlsx') || name.endsWith('.xls')) return '';
  if (name.endsWith('.json')) return '';
  if (name.endsWith('.py')) return '';
  if (name.endsWith('.js') || name.endsWith('.ts')) return '';
  if (name.endsWith('.html') || name.endsWith('.htm')) return '';
  if (name.endsWith('.md')) return '';
  if (name.endsWith('.sql')) return '';
  if (name.endsWith('.cpp') || name.endsWith('.c') || name.endsWith('.java')) return '';
  if (name.endsWith('.sh') || name.endsWith('.bash')) return '';
  return '';
}

function renderAllPreviews() {
  const preview = document.getElementById('file-preview');
  if (!preview) return;

  const totalCount = pendingFiles.length + pendingPasteImages.length + (pendingStorageFile ? 1 : 0);
  if (totalCount === 0) {
    preview.classList.add('hidden');
    preview.innerHTML = '';
    return;
  }

  preview.classList.remove('hidden');
  preview.innerHTML = '';

  // 1. Attached disk files
  pendingFiles.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'file-preview-item';
    item.innerHTML = `
      <span class="file-type-badge">${getAttachedFileIcon(file)}</span>
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escHtml(file.name)}">${escHtml(file.name)} <span style="color:var(--text3)">(${formatBytes(file.size)})</span></span>
      <button type="button" class="remove-file" data-idx="${index}">✕</button>
    `;
    item.querySelector('.remove-file').addEventListener('click', (e) => {
      e.stopPropagation();
      pendingFiles.splice(index, 1);
      renderAllPreviews();
      updateSendBtnState();
    });
    preview.appendChild(item);
  });

  // 2. Pasted clipboard images
  pendingPasteImages.forEach((file, index) => {
    const item = document.createElement('div');
    item.className = 'file-preview-item';
    item.innerHTML = `
      <span class="file-type-badge"></span>
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Pasted #${index + 1} <span style="color:var(--text3)">(${formatBytes(file.size)})</span></span>
      <button type="button" class="remove-file" data-paste-idx="${index}">✕</button>
    `;
    item.querySelector('.remove-file').addEventListener('click', (e) => {
      e.stopPropagation();
      pendingPasteImages.splice(index, 1);
      renderAllPreviews();
      updateSendBtnState();
    });
    preview.appendChild(item);
  });

  // 3. Pending storage file
  if (pendingStorageFile) {
    const name = pendingStorageFile.originalName || pendingStorageFile.publicId || 'Storage Document';
    const icon = getFileIcon(name, pendingStorageFile.resourceType);
    const size = formatBytes(pendingStorageFile.sizeBytes || 0);
    const item = document.createElement('div');
    item.className = 'file-preview-item';
    item.innerHTML = `
      <span class="file-type-badge">${icon}</span>
      <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escHtml(name)}">${escHtml(name)} <span style="color:var(--text3)">(${size} • Storage)</span></span>
      <button type="button" class="remove-file" id="remove-storage-btn">✕</button>
    `;
    item.querySelector('.remove-file').addEventListener('click', (e) => {
      e.stopPropagation();
      pendingStorageFile = null;
      renderAllPreviews();
      updateSendBtnState();
    });
    preview.appendChild(item);
  }
}

function updateSendBtnState() {
  sendBtn.disabled = !messageInput.value.trim() && pendingFiles.length === 0 && pendingPasteImages.length === 0 && !pendingStorageFile;
}

function clearPendingStorageFile() {
  pendingStorageFile = null;
  renderAllPreviews();
  updateSendBtnState();
}

function clearPendingFile() {
  pendingFiles = [];
  const input = document.getElementById('file-upload-input');
  if (input) input.value = '';
  renderAllPreviews();
  updateSendBtnState();
}

function clearPastedImage() {
  pendingPasteImages = [];
  renderAllPreviews();
  updateSendBtnState();
}

function setStorageFileSelected(file) {
  pendingStorageFile = file;
  renderAllPreviews();
  updateSendBtnState();
  closeStorageFilePicker();
}

// ── Storage File Picker Modal Functions ─────────────────
async function openStorageFilePicker() {
  const modal = document.getElementById('storage-file-picker-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  
  const searchInput = document.getElementById('storage-picker-search');
  if (searchInput) {
    searchInput.value = '';
    searchInput.focus();
  }

  renderStoragePickerList();
  
  try {
    await loadFiles();
    renderStoragePickerList();
  } catch (e) {
    console.warn('Storage files refresh:', e.message);
  }
}

function closeStorageFilePicker() {
  const modal = document.getElementById('storage-file-picker-modal');
  if (modal) modal.classList.add('hidden');
}

function renderStoragePickerList() {
  const listEl = document.getElementById('storage-picker-list');
  const searchInput = document.getElementById('storage-picker-search');
  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
  if (!listEl) return;

  let files = allUploadedFiles || [];
  if (query) {
    files = files.filter(f => {
      const name = (f.originalName || f.publicId || '').toLowerCase();
      const ext = (f.extractedText || '').toLowerCase();
      return name.includes(query) || ext.includes(query);
    });
  }

  if (!files.length) {
    listEl.innerHTML = `
      <div style="text-align:center; padding:30px 10px; color:var(--text3);">
        <div style="font-size:32px; margin-bottom:8px;"></div>
        <p style="margin:0; font-size:13px;">${allUploadedFiles.length === 0 ? 'No files stored in Vault yet. Upload a file once first!' : 'No matching files found.'}</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = `
    <div class="storage-picker-grid">
      ${files.map(f => {
        const fileId = f.id || f._id || f.publicId;
        const name = f.originalName || f.publicId || 'Untitled File';
        const icon = getFileIcon(name, f.resourceType);
        const size = formatBytes(f.sizeBytes || 0);
        const status = f.textExtracted ? 'AI-Readable Document' : 'Asset / Media';
        return `
          <div class="storage-picker-card" data-picker-id="${escHtml(String(fileId))}">
            <div class="storage-picker-card-left">
              <span class="storage-picker-icon">${icon}</span>
              <div style="min-width:0; flex:1;">
                <div class="storage-picker-title" title="${escHtml(name)}">${escHtml(name)}</div>
                <div class="storage-picker-sub">${size} • ${status}</div>
              </div>
            </div>
            <button type="button" class="storage-picker-select-btn">Select</button>
          </div>
        `;
      }).join('')}
    </div>
  `;

  listEl.querySelectorAll('.storage-picker-card').forEach(card => {
    card.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const fileId = card.dataset.pickerId;
      const file = (allUploadedFiles || []).find(f => String(f.id || f._id || f.publicId) === String(fileId));
      if (file) {
        setStorageFileSelected(file);
      }
    });
  });
}

// Bind Storage Button click
document.getElementById('storage-files-btn')?.addEventListener('click', (e) => {
  e.preventDefault();
  openStorageFilePicker();
});
document.getElementById('storage-file-picker-close')?.addEventListener('click', (e) => {
  e.preventDefault();
  closeStorageFilePicker();
});
document.getElementById('storage-file-picker-backdrop')?.addEventListener('click', (e) => {
  e.preventDefault();
  closeStorageFilePicker();
});
document.getElementById('storage-picker-cancel-btn')?.addEventListener('click', (e) => {
  e.preventDefault();
  closeStorageFilePicker();
});
document.getElementById('storage-picker-search')?.addEventListener('input', () => renderStoragePickerList());


document.getElementById('file-upload-input').addEventListener('change', (e) => {
  const selectedFiles = Array.from(e.target.files || []);
  if (!selectedFiles.length) return;

  // Add selected files to pendingFiles list
  pendingFiles.push(...selectedFiles);

  renderAllPreviews();
  updateSendBtnState();
});


document.getElementById('hack-file-upload-input')?.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  pendingHackFile = file;
  let icon = file.type.startsWith('image/') ? '' : '';
  const preview = document.getElementById('hack-file-preview');
  preview.classList.remove('hidden');
  preview.innerHTML = `
    <span class="file-type-badge">${icon}</span>
    <span>${escHtml(file.name)} <span style="color:var(--text3)">(${formatBytes(file.size)})</span></span>
    <button class="remove-file" id="remove-hack-file-btn">✕</button>
  `;
  document.getElementById('remove-hack-file-btn').addEventListener('click', clearPendingHackFile);
});

document.getElementById('stalk-file-upload-input')?.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  pendingStalkFile = file;
  let icon = file.type.startsWith('image/') ? '' : '';
  const preview = document.getElementById('stalk-file-preview');
  preview.classList.remove('hidden');
  preview.innerHTML = `
    <span class="file-type-badge">${icon}</span>
    <span>${escHtml(file.name)} <span style="color:var(--text3)">(${formatBytes(file.size)})</span></span>
    <button class="remove-file" id="remove-stalk-file-btn">✕</button>
  `;
  document.getElementById('remove-stalk-file-btn').addEventListener('click', clearPendingStalkFile);
});

function clearPendingHackFile() {
  pendingHackFile = null;
  const p = document.getElementById('hack-file-preview');
  if (p) { p.classList.add('hidden'); p.innerHTML = ''; }
  const inp = document.getElementById('hack-file-upload-input');
  if (inp) inp.value = '';
}

function clearPendingStalkFile() {
  pendingStalkFile = null;
  const p = document.getElementById('stalk-file-preview');
  if (p) { p.classList.add('hidden'); p.innerHTML = ''; }
  const inp = document.getElementById('stalk-file-upload-input');
  if (inp) inp.value = '';
}

async function uploadPendingFile() {
  if (!currentSession || pendingFiles.length === 0) return [];
  const filesToUpload = [...pendingFiles];
  clearPendingFile();
  const results = await Promise.all(filesToUpload.map(f => uploadFileRecord(f)));
  return results.filter(Boolean);
}

/**
 * Uploads any file (attached or pasted) to backend, returns the FULL file
 * record (url, originalName, extractedText, textExtracted, ...) — not just
 * the URL — so callers can decide what to do with images vs. documents.
 */
async function uploadFileRecord(file) {
  const formData = new FormData();
  formData.append('file', file);

  try {
    const data = await apiFetch('/api/files/upload', {
      method: 'POST',
      body: formData,
    });
    return data.file || null;
  } catch (err) {
    appendMessage('assistant', `File upload failed: ${err.message}`, true);
    return null;
  }
}

// Back-compat thin wrapper: older call sites just want the URL (e.g. pasted
// screenshots for vision analysis).
async function uploadImageFile(file, label) {
  const record = await uploadFileRecord(file);
  return record ? record.url : null;
}

// ═══════════════════════════════════════════════════════
// MEMORY PANEL
// ═══════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════
// HQ / WORKSPACE VIEW ROUTER
// ═══════════════════════════════════════════════════════

function stopAllWorkspaceTimers(activeViewName = '') {
  if (activeViewName !== 'keys' && keysRefreshTimer) {
    clearInterval(keysRefreshTimer);
    keysRefreshTimer = null;
  }
  if (activeViewName !== 'stalking' && stalkPollTimer) {
    clearTimeout(stalkPollTimer);
    stalkPollTimer = null;
  }
  if (activeViewName !== 'website-tester' && testerPollTimer) {
    clearInterval(testerPollTimer);
    testerPollTimer = null;
  }
  if (activeViewName !== 'reel-web') {
    if (rwPollTimer) {
      clearInterval(rwPollTimer);
      rwPollTimer = null;
    }
    if (rwAnimId) {
      cancelAnimationFrame(rwAnimId);
      rwAnimId = null;
    }
  }
  if (activeViewName !== 'brag-video' && bragPollTimer) {
    clearInterval(bragPollTimer);
    bragPollTimer = null;
  }
  if (activeViewName !== 'yt-automate') {
    if (ytStudioPollTimer) {
      clearInterval(ytStudioPollTimer);
      ytStudioPollTimer = null;
    }
    if (ytStudioWatchTimer) {
      clearInterval(ytStudioWatchTimer);
      ytStudioWatchTimer = null;
    }
  }
}

function showView(name, opts = {}) {
  if (typeof closeMobileSidebar === 'function') closeMobileSidebar();
  // Toggle OFF if clicking the view that is already active (unless force: true)
  const activeView = document.querySelector('.view.active');
  const activeId = activeView ? activeView.id.replace('view-', '') : '';
  const next = (!opts.force && name && name === activeId) ? '' : (name || '');
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + next));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === next));
  stopAllWorkspaceTimers(next);
  // Remember where the user left off so we can reopen it after reload.
  localStorage.setItem('bob_last_view', next);
  return next;
}

// Reopen wherever the user was before closing/reloading the page.
async function restoreWorkspaceState() {
  const view = localStorage.getItem('bob_last_view') || '';
  const savedHq = localStorage.getItem('bob_hq_section') === 'automate' ? 'automate' : 'bob';
  currentHqSection = savedHq;
  syncHqSwitchUI();
  const sid = localStorage.getItem('bob_chat_session') || '';
  if (['hackathons', 'stalking', 'routines', 'live', 'memory', 'files', 'keys', 'hq', 'reel-web', 'yt-automate', 'cookies-b64'].includes(view)) {
    openHqCard(view);
    return;
  }
  if (!sid) return;
  try {
    await loadSessions();
    const row = document.querySelector(`.session-item[data-id="${sid}"]`);
    if (!row) { localStorage.removeItem('bob_chat_session'); return; }
    await selectSession({ id: sid, title: row.dataset.title });
  } catch (err) {
    localStorage.removeItem('bob_chat_session');
  }
}
function closeViews() { showView(''); if (keysRefreshTimer) { clearInterval(keysRefreshTimer); keysRefreshTimer = null; } }

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view;
    const opened = showView(view);          // toggles off if same view re-clicked
    if (!opened) return;                    // just closed → back to chat
    if (view === 'hq') loadHQSummary();
    if (view === 'hackathons') loadHackathons();
    if (view === 'stalking') loadStalking();
    if (view === 'routines') loadRoutines();
    if (view === 'live') loadLive();
  });
});

document.querySelectorAll('.view-close').forEach(btn => btn.addEventListener('click', closeViews));
document.querySelectorAll('.view .side-panel').forEach(p => p.classList.remove('hidden'));

document.getElementById('sidebar-session-label').addEventListener('click', () => { closeViews(); document.getElementById('message-input').focus(); });

// ── Bob + Builder collaboration state ───────────────
let collabMode = localStorage.getItem('bob_collab_mode') === '1';
function setCollabMode(on) {
  collabMode = !!on;
  localStorage.setItem('bob_collab_mode', collabMode ? '1' : '0');
  document.body.classList.toggle('collab-on', collabMode);
}
window.setCollabMode = setCollabMode;

// ── Generic app modal ────────────────────────────────
const appModal      = document.getElementById('app-modal');
const appModalTitle = document.getElementById('app-modal-title');
const appModalBody  = document.getElementById('app-modal-body');
function openModal(title, html) { appModalTitle.textContent = title; appModalBody.innerHTML = html; appModal.classList.remove('hidden'); }
function closeModal() { appModal.classList.add('hidden'); appModalBody.innerHTML = ''; }
document.getElementById('app-modal-close').addEventListener('click', closeModal);
appModal.addEventListener('click', (e) => { if (e.target === appModal) closeModal(); });

// ── Memory & Files are opened via the HQ cards ───────

// Monthly memory files
async function loadMonthlyFiles() {
  const list = document.getElementById('monthly-files-list');
  if (!list) return;
  try {
    const data = await apiFetch('/api/memory/months');
    const files = (data.files || []).sort((a, b) => (a.id < b.id ? 1 : -1));
    if (!files.length) {
      list.innerHTML = '<div class="empty-msg">No monthly memory files yet. Har month end par locked file banegi.</div>';
      return;
    }
    list.innerHTML = files.map(f => `
      <div class="weekly-file-item">
        <div class="weekly-file-info">
          <div class="weekly-file-name">${escHtml(f.filename || ('Bob-Memory-' + f.id + '.md'))}</div>
          <div class="weekly-file-meta">${escHtml(f.id)} · ${new Date(f.createdAt).toLocaleDateString()}</div>
        </div>
        <button class="weekly-file-dl" data-id="${escHtml(f.id)}">Download</button>
      </div>
    `).join('');
    list.querySelectorAll('.weekly-file-dl').forEach(btn => {
      btn.addEventListener('click', () => downloadMonthlyFile(btn.dataset.id));
    });
  } catch (err) {
    list.innerHTML = `<div class="empty-msg">Error: ${escHtml(err.message)}</div>`;
  }
}

async function downloadMonthlyFile(monthId) {
  try {
    const res = await fetch(`${API}/api/memory/months/${monthId}/download`, {
      headers: { 'Authorization': `Bearer ${idToken}` },
    });
    if (!res.ok) throw new Error('Download failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `Bob-Memory-${monthId}.md`, 2000);
  } catch (err) {
    alert('Failed to download: ' + err.message);
  }
}

// ═══════════════════════════════════════════════════════
// MEMORY HUB: CARDS, CATEGORY VIEW & BULK DOCUMENT EDITOR
// ═══════════════════════════════════════════════════════

const MEMORY_CATEGORIES = {
  habits: {
    key: 'habits',
    title: 'Habits & Preferences',
    tag: '[Habit/Preference]',
    icon: '',
    desc: 'Working habits, communication tone, coding preferences & active personal goals',
    emptyMsg: 'No habits or preferences recorded yet.',
  },
  main: {
    key: 'main',
    title: 'Main Memory',
    tag: '[Main]',
    icon: '',
    desc: 'Core profile facts, resume, life context & verified personal background',
    emptyMsg: 'No core memory facts recorded yet.',
  },
  hackathons: {
    key: 'hackathons',
    title: 'Hackathons',
    tag: '[Hackathons]',
    icon: '',
    desc: 'Competitions, problem statements, teams, rules & pitches',
    emptyMsg: 'No hackathon knowledge recorded yet.',
  },
  stalker: {
    key: 'stalker',
    title: 'Deep Research',
    tag: '[Research]',
    icon: '',
    desc: 'Target research — social handles (IG, LinkedIn, GitHub) aur crawled profiles',
    emptyMsg: 'Koi researched profile abhi save nahi hua.',
  },
  builder: {
    key: 'builder',
    title: 'Builder & Codebase',
    tag: '[Builder]',
    icon: '',
    desc: 'Vibecoding setups, architecture notes, tech stacks & DSA progress',
    emptyMsg: 'No builder or codebase knowledge recorded yet.',
  },
};

let allMemoryFacts = [];
let activeMemoryCat = 'all';
let activeDocEditCat = 'all';

function showMemorySubview(name) {
  const dashEl = document.getElementById('memory-dashboard-view');
  const catEl  = document.getElementById('memory-category-view');
  const docEl  = document.getElementById('memory-document-view');

  if (dashEl) dashEl.classList.toggle('hidden', name !== 'dashboard');
  if (catEl)  catEl.classList.toggle('hidden', name !== 'category');
  if (docEl)  docEl.classList.toggle('hidden', name !== 'document');
}

// ── Consolidate Memory Button ────────────────────────────
const memoryConsolidateBtn = document.getElementById('memory-consolidate-btn');
if (memoryConsolidateBtn) {
  memoryConsolidateBtn.addEventListener('click', async () => {
    memoryConsolidateBtn.disabled = true;
    memoryConsolidateBtn.textContent = 'Combining all stored memories…';
    try {
      const res = await apiFetch('/api/memory/consolidate', { method: 'POST' });
      await loadFacts();
      memoryConsolidateBtn.textContent = `Combined! (${res.newlyImported || 0} imported)`;
      setTimeout(() => {
        memoryConsolidateBtn.textContent = 'Combine & Import';
        memoryConsolidateBtn.disabled = false;
      }, 3000);
    } catch (err) {
      memoryConsolidateBtn.disabled = false;
      memoryConsolidateBtn.textContent = 'Combine & Import';
      alert('Failed: ' + err.message);
    }
  });
}

// ── All Memory Document Editor Button ────────────────────
const memoryAllDocBtn = document.getElementById('memory-all-doc-btn');
if (memoryAllDocBtn) {
  memoryAllDocBtn.addEventListener('click', () => {
    openDocumentEditor('all');
  });
}

// ── Global Search in Dashboard ───────────────────────────
const memoryGlobalSearch = document.getElementById('memory-global-search');
if (memoryGlobalSearch) {
  memoryGlobalSearch.addEventListener('input', () => {
    renderMemoryCardsGrid(memoryGlobalSearch.value.trim().toLowerCase());
  });
}

let cachedSessions = [];
let cachedHackathons = [];
let cachedStalkerProfiles = [];

// ── Load & Distribute Facts (Unified Memory Hub) ─────────
async function loadFacts() {
  const totalCountEl = document.getElementById('facts-total-count');
  try {
    const unifiedRes = await apiFetch('/api/memory/unified').catch(() => null);
    if (unifiedRes && unifiedRes.facts) {
      allMemoryFacts = unifiedRes.facts || [];
      cachedStalkerProfiles = unifiedRes.stalkerProfiles || [];
      cachedHackathons = unifiedRes.hackathons || [];
    } else {
      // Fallback
      const [factsRes, hackRes, stalkRes] = await Promise.all([
        apiFetch('/api/memory/facts'),
        apiFetch('/api/hackathons').catch(() => ({ hackathons: [] })),
        apiFetch('/api/stalking').catch(() => ({ profiles: [] })),
      ]);
      allMemoryFacts = factsRes.facts || [];
      cachedHackathons = hackRes.hackathons || [];
      cachedStalkerProfiles = stalkRes.profiles || [];
    }

    const sessRes = await apiFetch('/api/sessions').catch(() => ({ sessions: [] }));
    cachedSessions = (sessRes.sessions || []).filter(s => !s.title?.startsWith('') && !s.title?.startsWith('') && !s.title?.startsWith('') && !s.title?.startsWith(''));

    let totalPoints = allMemoryFacts.length;
    cachedStalkerProfiles.forEach(p => {
      totalPoints += (p.profileData?.summary?.length || 0);
    });
    cachedHackathons.forEach(h => {
      totalPoints += (h.rules?.length || 0);
    });

    if (totalCountEl) totalCountEl.textContent = totalPoints;

    renderMemoryCardsGrid();

    // If currently inside category view, re-render it
    const catEl = document.getElementById('memory-category-view');
    if (catEl && !catEl.classList.contains('hidden')) {
      renderCategoryFactsList();
    }
  } catch (err) {
    console.error('Error loading unified memory facts:', err);
  }
}

// ── Render 6 Category Cards Grid ─────────────────────────
function renderMemoryCardsGrid(filterQuery = '') {
  const grid = document.getElementById('memory-cards-grid');
  if (!grid) return;

  const cardKeys = Object.keys(MEMORY_CATEGORIES);

  grid.innerHTML = cardKeys.map(key => {
    const cat = MEMORY_CATEGORIES[key];
    let catFacts = allMemoryFacts.filter(f => (f.category || 'main') === key);

    let count = catFacts.length;
    let previews = [];

    if (key === 'stalker') {
      let stalkerInsights = [];
      cachedStalkerProfiles.forEach(p => {
        const pd = p.profileData || {};
        if (p.name) stalkerInsights.push(`Target: ${p.name}${pd.headline ? ` — ${pd.headline}` : ''}`);
        (pd.summary || []).slice(0, 1).forEach(s => stalkerInsights.push(`${s}`));
      });
      if (filterQuery) {
        catFacts = catFacts.filter(f => (f.text || '').toLowerCase().includes(filterQuery));
        stalkerInsights = stalkerInsights.filter(t => t.toLowerCase().includes(filterQuery));
      }
      count = catFacts.length + stalkerInsights.length;
      previews = [...stalkerInsights.slice(0, 2), ...catFacts.map(f => f.text).slice(0, 2)].slice(0, 2).map(t => ({ text: t }));
    } else if (key === 'hackathons') {
      let hackPointers = [];
      cachedHackathons.forEach(h => {
        hackPointers.push(`${h.title || 'Hackathon'}${h.prize ? ` (Prize: ${h.prize})` : ''}`);
        (h.rules || []).slice(0, 1).forEach(r => hackPointers.push(`Rule: ${r}`));
      });
      if (filterQuery) {
        catFacts = catFacts.filter(f => (f.text || '').toLowerCase().includes(filterQuery));
        hackPointers = hackPointers.filter(t => t.toLowerCase().includes(filterQuery));
      }
      count = catFacts.length + hackPointers.length;
      previews = [...hackPointers.slice(0, 2), ...catFacts.map(f => f.text).slice(0, 2)].slice(0, 2).map(t => ({ text: t }));
    } else {
      if (filterQuery) {
        catFacts = catFacts.filter(f => (f.text || '').toLowerCase().includes(filterQuery));
      }
      count = catFacts.length;
      previews = catFacts.slice(0, 2);
    }

    return `
      <div class="memory-card" id="mem-card-${key}">
        <div>
          <div class="memory-card-header">
            <div class="memory-card-title-group">
              <div class="memory-card-icon">${cat.icon}</div>
              <div>
                <div class="memory-card-name">${escHtml(cat.title)}</div>
                <span class="memory-card-count-badge">${count} point${count === 1 ? '' : 's'}</span>
              </div>
            </div>
          </div>
          <div class="memory-card-desc">${escHtml(cat.desc)}</div>
          <div class="memory-card-preview">
            ${previews.length > 0
              ? previews.map(p => `<div class="memory-card-preview-item" title="${escHtml(p.text)}">${escHtml(p.text)}</div>`).join('')
              : `<div class="memory-card-preview-empty">${escHtml(cat.emptyMsg)}</div>`
            }
          </div>
        </div>
        <div class="memory-card-actions">
          <button class="memory-card-btn-open" data-open-cat="${key}">Open Card</button>
          <button class="memory-card-btn-icon" data-doc-cat="${key}" title="Edit as Document Page">Edit Page</button>
          <button class="memory-card-btn-icon" data-copy-cat="${key}" title="Copy Card Content">Copy</button>
        </div>
      </div>
    `;
  }).join('');

  // Attach card action listeners
  grid.querySelectorAll('[data-open-cat]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openCategoryView(btn.dataset.openCat);
    });
  });

  grid.querySelectorAll('.memory-card').forEach(card => {
    card.addEventListener('click', () => {
      const key = card.id.replace('mem-card-', '');
      openCategoryView(key);
    });
  });

  grid.querySelectorAll('[data-doc-cat]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openDocumentEditor(btn.dataset.docCat);
    });
  });

  grid.querySelectorAll('[data-copy-cat]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      copyCategoryFacts(btn.dataset.copyCat, btn);
    });
  });
}

// ── Category Detail View ─────────────────────────────────
function openCategoryView(catKey) {
  activeMemoryCat = catKey || 'habits';
  showMemorySubview('category');

  const cat = MEMORY_CATEGORIES[activeMemoryCat] || {
    title: 'All Memory Points',
    icon: '',
  };

  const titleEl = document.getElementById('cat-view-title');
  const iconEl  = document.getElementById('cat-view-icon');
  const inputEl = document.getElementById('fact-input');

  if (titleEl) titleEl.textContent = cat.title;
  if (iconEl)  iconEl.textContent  = cat.icon;
  if (inputEl) inputEl.placeholder = `Add a new point to ${cat.title}...`;

  // Update tabs active state
  document.querySelectorAll('#memory-cat-tabs .cat-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cat === activeMemoryCat);
  });

  renderCategoryFactsList();
}

let activeDocEditPage = null;

function getPageIcon(type, category) {
  if (type === 'stalker' || category === 'stalker') return '';
  if (type === 'hackathon' || category === 'hackathons') return '';
  if (type === 'chat') return '';
  if (category === 'habits') return '';
  if (category === 'builder') return '';
  return '';
}

function renderCategoryFactsList() {
  const list = document.getElementById('facts-list');
  const countEl = document.getElementById('cat-view-count');
  const filterCountEl = document.getElementById('cat-filter-count');
  const searchInput = document.getElementById('cat-fact-search');
  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

  if (!list) return;

  // ═══════════════════════════════════════════════════════════════════════
  // 1. STALKER INTELLIGENCE VIEW (Unified Deep Research & Chat Points)
  // ═══════════════════════════════════════════════════════════════════════
  if (activeMemoryCat === 'stalker') {
    let profiles = cachedStalkerProfiles || [];
    if (query) {
      profiles = profiles.filter(p => 
        (p.name || '').toLowerCase().includes(query) || 
        (p.profileData?.headline || '').toLowerCase().includes(query) ||
        (p.profileData?.summary || []).some(s => s.toLowerCase().includes(query))
      );
    }

    if (countEl) countEl.textContent = `${profiles.length} targets researched`;
    if (filterCountEl) filterCountEl.textContent = query ? `(${profiles.length} matching)` : '';

    if (!profiles.length && !allMemoryFacts.filter(f => f.category === 'stalker').length) {
      list.innerHTML = `<div class="empty-msg">No profiles researched yet. Deep Research workspace me add karo ya upar memory point add karo!</div>`;
      return;
    }

    list.innerHTML = `
      <div class="memory-pages-container">
        ${profiles.map(p => {
          const pd = p.profileData || {};
          const insights = pd.summary || [];
          const techList = pd.tech || [];
          const targetFacts = allMemoryFacts.filter(f => 
            (f.category === 'stalker' && (f.sourceTitle || '').toLowerCase() === (p.name || '').toLowerCase()) ||
            (p.chatSessionId && f.sessionId === p.chatSessionId)
          );

          return `
            <div class="memory-entity-card" id="stalker-mem-card-${p.id}">
              <div class="memory-entity-header">
                <div class="memory-entity-identity">
                  <div class="memory-entity-avatar"></div>
                  <div>
                    <div class="memory-entity-title">
                      ${escHtml(p.name)}
                      ${p.link && sanitizeHref(p.link) !== '#' ? `<a href="${escHtml(sanitizeHref(p.link))}" target="_blank" rel="noopener noreferrer" class="memory-entity-link" title="Open Link">↗ ${escHtml(p.link)}</a>` : ''}
                    </div>
                    ${pd.headline ? `<div class="memory-entity-headline">${escHtml(pd.headline)}</div>` : ''}
                    <div class="memory-entity-meta">
                      ${pd.location && pd.location !== 'unknown' ? `<span>${escHtml(pd.location)}</span>` : ''}
                      ${pd.githubHandle ? `<span>GitHub: @${escHtml(pd.githubHandle)}</span>` : ''}
                    </div>
                  </div>
                </div>
                <div class="memory-page-actions">
                  <button class="btn-small btn-open-stalker-ws" data-prof-id="${p.id}" style="background:rgba(var(--cyan-rgb),0.15); border:1px solid rgba(var(--cyan-rgb),0.3); color:var(--cyan);">Deep Research</button>
                  <button class="btn-small btn-add-target-fact" data-prof-id="${p.id}" data-target-name="${escHtml(p.name)}" style="background:var(--surface2); border:1px solid var(--border2); color:var(--text);">＋ Add Insight</button>
                </div>
              </div>

              ${techList.length ? `
                <div class="memory-entity-tech-row">
                  <strong style="font-size:11px; color:var(--text3); margin-right:4px;">TECH / SKILLS:</strong>
                  ${techList.map(t => `<span class="memory-entity-tech-pill">${escHtml(t)}</span>`).join('')}
                </div>
              ` : ''}

              <!-- Deep Research Insights List with Individual Delete/Prune -->
              <div class="memory-entity-insights">
                <div class="memory-entity-section-title">
                  <span>Deep Research Insights (${insights.length})</span>
                </div>
                ${insights.length ? insights.map((ins) => `
                  <div class="memory-insight-item">
                    <span class="memory-insight-text">• ${escHtml(ins)}</span>
                    <div class="memory-insight-actions">
                      <button class="fact-delete btn-delete-stalker-insight" data-prof-id="${p.id}" data-insight="${escHtml(ins)}" title="Delete this insight from memory">✕</button>
                    </div>
                  </div>
                `).join('') : `<div style="font-size:12px; color:var(--text3);">No summary insights captured yet.</div>`}
              </div>

              <!-- Chat Discussion Notes & Linked Facts -->
              ${targetFacts.length ? `
                <div style="margin-top:4px;">
                  <div class="memory-entity-section-title" style="margin-bottom:6px;">
                    <span>Chat Strategy Points & Notes (${targetFacts.length})</span>
                  </div>
                  <div class="memory-page-facts-list">
                    ${targetFacts.map(f => `
                      <div class="fact-item" id="fact-item-${f.id}">
                        <span class="fact-cat-badge"></span>
                        <span class="fact-text" id="fact-text-${f.id}">${escHtml(f.text)}</span>
                        <div class="fact-item-actions" id="fact-actions-${f.id}">
                          <button class="fact-edit-btn" data-id="${f.id}" title="Edit this point"></button>
                          <button class="fact-delete" data-id="${f.id}" title="Delete this point">✕</button>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;

    // Listeners for Stalker Memory View
    list.querySelectorAll('.btn-open-stalker-ws').forEach(btn => {
      btn.addEventListener('click', async () => {
        const profId = btn.dataset.profId;
        await openHqCard('stalking');
        if (typeof selectStalk === 'function') selectStalk(profId);
      });
    });

    list.querySelectorAll('.btn-delete-stalker-insight').forEach(btn => {
      btn.addEventListener('click', async () => {
        const profId = btn.dataset.profId;
        const insightText = btn.dataset.insight;
        if (!confirm('Are you sure you want to delete this insight from memory?')) return;
        try {
          await apiFetch('/api/memory/stalker-insight/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profId, insightText }),
          });
          await loadFacts();
        } catch (err) {
          alert('Failed to delete insight: ' + err.message);
        }
      });
    });

    list.querySelectorAll('.btn-add-target-fact').forEach(btn => {
      btn.addEventListener('click', async () => {
        const profId = btn.dataset.profId;
        const targetName = btn.dataset.targetName;
        const newText = prompt(`Add a new insight/point for target "${targetName}":`);
        if (!newText || !newText.trim()) return;
        try {
          await apiFetch('/api/memory/stalker-insight/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ profId, insightText: newText.trim() }),
          });
          await loadFacts();
        } catch (err) {
          alert('Failed to add insight: ' + err.message);
        }
      });
    });

    attachFactActionListeners(list);
    return;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 2. HACKATHONS INTELLIGENCE VIEW (Rules, Deadlines, & Chat Strategy)
  // ═══════════════════════════════════════════════════════════════════════
  if (activeMemoryCat === 'hackathons') {
    let hackathons = cachedHackathons || [];
    if (query) {
      hackathons = hackathons.filter(h => 
        (h.title || '').toLowerCase().includes(query) || 
        (h.description || '').toLowerCase().includes(query) ||
        (h.rules || []).some(r => r.toLowerCase().includes(query))
      );
    }

    if (countEl) countEl.textContent = `${hackathons.length} hackathons tracked`;
    if (filterCountEl) filterCountEl.textContent = query ? `(${hackathons.length} matching)` : '';

    if (!hackathons.length && !allMemoryFacts.filter(f => f.category === 'hackathons').length) {
      list.innerHTML = `<div class="empty-msg">No hackathons tracked yet. Add one in Hackathons Workspace or add a memory point above!</div>`;
      return;
    }

    list.innerHTML = `
      <div class="memory-pages-container">
        ${hackathons.map(h => {
          const rules = h.rules || [];
          const status = h.status || 'active';
          const badgeClass = status === 'live' ? 'memory-badge-live' : status === 'upcoming' ? 'memory-badge-upcoming' : 'memory-badge-ended';
          const hackFacts = allMemoryFacts.filter(f => 
            (f.category === 'hackathons' && (f.sourceTitle || '').toLowerCase() === (h.title || '').toLowerCase()) ||
            (h.chatSessionId && f.sessionId === h.chatSessionId)
          );

          const fmtDate = ts => ts ? new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
          const startStr = fmtDate(h.startDate);
          const endStr = fmtDate(h.endDate);

          return `
            <div class="memory-entity-card" id="hack-mem-card-${h.id}">
              <div class="memory-entity-header">
                <div class="memory-entity-identity">
                  <div class="memory-entity-avatar"></div>
                  <div>
                    <div class="memory-entity-title">
                      ${escHtml(h.title)}
                      <span class="${badgeClass}">${escHtml(status.toUpperCase())}</span>
                      ${h.link && sanitizeHref(h.link) !== '#' ? `<a href="${escHtml(sanitizeHref(h.link))}" target="_blank" rel="noopener noreferrer" class="memory-entity-link" title="Open Link">↗ ${escHtml(h.link)}</a>` : ''}
                    </div>
                    ${h.prize ? `<div style="font-size:12px; color:#34d399; font-weight:600; margin-top:2px;">Prize: ${escHtml(h.prize)}</div>` : ''}
                    <div class="memory-entity-meta">
                      ${startStr || endStr ? `<span>${startStr || 'Now'} – ${endStr || 'TBD'}</span>` : ''}
                      ${h.mode ? `<span>Mode: ${escHtml(h.mode)}</span>` : ''}
                    </div>
                  </div>
                </div>
                <div class="memory-page-actions">
                  <button class="btn-small btn-open-hack-chat" data-hack-id="${h.id}" style="background:rgba(245,158,11,0.15); border:1px solid rgba(245,158,11,0.3); color:#fbbf24;">Hackathon Chat</button>
                  <button class="btn-small btn-add-hack-rule" data-hack-id="${h.id}" data-hack-title="${escHtml(h.title)}" style="background:var(--surface2); border:1px solid var(--border2); color:var(--text);">＋ Add Rule/Note</button>
                </div>
              </div>

              ${h.description ? `
                <div style="font-size:13px; color:var(--text2); line-height:1.45;">
                  ${escHtml(h.description)}
                </div>
              ` : ''}

              <!-- Rules & Constraints List with Individual Delete/Prune -->
              <div class="memory-entity-insights">
                <div class="memory-entity-section-title">
                  <span>Rules & Requirements (${rules.length})</span>
                </div>
                ${rules.length ? rules.map((r) => `
                  <div class="memory-insight-item">
                    <span class="memory-insight-text">• ${escHtml(r)}</span>
                    <div class="memory-insight-actions">
                      <button class="fact-delete btn-delete-hack-rule" data-hack-id="${h.id}" data-rule="${escHtml(r)}" title="Delete this rule from memory">✕</button>
                    </div>
                  </div>
                `).join('') : `<div style="font-size:12px; color:var(--text3);">No explicit rules saved yet.</div>`}
              </div>

              <!-- Chat Discussion Notes & Linked Facts -->
              ${hackFacts.length ? `
                <div style="margin-top:4px;">
                  <div class="memory-entity-section-title" style="margin-bottom:6px;">
                    <span>Strategy & Discussion Points (${hackFacts.length})</span>
                  </div>
                  <div class="memory-page-facts-list">
                    ${hackFacts.map(f => `
                      <div class="fact-item" id="fact-item-${f.id}">
                        <span class="fact-cat-badge"></span>
                        <span class="fact-text" id="fact-text-${f.id}">${escHtml(f.text)}</span>
                        <div class="fact-item-actions" id="fact-actions-${f.id}">
                          <button class="fact-edit-btn" data-id="${f.id}" title="Edit this point"></button>
                          <button class="fact-delete" data-id="${f.id}" title="Delete this point">✕</button>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;

    // Listeners for Hackathons Memory View
    list.querySelectorAll('.btn-open-hack-chat').forEach(btn => {
      btn.addEventListener('click', async () => {
        const hackId = btn.dataset.hackId;
        await openHqCard('hackathons');
        if (typeof selectHack === 'function') selectHack(hackId);
      });
    });

    list.querySelectorAll('.btn-delete-hack-rule').forEach(btn => {
      btn.addEventListener('click', async () => {
        const hackId = btn.dataset.hackId;
        const ruleText = btn.dataset.rule;
        if (!confirm('Are you sure you want to delete this rule from memory?')) return;
        try {
          await apiFetch('/api/memory/hackathon-rule/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hackId, ruleText }),
          });
          await loadFacts();
        } catch (err) {
          alert('Failed to delete rule: ' + err.message);
        }
      });
    });

    list.querySelectorAll('.btn-add-hack-rule').forEach(btn => {
      btn.addEventListener('click', async () => {
        const hackId = btn.dataset.hackId;
        const hackTitle = btn.dataset.hackTitle;
        const newText = prompt(`Add a new rule or note for "${hackTitle}":`);
        if (!newText || !newText.trim()) return;
        try {
          await apiFetch('/api/memory/hackathon-rule/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hackId, ruleText: newText.trim() }),
          });
          await loadFacts();
        } catch (err) {
          alert('Failed to add rule: ' + err.message);
        }
      });
    });

    attachFactActionListeners(list);
    return;
  }

  // ═══════════════════════════════════════════════════════════════════════
  // 3. HABITS, BUILDER, VAULT & MAIN MEMORY VIEWS (Grouped Pages)
  // ═══════════════════════════════════════════════════════════════════════
  let items = allMemoryFacts;
  if (activeMemoryCat !== 'all') {
    items = items.filter(f => (f.category || 'main') === activeMemoryCat);
  }

  if (countEl) countEl.textContent = `${items.length} points`;

  if (query) {
    items = items.filter(f => (f.text || '').toLowerCase().includes(query) || (f.sourceTitle || '').toLowerCase().includes(query));
    if (filterCountEl) filterCountEl.textContent = `(${items.length} matching)`;
  } else {
    if (filterCountEl) filterCountEl.textContent = '';
  }

  // Group facts by Page (sourceTitle) & Entity Cards
  const pageMap = new Map();

  if (activeMemoryCat === 'main') {
    cachedSessions.forEach(s => {
      const title = s.title || `Chat ${s.id.slice(-5)}`;
      pageMap.set(title.toLowerCase(), {
        title,
        type: 'chat',
        category: 'main',
        sessionId: s.id,
        facts: [],
      });
    });
  } else if (activeMemoryCat === 'habits') {
    pageMap.set('habits & preferences', {
      title: 'Habits & Preferences',
      type: 'habits',
      category: 'habits',
      facts: [],
    });
  }

  // Build a lookup map: sessionId -> pageMap key (for fast sessionId-based fact assignment)
  const sessionIdToKey = new Map();
  if (activeMemoryCat === 'main') {
    cachedSessions.forEach(s => {
      const title = s.title || `Chat ${s.id.slice(-5)}`;
      sessionIdToKey.set(s.id, title.toLowerCase());
    });
  }

  items.forEach(f => {
    const fCat = f.category || 'main';
    const rawTitle = (f.sourceTitle || '').trim();
    const defaultTitle = fCat === 'habits' ? 'Habits & Preferences' : 'General Profile & Background';
    let pageTitle = rawTitle || defaultTitle;
    if (fCat === 'main' && (pageTitle === 'Main Memory' || !rawTitle)) {
      pageTitle = 'General Profile & Background';
    }

    let key = pageTitle.toLowerCase();

    // ── FIX: If we're in 'main' category and the fact has a sessionId,
    // always attach it to that session's page (even if sourceTitle changed/mismatches)
    if (activeMemoryCat === 'main' && f.sessionId && sessionIdToKey.has(f.sessionId)) {
      key = sessionIdToKey.get(f.sessionId);
    }

    if (!pageMap.has(key)) {
      pageMap.set(key, {
        title: pageTitle,
        type: f.sourceType || 'chat',
        category: fCat,
        sessionId: f.sessionId || null,
        facts: [],
      });
    }
    pageMap.get(key).facts.push(f);
  });

  // For 'main' category, hide sessions that have no facts saved (reduces clutter)
  let pages = Array.from(pageMap.values());
  if (activeMemoryCat === 'main') {
    // Always show pages with facts; show empty pages only if there are no other pages with facts
    const pagesWithFacts = pages.filter(p => p.facts.length > 0);
    pages = pagesWithFacts.length > 0 ? pagesWithFacts : pages;
  }

  if (!pages.length) {
    list.innerHTML = `<div class="empty-msg">No chats or memory pages found. Add a point above to start!</div>`;
    return;
  }

  list.innerHTML = `
    <div class="memory-pages-container">
      ${pages.map(page => {
        const pageIcon = getPageIcon(page.type, page.category);
        const hasFacts = page.facts.length > 0;
        return `
          <div class="memory-page-box" data-page-title="${escHtml(page.title)}">
            <div class="memory-page-header">
              <div class="memory-page-title-group">
                <span style="font-size:16px;">${pageIcon}</span>
                <span class="memory-page-title">${escHtml(page.title)}</span>
                <span class="memory-page-type-tag ${page.type}">${escHtml(page.type)}</span>
                <span class="cat-count-pill">${page.facts.length} point${page.facts.length === 1 ? '' : 's'}</span>
              </div>
              <div class="memory-page-actions">
                <button class="btn-small btn-edit-page" data-cat="${activeMemoryCat}" data-page="${escHtml(page.title)}" title="Edit page as document">Edit Page</button>
                <button class="btn-small btn-add-to-page" data-cat="${activeMemoryCat}" data-page="${escHtml(page.title)}" data-session-id="${page.sessionId || ''}" title="Add point to this page" style="background:var(--surface2); border:1px solid var(--border2); color:var(--text);">＋ Add</button>
                <button class="btn-small btn-copy-page" data-page="${escHtml(page.title)}" title="Copy page content" style="background:var(--surface2); border:1px solid var(--border2); color:var(--text);">Copy</button>
              </div>
            </div>
            <div class="memory-page-facts-list">
              ${hasFacts
                ? page.facts.map(f => {
                    const fCat = f.category || 'main';
                    const catMeta = MEMORY_CATEGORIES[fCat] || { icon: '', title: 'Main' };
                    return `
                      <div class="fact-item" id="fact-item-${f.id}">
                        <span class="fact-cat-badge" title="Category: ${catMeta.title}">${catMeta.icon}</span>
                        <span class="fact-text" id="fact-text-${f.id}">${escHtml(f.text)}</span>
                        <div class="fact-item-actions" id="fact-actions-${f.id}">
                          <select class="fact-cat-select" data-id="${f.id}" title="Move to another category card">
                            ${Object.keys(MEMORY_CATEGORIES).map(k => `
                              <option value="${k}" ${k === fCat ? 'selected' : ''}>${MEMORY_CATEGORIES[k].icon} ${MEMORY_CATEGORIES[k].title}</option>
                            `).join('')}
                          </select>
                          <button class="fact-edit-btn" data-id="${f.id}" title="Edit this point"></button>
                          <button class="fact-delete" data-id="${f.id}" title="Delete this point">✕</button>
                        </div>
                      </div>
                    `;
                  }).join('')
                : (page.latestSummary
                    ? ''
                    : `<div class="memory-card-preview-empty" style="padding:12px 16px; color:var(--text-muted); font-size:13px;">No explicit memory points saved yet. <a href="#" class="quick-add-link" data-page="${escHtml(page.title)}" data-session-id="${page.sessionId || ''}" style="color:var(--primary); font-weight:600; text-decoration:underline;">＋ Add key takeaway</a></div>`)
              }
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;


  // Page Action Listeners
  list.querySelectorAll('.btn-edit-page').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openDocumentEditor(btn.dataset.cat, btn.dataset.page);
    });
  });

  list.querySelectorAll('.quick-add-link, .btn-add-to-page').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.preventDefault();
      const pageTitle = btn.dataset.page;
      const sessId = btn.dataset.sessionId || null;
      const pointText = prompt(`Add a new memory point to "${pageTitle}":`);
      if (!pointText || !pointText.trim()) return;
      try {
        await apiFetch('/api/memory/facts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: pointText.trim(),
            category: activeMemoryCat !== 'all' ? activeMemoryCat : null,
            sourceTitle: pageTitle,
            sourceType: activeMemoryCat === 'stalker' ? 'stalker' : activeMemoryCat === 'hackathons' ? 'hackathon' : 'chat',
            sessionId: sessId,
          }),
        });
        await loadFacts();
      } catch (err) {
        alert('Failed to add point: ' + err.message);
      }
    });
  });

  list.querySelectorAll('.btn-copy-page').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const pageTitle = btn.dataset.page;
      const pageFacts = allMemoryFacts.filter(f => (f.sourceTitle || '').toLowerCase() === pageTitle.toLowerCase());
      const text = pageFacts.map(f => f.text).join('\n');
      navigator.clipboard.writeText(text).then(() => {
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = 'Copy'; }, 2000);
      });
    });
  });

  attachFactActionListeners(list);
}

function attachFactActionListeners(container) {
  if (!container) return;

  // Category relocate select listener
  container.querySelectorAll('.fact-cat-select').forEach(sel => {
    sel.addEventListener('change', async () => {
      const factId = sel.dataset.id;
      const newCat = sel.value;
      try {
        await apiFetch(`/api/memory/facts/${factId}/category`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category: newCat }),
        });
        await loadFacts();
      } catch (err) {
        alert('Failed to change category: ' + err.message);
      }
    });
  });

  // Delete listener
  container.querySelectorAll('.fact-delete:not(.btn-delete-stalker-insight):not(.btn-delete-hack-rule)').forEach(btn => {
    btn.addEventListener('click', () => deleteFact(btn.dataset.id));
  });

  // Inline edit listener
  container.querySelectorAll('.fact-edit-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const itemEl = document.getElementById(`fact-item-${id}`);
      const textEl = document.getElementById(`fact-text-${id}`);
      const actionsEl = document.getElementById(`fact-actions-${id}`);
      if (!textEl || !actionsEl || !itemEl) return;
      const currentText = textEl.textContent.trim();

      textEl.style.display = 'none';
      actionsEl.style.display = 'none';

      const editWrap = document.createElement('div');
      editWrap.id = `fact-edit-wrap-${id}`;
      editWrap.style.display = 'flex';
      editWrap.style.gap = '6px';
      editWrap.style.flex = '1';
      editWrap.style.alignItems = 'center';
      editWrap.innerHTML = `
        <input class="fact-edit-input" id="fact-input-${id}" value="${escHtml(currentText)}" />
        <button class="fact-save-btn" id="fact-save-${id}">Save</button>
        <button class="fact-cancel-btn" id="fact-cancel-${id}">Cancel</button>
      `;

      itemEl.appendChild(editWrap);

      const inputEl = document.getElementById(`fact-input-${id}`);
      inputEl.focus();

      const saveEdit = async () => {
        const newText = inputEl.value.trim();
        if (!newText) return;
        try {
          await apiFetch(`/api/memory/facts/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: newText }),
          });
          await loadFacts();
        } catch (err) {
          alert('Failed to update: ' + err.message);
        }
      };

      document.getElementById(`fact-save-${id}`).addEventListener('click', saveEdit);
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveEdit();
        if (e.key === 'Escape') renderCategoryFactsList();
      });
      document.getElementById(`fact-cancel-${id}`).addEventListener('click', () => {
        editWrap.remove();
        textEl.style.display = '';
        actionsEl.style.display = '';
      });
    });
  });
}

// ── Navigation Listeners ─────────────────────────────────
const backToCardsBtn = document.getElementById('memory-back-to-cards-btn');
if (backToCardsBtn) {
  backToCardsBtn.addEventListener('click', () => {
    showMemorySubview('dashboard');
  });
}

const catFactSearch = document.getElementById('cat-fact-search');
if (catFactSearch) {
  catFactSearch.addEventListener('input', () => {
    renderCategoryFactsList();
  });
}

// Category Tabs Click
const memoryCatTabs = document.getElementById('memory-cat-tabs');
if (memoryCatTabs) {
  memoryCatTabs.querySelectorAll('.cat-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      openCategoryView(btn.dataset.cat);
    });
  });
}

// Add Fact Button
const addFactBtn = document.getElementById('add-fact-btn');
if (addFactBtn) {
  addFactBtn.addEventListener('click', async () => {
    const input = document.getElementById('fact-input');
    let text = input.value.trim();
    if (!text) return;

    // If in habits view and not prefixed, add tag
    if (activeMemoryCat === 'habits' && !text.toLowerCase().startsWith('[habit/preference]')) {
      text = `[Habit/Preference]: ${text}`;
    }

    const defaultTitle = activeMemoryCat === 'stalker' ? 'Deep Research' : activeMemoryCat === 'hackathons' ? 'Hackathons' : activeMemoryCat === 'habits' ? 'Habits & Preferences' : (currentSession?.title || 'Main Memory');

    try {
      await apiFetch('/api/memory/facts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          category: activeMemoryCat !== 'all' ? activeMemoryCat : null,
          sourceTitle: defaultTitle,
          sourceType: activeMemoryCat === 'stalker' ? 'stalker' : activeMemoryCat === 'hackathons' ? 'hackathon' : 'chat',
          sessionId: currentSession?.id || null,
        }),
      });
      input.value = '';
      await loadFacts();
    } catch (err) {
      alert('Failed to add point: ' + err.message);
    }
  });
}

const factInputEl = document.getElementById('fact-input');
if (factInputEl) {
  factInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const addBtn = document.getElementById('add-fact-btn');
      if (addBtn) addBtn.click();
    }
  });
}

async function deleteFact(id) {
  try {
    await apiFetch(`/api/memory/facts/${id}`, { method: 'DELETE' });
    await loadFacts();
  } catch (err) {
    alert('Failed to delete point: ' + err.message);
  }
}

// ── Full-Page Document Editor ────────────────────────────
function openDocumentEditor(targetCat, pageTitle = null) {
  activeDocEditCat = targetCat || 'habits';
  activeDocEditPage = pageTitle || null;
  showMemorySubview('document');

  const titleEl = document.getElementById('doc-editor-title');
  const textarea = document.getElementById('doc-editor-textarea');

  let targetFacts = allMemoryFacts;
  let catTitle = 'All Memory Database';

  if (activeDocEditPage) {
    catTitle = `Page: ${activeDocEditPage}`;
    targetFacts = allMemoryFacts.filter(f => (f.sourceTitle || '').toLowerCase() === activeDocEditPage.toLowerCase());
  } else if (activeDocEditCat !== 'all') {
    const cat = MEMORY_CATEGORIES[activeDocEditCat] || { title: activeDocEditCat, icon: '' };
    catTitle = `${cat.icon} ${cat.title}`;
    targetFacts = allMemoryFacts.filter(f => (f.category || 'main') === activeDocEditCat);
  }

  if (titleEl) titleEl.textContent = `Document Editor: ${catTitle}`;

  // Populate textarea with plain lines
  const lines = targetFacts.map(f => f.text || '').filter(Boolean);
  textarea.value = lines.join('\n');

  updateDocStats();
  textarea.focus();
}

function updateDocStats() {
  const textarea = document.getElementById('doc-editor-textarea');
  const linesEl  = document.getElementById('doc-stats-lines');
  const charsEl  = document.getElementById('doc-stats-chars');

  if (!textarea) return;
  const content = textarea.value;
  const lines = content.split('\n').filter(l => l.trim().length > 0);

  if (linesEl) linesEl.textContent = `Lines/Points: ${lines.length}`;
  if (charsEl) charsEl.textContent = `Characters: ${content.length}`;
}

const docTextarea = document.getElementById('doc-editor-textarea');
if (docTextarea) {
  docTextarea.addEventListener('input', updateDocStats);
}

// Document Editor Back Button
const docBackBtn = document.getElementById('doc-back-btn');
if (docBackBtn) {
  docBackBtn.addEventListener('click', () => {
    if (activeDocEditCat === 'all' && !activeDocEditPage) {
      showMemorySubview('dashboard');
    } else {
      openCategoryView(activeDocEditCat);
    }
  });
}

// Document Copy Button
const docCopyBtn = document.getElementById('doc-copy-btn');
if (docCopyBtn) {
  docCopyBtn.addEventListener('click', () => {
    const textarea = document.getElementById('doc-editor-textarea');
    const toast = document.getElementById('doc-copy-toast');
    if (!textarea) return;

    navigator.clipboard.writeText(textarea.value).then(() => {
      if (toast) {
        toast.classList.remove('hidden');
        setTimeout(() => toast.classList.add('hidden'), 2500);
      }
    }).catch(err => {
      alert('Copy failed: ' + err.message);
    });
  });
}

// Document Clean Lines Button
const docCleanBtn = document.getElementById('doc-clean-btn');
if (docCleanBtn) {
  docCleanBtn.addEventListener('click', () => {
    const textarea = document.getElementById('doc-editor-textarea');
    if (!textarea) return;
    const cleanLines = textarea.value
      .split(/\r?\n/)
      .map(l => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(l => l.length > 0);
    textarea.value = cleanLines.join('\n');
    updateDocStats();
  });
}

// Document Save Button
const docSaveBtn = document.getElementById('doc-save-btn');
if (docSaveBtn) {
  docSaveBtn.addEventListener('click', async () => {
    const textarea = document.getElementById('doc-editor-textarea');
    if (!textarea) return;

    docSaveBtn.disabled = true;
    docSaveBtn.textContent = 'Saving All Points…';

    const points = textarea.value
      .split(/\r?\n/)
      .map(l => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(l => l.length > 0);

    try {
      if (activeDocEditPage) {
        await apiFetch('/api/memory/page', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: activeDocEditCat !== 'all' ? activeDocEditCat : 'main',
            sourceTitle: activeDocEditPage,
            sourceType: activeDocEditCat === 'stalker' ? 'stalker' : activeDocEditCat === 'hackathons' ? 'hackathon' : 'chat',
            points,
          }),
        });
      } else if (activeDocEditCat === 'all') {
        const factsByCategory = { habits: [], main: [], hackathons: [], stalker: [], builder: [] };
        const existingCatByText = new Map();
        (allMemoryFacts || []).forEach(f => {
          const key = String(f.text || '').trim().toLowerCase();
          if (key && !existingCatByText.has(key)) {
            existingCatByText.set(key, factsByCategory[f.category] ? f.category : 'main');
          }
        });
        points.forEach(pt => {
          const lower = pt.toLowerCase();
          let cat = existingCatByText.get(lower);
          if (!cat) {
            if (lower.startsWith('[habit/preference]')) cat = 'habits';
            else if (lower.startsWith('[hackathon')) cat = 'hackathons';
            else if (lower.startsWith('[research') || lower.startsWith('[stalker')) cat = 'stalker';
            else if (lower.startsWith('[builder')) cat = 'builder';
            else cat = 'main';
          }
          factsByCategory[cat].push(pt);
        });
        await apiFetch('/api/memory/bulk-all', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ factsByCategory }),
        });
      } else {
        await apiFetch('/api/memory/bulk-category', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category: activeDocEditCat, points }),
        });
      }

      await loadFacts();
      docSaveBtn.textContent = 'Saved Successfully!';

      setTimeout(() => {
        docSaveBtn.disabled = false;
        docSaveBtn.textContent = 'Save All Changes';
        if (activeDocEditCat === 'all' && !activeDocEditPage) {
          showMemorySubview('dashboard');
        } else {
          openCategoryView(activeDocEditCat);
        }
      }, 1000);
    } catch (err) {
      docSaveBtn.disabled = false;
      docSaveBtn.textContent = 'Save All Changes';
      alert('Save failed: ' + err.message);
    }
  });
}

// Category Detail Bulk Edit & Copy All Buttons
const catDocEditBtn = document.getElementById('cat-doc-edit-btn');
if (catDocEditBtn) {
  catDocEditBtn.addEventListener('click', () => {
    openDocumentEditor(activeMemoryCat);
  });
}

const catCopyAllBtn = document.getElementById('cat-copy-all-btn');
if (catCopyAllBtn) {
  catCopyAllBtn.addEventListener('click', () => {
    copyCategoryFacts(activeMemoryCat, catCopyAllBtn);
  });
}

function copyCategoryFacts(catKey, triggerBtn) {
  let facts = allMemoryFacts;
  if (catKey !== 'all') {
    facts = facts.filter(f => (f.category || 'main') === catKey);
  }
  const text = facts.map(f => f.text || '').filter(Boolean).join('\n');
  navigator.clipboard.writeText(text).then(() => {
    const orig = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.textContent = 'Copied!';
      setTimeout(() => { triggerBtn.textContent = orig; }, 2000);
    }
  }).catch(err => {
    alert('Copy failed: ' + err.message);
  });
}

// ═══════════════════════════════════════════════════════
// FILE VAULT & STORAGE WORKSPACE
// ═══════════════════════════════════════════════════════

let allUploadedFiles = [];
let activeFileFilter = 'all';
let activePreviewFile = null;

function getFileExtension(filename) {
  const parts = String(filename || '').split('.');
  return parts.length > 1 ? parts.pop().toLowerCase() : '';
}

function getFileIcon(filename, resourceType) {
  const ext = getFileExtension(filename);
  if (['pdf'].includes(ext)) return '';
  if (['doc', 'docx'].includes(ext)) return '';
  if (['xls', 'xlsx', 'csv', 'tsv'].includes(ext)) return '';
  if (['ppt', 'pptx'].includes(ext)) return '';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'ico'].includes(ext) || resourceType === 'image') return '';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac'].includes(ext)) return '';
  if (['mp4', 'webm', 'mov', 'mkv'].includes(ext) || resourceType === 'video') return '';
  if (['js', 'ts', 'jsx', 'tsx', 'py', 'cpp', 'c', 'java', 'cs', 'go', 'rs', 'php', 'swift', 'kt', 'sql', 'sh', 'bash', 'css', 'html', 'json', 'xml', 'yaml', 'yml'].includes(ext)) return '';
  if (['txt', 'md', 'toml'].includes(ext)) return '';
  return '';
}

function getFileCategory(filename, resourceType) {
  const ext = getFileExtension(filename);
  if (['pdf', 'doc', 'docx', 'ppt', 'pptx', 'txt', 'md'].includes(ext)) return 'docs';
  if (['xls', 'xlsx', 'csv', 'tsv'].includes(ext)) return 'sheets';
  if (['js', 'ts', 'jsx', 'tsx', 'py', 'cpp', 'c', 'java', 'cs', 'go', 'rs', 'php', 'swift', 'kt', 'sql', 'sh', 'bash', 'css', 'html', 'json', 'xml', 'yaml', 'yml'].includes(ext)) return 'code';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'mp3', 'wav', 'ogg', 'm4a', 'mp4', 'webm', 'mov'].includes(ext) || resourceType === 'image' || resourceType === 'video') return 'media';
  return 'docs';
}

async function loadFiles() {
  const totalEl    = document.getElementById('file-stat-total');
  const storageEl  = document.getElementById('file-stat-storage');
  const countAllEl = document.getElementById('tab-count-all');
  const readableEl = document.getElementById('file-stat-readable');
  const assetsEl   = document.getElementById('file-stat-assets');

  try {
    const { files } = await apiFetch('/api/files');
    allUploadedFiles = files || [];

    const readableCount = allUploadedFiles.filter(f => f.textExtracted).length;
    const assetsCount   = allUploadedFiles.length - readableCount;

    if (totalEl)    totalEl.textContent    = allUploadedFiles.length;
    if (countAllEl) countAllEl.textContent = allUploadedFiles.length;
    if (readableEl) readableEl.textContent = readableCount;
    if (assetsEl)   assetsEl.textContent   = assetsCount;

    const totalBytes = allUploadedFiles.reduce((acc, f) => acc + (Number(f.sizeBytes) || 0), 0);
    if (storageEl) storageEl.textContent = formatBytes(totalBytes);

    renderFilesGrid();
  } catch (err) {
    const grid = document.getElementById('files-grid-list');
    if (grid) grid.innerHTML = `<div class="empty-msg">Error loading files: ${escHtml(err.message)}</div>`;
  }
}


function renderFilesGrid() {
  const grid = document.getElementById('files-grid-list');
  const searchInput = document.getElementById('file-vault-search');
  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

  if (!grid) return;

  let items = allUploadedFiles;

  if (activeFileFilter !== 'all') {
    items = items.filter(f => getFileCategory(f.originalName || f.publicId, f.resourceType) === activeFileFilter);
  }

  if (query) {
    items = items.filter(f => {
      const name = (f.originalName || f.publicId || '').toLowerCase();
      const ext  = (f.extractedText || '').toLowerCase();
      return name.includes(query) || ext.includes(query);
    });
  }

  if (!items.length) {
    grid.innerHTML = '<div class="empty-msg" style="grid-column: 1 / -1;">No files found matching your filter. Upload one above!</div>';
    return;
  }

  grid.innerHTML = items.map(f => {
    const name = f.originalName || f.publicId || 'Untitled File';
    const ext  = getFileExtension(name);
    const icon = getFileIcon(name, f.resourceType);
    const size = formatBytes(f.sizeBytes || 0);
    const date = f.createdAt ? new Date(f.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
    const snippet = f.extractedText ? f.extractedText.slice(0, 120).trim() : '';

    const usefulBadge = f.textExtracted
      ? `<span class="file-card-badge file-card-badge--useful">AI-Readable</span>`
      : `<span class="file-card-badge file-card-badge--media">Asset</span>`;
    const extBadge = ext ? `<span class="file-card-ext-badge">.${ext.toUpperCase()}</span>` : '';

    return `
      <div class="file-card" id="file-card-${f.id}">
        <div class="file-card-body">
          <div class="file-card-top">
            <div class="file-card-icon-box">${icon}</div>
            <div style="flex:1; min-width:0;">
              <div class="file-card-name" title="${escHtml(name)}">${escHtml(name)}</div>
              <div class="file-card-meta">
                ${extBadge}
                <span>${size}</span>
                <span>•</span>
                <span>${date}</span>
              </div>
              <div class="file-card-badges">${usefulBadge}</div>
            </div>
          </div>
          ${snippet ? `<div class="file-card-preview-snippet">${escHtml(snippet)}…</div>` : ''}
        </div>
        <div class="file-card-actions">
          <button class="file-action-btn file-action-btn--open" data-open-id="${f.id}" title="Open file in browser">
            <span class="file-action-icon"></span><span class="file-action-label">Open</span>
          </button>
          <button class="file-action-btn file-action-btn--download" data-download-id="${f.id}" title="Download file">
            <span class="file-action-icon"></span><span class="file-action-label">Download</span>
          </button>
          <button class="file-action-btn file-action-btn--delete" data-delete-id="${f.id}" title="Delete permanently">
            <span class="file-action-icon"></span><span class="file-action-label">Delete</span>
          </button>
        </div>
      </div>
    `;
  }).join('');

  // Attach Open listeners (Streams file directly with inline disposition so PDFs render natively)
  grid.querySelectorAll('[data-open-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await openStoredFile(btn.dataset.openId, 'view');
    });
  });

  // Attach Download listeners (Streams file directly with attachment disposition)
  grid.querySelectorAll('[data-download-id]').forEach(btn => {
    btn.addEventListener('click', async () => {
      await openStoredFile(btn.dataset.downloadId, 'download');
    });
  });

  // Attach delete listeners
  grid.querySelectorAll('[data-delete-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const file = allUploadedFiles.find(f => f.id === btn.dataset.deleteId);
      if (file) deleteUploadedFile(file.id, file.originalName || 'file');
    });
  });

  // BUGFIX: openFilePreviewModal() existed but nothing ever called it, so
  // clicking a file card's name/icon/snippet did absolutely nothing — the whole
  // preview modal was unreachable dead code. Wire the card body to it.
  grid.querySelectorAll('.file-card-body').forEach(body => {
    body.addEventListener('click', () => {
      const card = body.closest('.file-card');
      if (!card) return;
      const id = card.id.replace(/^file-card-/, '');
      const file = allUploadedFiles.find(f => f.id === id);
      if (file) openFilePreviewModal(file);
    });
  });
}

/**
 * BUGFIX — this is the main reason "files don't open".
 *
 * Open/Download used to inline the module-level `idToken` into the URL. That
 * variable is set once at login and only refreshed by a 50-minute setInterval,
 * which the browser suspends on background/sleeping tabs. Firebase ID tokens
 * expire after 60 minutes, so the very common case — leave the app open, come
 * back later, click Open — produced a brand new tab containing the raw text
 * `{"error":"Invalid or expired token"}`. Unlike every other request, these two
 * paths bypassed apiFetch(), so they never got its 401-refresh-and-retry.
 *
 * Minting a fresh token immediately before navigating removes the whole class of
 * failure. getIdToken() serves the cached token when it is still valid and
 * silently refreshes it when it is not, so this is cheap.
 */
async function freshIdToken() {
  const user = (auth && auth.currentUser) ? auth.currentUser : currentUser;
  if (!user) throw new Error('You are signed out. Please sign in again.');
  const token = await user.getIdToken();
  // Keep the shared variable in sync so other callers benefit too.
  idToken = token;
  return token;
}

/**
 * Opens (mode 'view') or downloads (mode 'download') a stored file through the
 * authenticated proxy route, always with a freshly-minted token.
 */
async function openStoredFile(fileId, mode) {
  if (!fileId) return;
  try {
    const token = await freshIdToken();
    const url = `${API}/api/files/${encodeURIComponent(fileId)}/${mode}?token=${encodeURIComponent(token)}`;

    if (mode === 'download') {
      triggerDownload(url);
    } else {
      const win = window.open(url, '_blank', 'noopener');
      if (!win) alert('Your browser blocked the new tab. Please allow pop-ups for this site.');
    }
  } catch (err) {
    alert(`Could not open the file: ${err.message}`);
  }
}

// ── File Preview Modal ───────────────────────────────────
function openFilePreviewModal(file) {
  activePreviewFile = file;
  const modal = document.getElementById('file-preview-modal');
  const iconEl = document.getElementById('modal-file-icon');
  const nameEl = document.getElementById('modal-file-name');
  const metaEl = document.getElementById('modal-file-meta');
  const statusEl = document.getElementById('modal-extract-status');
  const bodyEl = document.getElementById('modal-preview-body');
  const dlLink = document.getElementById('modal-download-link');
  const openLink = document.getElementById('modal-open-link');

  if (!modal) return;

  const name = file.originalName || file.publicId || 'File Preview';
  const icon = getFileIcon(name, file.resourceType);
  const size = formatBytes(file.sizeBytes || 0);
  const date = file.createdAt ? new Date(file.createdAt).toLocaleString() : '';

  if (iconEl) iconEl.textContent = icon;
  if (nameEl) nameEl.textContent = name;
  if (metaEl) metaEl.textContent = `${file.resourceType || 'file'} · ${size} · Uploaded ${date}`;

  if (statusEl) {
    if (file.textExtracted) {
      statusEl.textContent = `Text content extracted & accessible in Bob's AI memory`;
      statusEl.style.color = 'var(--green)';
    } else {
      statusEl.textContent = `Binary / Media asset`;
      statusEl.style.color = 'var(--text3)';
    }
  }

  // BUGFIX: these used to be `dlLink.href = file.url` with no guard, so a record
  // missing a url produced href="undefined" and a 404. They also pointed at the
  // raw public Cloudinary URL, where `download` is ignored (cross-origin) and the
  // asset has no file extension, so the browser got octet-stream with no
  // filename. They are now <button> elements routed through our authenticated
  // proxy, which sets a proper Content-Type and Content-Disposition.
  if (dlLink) {
    dlLink.onclick = () => openStoredFile(file.id, 'download');
  }
  if (openLink) {
    openLink.onclick = () => openStoredFile(file.id, 'view');
  }

  // Populate preview body
  if (bodyEl) {
    const ext = getFileExtension(name);
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'ico'].includes(ext) || file.resourceType === 'image') {
      // escHtml the URL — it lands inside a quoted attribute.
      bodyEl.innerHTML = file.url
        ? `<img src="${escHtml(file.url)}" alt="${escHtml(name)}" />`
        : `<div style="padding:40px 20px; text-align:center; color:var(--text3);">Image preview unavailable (no stored URL).</div>`;
    } else if (file.extractedText) {
      const shownChars = file.extractedText.length;
      // listFiles() returns only the first slice of long documents, so report the
      // real total rather than implying the snippet is the whole file.
      const totalChars = typeof file.extractedTextLength === 'number' ? file.extractedTextLength : shownChars;
      const note = file.extractedTextTruncated
        ? `Extracted content — showing first ${shownChars.toLocaleString()} of ${totalChars.toLocaleString()} characters`
        : `Extracted Document Content (${totalChars.toLocaleString()} characters)`;
      bodyEl.innerHTML = `
        <div style="margin-bottom:8px; font-size:12px; color:var(--text3);">${escHtml(note)}</div>
        <div class="file-preview-text-block">${escHtml(file.extractedText)}</div>
      `;
    } else {
      const reason = file.extractionError
        ? escHtml(file.extractionError)
        : 'This file type does not support direct text preview. You can open it in a new browser tab or download it directly.';
      bodyEl.innerHTML = `
        <div style="text-align:center; padding: 40px 20px; color:var(--text2);">
          <div style="font-size:48px; margin-bottom:12px;">${icon}</div>
          <div style="font-size:15px; font-weight:600; margin-bottom:6px;">${escHtml(name)}</div>
          <p style="font-size:13px; color:var(--text3); max-width:400px; margin:0 auto 16px;">${reason}</p>
          <button type="button" class="btn-small btn-accent" id="modal-body-open-btn">Open in Browser</button>
        </div>
      `;
      const bodyOpenBtn = document.getElementById('modal-body-open-btn');
      if (bodyOpenBtn) bodyOpenBtn.addEventListener('click', () => openStoredFile(file.id, 'view'));
    }
  }

  modal.classList.remove('hidden');
}

function closeFilePreviewModal() {
  const modal = document.getElementById('file-preview-modal');
  if (modal) modal.classList.add('hidden');
  activePreviewFile = null;
}

const modalCloseBtn = document.getElementById('modal-preview-close');
if (modalCloseBtn) modalCloseBtn.addEventListener('click', closeFilePreviewModal);

const modalBackdrop = document.getElementById('file-preview-backdrop');
if (modalBackdrop) modalBackdrop.addEventListener('click', closeFilePreviewModal);

const modalDeleteBtn = document.getElementById('modal-delete-btn');
if (modalDeleteBtn) {
  modalDeleteBtn.addEventListener('click', () => {
    if (activePreviewFile) {
      deleteUploadedFile(activePreviewFile.id, activePreviewFile.originalName || 'file');
    }
  });
}

// ── Delete File Handler ──────────────────────────────────
async function deleteUploadedFile(fileId, fileName) {
  if (!confirm(`Are you sure you want to delete "${fileName}"?\nThis will remove it from Bob's storage permanently.`)) {
    return;
  }
  try {
    await apiFetch(`/api/files/${fileId}`, { method: 'DELETE' });
    closeFilePreviewModal();
    await loadFiles();
  } catch (err) {
    alert('Failed to delete file: ' + err.message);
  }
}

// ── Search & Filter Tabs Listeners ───────────────────────
const fileVaultSearch = document.getElementById('file-vault-search');
if (fileVaultSearch) {
  fileVaultSearch.addEventListener('input', () => renderFilesGrid());
}

const fileFilterTabs = document.getElementById('file-filter-tabs');
if (fileFilterTabs) {
  fileFilterTabs.querySelectorAll('.file-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      fileFilterTabs.querySelectorAll('.file-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeFileFilter = btn.dataset.filter || 'all';
      renderFilesGrid();
    });
  });
}

const fileVaultRefreshBtn = document.getElementById('file-vault-refresh-btn');
if (fileVaultRefreshBtn) {
  fileVaultRefreshBtn.addEventListener('click', () => loadFiles());
}

// ── Upload Handlers ──────────────────────────────────────
const fileVaultUploadInput = document.getElementById('file-vault-upload-input');
const fileVaultUploadBtn   = document.getElementById('file-vault-upload-btn');
const dropzoneSelectBtn    = document.getElementById('dropzone-select-btn');
const fileDropzone         = document.getElementById('file-dropzone');
const dropzoneProgress     = document.getElementById('dropzone-upload-progress');

if (fileVaultUploadBtn && fileVaultUploadInput) {
  fileVaultUploadBtn.addEventListener('click', () => fileVaultUploadInput.click());
}

if (dropzoneSelectBtn && fileVaultUploadInput) {
  dropzoneSelectBtn.addEventListener('click', () => fileVaultUploadInput.click());
}

async function handleFileUploadProcess(file) {
  if (!file) return;
  if (dropzoneProgress) dropzoneProgress.classList.remove('hidden');

  try {
    const uploaded = await uploadFileRecord(file);
    if (uploaded) {
      await loadFiles();
    }
  } catch (err) {
    alert('Upload error: ' + err.message);
  } finally {
    if (dropzoneProgress) dropzoneProgress.classList.add('hidden');
    if (fileVaultUploadInput) fileVaultUploadInput.value = '';
  }
}

if (fileVaultUploadInput) {
  fileVaultUploadInput.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleFileUploadProcess(file);
  });
}

// Drag and drop on dropzone
if (fileDropzone) {
  fileDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    fileDropzone.classList.add('dragover');
  });

  fileDropzone.addEventListener('dragleave', () => {
    fileDropzone.classList.remove('dragover');
  });

  fileDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    fileDropzone.classList.remove('dragover');
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFileUploadProcess(file);
  });
}

// ═══════════════════════════════════════════════════════
// SIDEBAR TOGGLE & RESPONSIVE MOBILE DRAWER
// ═══════════════════════════════════════════════════════

const sidebar = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');

function closeMobileSidebar() {
  if (sidebar) {
    sidebar.classList.remove('mobile-open');
  }
  if (sidebarOverlay) {
    sidebarOverlay.classList.remove('active');
  }
}
window.closeMobileSidebar = closeMobileSidebar;

function toggleSidebar() {
  if (!sidebar) return;
  if (window.innerWidth <= 768) {
    const isOpen = sidebar.classList.toggle('mobile-open');
    if (sidebarOverlay) sidebarOverlay.classList.toggle('active', isOpen);
  } else {
    sidebar.classList.toggle('collapsed');
  }
}

document.getElementById('sidebar-toggle')?.addEventListener('click', toggleSidebar);

if (sidebarOverlay) {
  sidebarOverlay.addEventListener('click', closeMobileSidebar);
}

// ── Workspace Mobile Segmented Tabs (<= 1024px) ─────────
function setWorkspaceTab(viewName, tabName) {
  const viewEl = document.getElementById(`view-${viewName}`);
  if (!viewEl) return;
  const ws = viewEl.querySelector('.hack-workspace');
  if (ws) ws.dataset.activeTab = tabName;
  const tabBtns = viewEl.querySelectorAll('.ws-mobile-tabs .ws-tab-btn');
  tabBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tabName));
}

document.querySelectorAll('#hack-mobile-tabs .ws-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => setWorkspaceTab('hackathons', btn.dataset.tab));
});

document.querySelectorAll('#stalk-mobile-tabs .ws-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => setWorkspaceTab('stalking', btn.dataset.tab));
});

// ── Workspace Left-Panel Toggles (☰ next to workspace title) ──────────────
document.getElementById('hack-panel-toggle')?.addEventListener('click', () => {
  document.querySelector('#view-hackathons .hack-workspace')?.classList.toggle('list-collapsed');
});
document.getElementById('stalk-panel-toggle')?.addEventListener('click', () => {
  document.querySelector('#view-stalking .hack-workspace')?.classList.toggle('list-collapsed');
});

// ═══════════════════════════════════════════════════════
// HQ DASHBOARD
// ═══════════════════════════════════════════════════════

function fmtDate(ms) { return ms ? new Date(ms).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; }

const HQ_ICON_MAP = {
  'yt-automate': 'YT',
  'reel-web': 'REL',
  'cookies-b64': 'CKY',
  keys: 'KEY',
  hackathons: 'HCK',
  stalking: 'RAD',
  routines: 'RTN',
  memory: 'MEM',
  files: 'FIL',
  live: 'LVE',
};

const HQ_VARIANT_MAP = {
  'yt-automate': 'white',
  'reel-web': 'cobalt',
  'cookies-b64': 'amber',
  keys: 'amber',
  hackathons: 'white',
  stalking: 'cobalt',
  routines: 'violet',
  memory: 'emerald',
  files: 'slate',
  live: 'rose',
};

function hqCard(o) {
  const glyph = (o.icon && String(o.icon).trim()) || HQ_ICON_MAP[o.id] || 'MOD';
  const variant = o.variant || HQ_VARIANT_MAP[o.id] || 'cobalt';
  const items = (o.items || []).map(i => `
    <div class="hq-item"><span class="status-dot ${i.dot || 'grey'}"></span><div class="hq-item-text"><span class="hq-item-title">${escHtml(i.text)}</span><span class="hq-item-sub">${escHtml(i.sub || '')}</span></div></div>
  `).join('');
  return `
    <button type="button" class="card hq-card hq-box-${variant} ${o.color ? 'card-' + o.color : ''}" data-open="${escHtml(o.id)}">
      <div class="card-top">
        <div class="card-icon card-glyph">${escHtml(glyph)}</div>
        <span class="card-badge">${escHtml(o.badge || 'MODULE')}</span>
      </div>
      <div class="card-title">${escHtml(o.title)}</div>
      <div class="card-meta">${escHtml(o.meta || '')}</div>
      ${items ? `<div class="card-items">${items}</div>` : ''}
      <div class="hq-card-action-bar">
        <span>${escHtml(o.action || 'Open Module')}</span>
        <span class="hq-card-arrow">-></span>
      </div>
    </button>
  `;
} 

async function loadHQSummary() {
  const grid = document.getElementById('hq-grid');
  const titleEl = document.querySelector('#view-hq .view-title');
  const subEl = document.querySelector('#view-hq .view-sub');
  syncHqSwitchUI();

  // ── Automate HQ: YouTube Automation, Reels & Cookies Manager ──
  if (currentHqSection === 'automate') {
    if (titleEl) titleEl.textContent = 'Automate HQ';
    if (subEl) subEl.textContent = 'YouTube Automation, Reel Knowledge Web & Cookies Manager.';

    let ytClips = {};
    let reelWeb = {};
    try {
      const hqUrl = rwNeedsHqRefresh ? '/api/hq/summary?fresh=true' : '/api/hq/summary';
      rwNeedsHqRefresh = false;
      const data = await apiFetch(hqUrl);
      ytClips = data?.cards?.ytClips || {};
      reelWeb = data?.cards?.reelWeb || {};
    } catch {}

    const schedInfo = (ytClips.publishMode || 'scheduled') === 'scheduled'
      ? `Night 02:00 AM IST · ${ytClips.scheduleStartHourIst ?? 9}:00 +${ytClips.scheduleGapHours ?? 2}h`
      : 'Immediate upload';
    const ytMeta = `${ytClips.youtubeConnected ? `Connected: ${ytClips.channelTitle || 'YouTube'}` : 'Channel Not Connected'} · ${ytClips.totalViews || 0} views · ${ytClips.scheduledCount || 0} scheduled · ${schedInfo}`;
    const reelWebMeta = `${reelWeb.nodesCount || 0} nodes · ${reelWeb.reelsCount || 0} reels · ${reelWeb.edgesCount || 0} links`;

    const automateCards = [
      hqCard({
        id: 'yt-automate',
        icon: '',
        title: 'YouTube Automate Studio',
        color: ytClips.youtubeConnected ? ((ytClips.running || 0) > 0 ? 'amber' : 'green') : 'amber',
        badge: ytClips.youtubeConnected ? 'Connected' : 'Not Configured',
        meta: ytMeta,
        items: (ytClips.items || []).slice(0, 3).map(c => ({
          text: c.title,
          sub: `${c.niche || 'general'} · ${c.scheduleSlotLabel || c.status}${c.views ? ` · ${c.views} views` : ''}`,
          dot: ['done', 'uploaded', 'rendered'].includes(c.status) ? 'green' : (['running', 'queued', 'rendering'].includes(c.status) ? 'amber' : 'grey')
        })).concat(ytClips.items?.length ? [] : [
          { text: 'Overnight 02:00 AM IST 4K Split-Screen Render', sub: 'Vision facecam + Hinglish karaoke + loudnorm audio', dot: 'green' },
          { text: 'Staggered Publishing (09:00 AM +2h IST)', sub: 'Auto-scheduled Shorts + public response niche audit', dot: 'green' }
        ]),
        action: 'Open Studio Dashboard'
      }),
      hqCard({
        id: 'reel-web',
        icon: '',
        title: 'Reel Knowledge Web',
        color: (reelWeb.processingCount || 0) > 0 ? 'amber' : 'green',
        badge: 'Obsidian Map',
        meta: reelWebMeta,
        items: (reelWeb.topNodes || []).slice(0, 3).map(n => ({
          text: n.label,
          sub: `${n.domain || 'tools'} · ${n.reelCount || 1} reel(s)`,
          dot: 'green'
        })).concat(reelWeb.topNodes?.length ? [] : [
          { text: 'Audio STT + Frame Vision OCR', sub: 'Reads slides, code, repos & voice', dot: 'green' },
          { text: 'Zero Retained Media', sub: 'Deletes video/audio after mapping', dot: 'green' }
        ]),
        action: 'Open Mind Map'
      }),
      hqCard({
        id: 'cookies-b64',
        icon: '',
        title: 'YT Cookies → Base64',
        color: 'amber',
        badge: 'YT_COOKIES_B64',
        meta: 'cookies.txt → Base64 · 1-click copy for GitHub Secrets',
        items: [
          { text: 'Drop Netscape cookies.txt', sub: 'Instant UTF-8 Base64 encoding', dot: 'green' },
          { text: 'Copy & Resume Studio', sub: 'Refresh weekly when cookies expire', dot: 'amber' }
        ],
        action: 'Open Cookies Converter'
      }),
    ];

    grid.innerHTML = `<div class="hq-grid-inner">${automateCards.join('')}</div>`;
    grid.querySelectorAll('[data-open]').forEach(card => {
      card.addEventListener('click', () => openHqCard(card.dataset.open));
    });
    return;
  }

  if (titleEl) titleEl.textContent = 'Bob HQ';
  if (subEl) subEl.textContent = 'Interconnected headquarters: saare modules ek nazar me, har ek ka apna alag mind.';

  grid.innerHTML = '<div class="empty-msg">Loading HQ…</div>';
  try {
    const data = await apiFetch('/api/hq/summary');
    renderHQ(data);
  } catch (err) {
    grid.innerHTML = `<div class="empty-msg">Error: ${escHtml(err.message)}</div>`;
  }
}

function renderHQ(data) {
  const c = data.cards || {};
  const grid = document.getElementById('hq-grid');
  const hacks = c.hackathons || {};
  const stalks = c.stalking || {};
  const routs = c.routines || {};
  const facts = c.facts || [];
  const files = c.files || [];
  const months = c.months || [];

  const disc = c.discovery || {};
  const nextScanText = disc.nextRunAt ? (disc.nextRunAt > Date.now() ? `in ${Math.ceil((disc.nextRunAt - Date.now()) / (3600000 * 24))}d` : 'ready') : '4-day cycle';
  const discMeta = disc.enabled === false ? 'auto-scan: paused' : `auto-scan: ${nextScanText} · 4-day cycle`;

  const cards = [
    hqCard({ id: 'keys', icon: '', title: 'Keys Limit', color: 'amber', badge: 'OpenRouter', meta: 'key health · auto-refresh', items: [], action: 'Open Keys Management' }),
    hqCard({ id: 'hackathons', icon: '', title: 'Hackathons', color: (hacks.active || 0) > 0 ? 'green' : 'amber', badge: `${hacks.count || 0}`, meta: `active ${hacks.active || 0} · tracking ${hacks.tracking || 0} · ${hacks.participating || 0}`, items: (hacks.items || []).slice(0, 3).map(h => ({ text: h.title, sub: `${h.status} · ${fmtDate(h.endDate)}`, dot: h.statusColor })), action: 'Open Hackathon Workspace' }),
    hqCard({ id: 'stalking', icon: '', title: 'Developer Radar', color: (stalks.researching || 0) > 0 ? 'amber' : 'green', badge: `${stalks.count || 0}`, meta: `ready ${stalks.ready || 0} · researching ${stalks.researching || 0}`, items: (stalks.items || []).slice(0, 3).map(s => ({ text: s.name, sub: s.status, dot: s.status === 'ready' ? 'green' : (s.status === 'researching' ? 'amber' : 'grey') })), action: 'Open Developer Radar' }),
    hqCard({ id: 'routines', icon: '', title: 'Routines', color: (routs.dueSoon || 0) > 0 ? 'green' : 'amber', badge: `${routs.active || 0} active`, meta: `total ${routs.count || 0} · due soon ${routs.dueSoon || 0}`, items: (routs.items || []).slice(0, 3).map(r => ({ text: r.title, sub: `${r.workspace || ''} · every ${r.intervalHours}h`, dot: r.active ? 'green' : 'grey' })), action: 'Open Routines Engine' }),
    hqCard({ id: 'memory', icon: '', title: 'Memory', color: 'green', badge: `${facts.length} facts`, meta: `months ${months.length}`, items: facts.slice(0, 3).map(f => ({ text: f.text, sub: '', dot: 'green' })), action: 'Open Memory Workspace' }),
    hqCard({ id: 'files', icon: '', title: 'Files', color: 'grey', badge: `${files.length}`, meta: 'uploaded files', items: files.slice(0, 3).map(f => ({ text: f.filename || f.id, sub: '', dot: 'grey' })), action: 'Open Files Workspace' }),
    hqCard({ id: 'live', icon: '', title: 'Hackathon Radar', color: disc.enabled === false ? 'amber' : 'green', badge: `${disc.count || 0} discovered`, meta: discMeta, items: (disc.items || []).map(d => ({ text: d.title, sub: `${d.platform} · ${d.prize || 'open'}`, dot: 'green' })), action: 'Open Hackathon Radar' }),
  ];

  grid.innerHTML = `<div class="hq-grid-inner">${cards.join('')}</div>`;

  grid.querySelectorAll('[data-open]').forEach(card => {
    card.addEventListener('click', () => openHqCard(card.dataset.open));
  });
}

function openHqCard(id) {
  if (id === 'keys') {
    showView('keys');
    loadKeys();
    if (keysRefreshTimer) clearInterval(keysRefreshTimer);
    keysRefreshTimer = setInterval(() => {
      const view = document.getElementById('view-keys');
      if (document.visibilityState === 'hidden' || !view?.classList.contains('active')) return;
      loadKeys();
    }, 60000);
    return;
  }
  if (id === 'memory') { showView('memory'); showMemorySubview('dashboard'); loadFacts(); loadMonthlyFiles(); return; }
  if (id === 'files') { showView('files'); loadFiles(); return; }
  if (id === 'hackathons') { showView('hackathons'); return loadHackathons(); }
  if (id === 'stalking') { showView('stalking'); return loadStalking(); }
  if (id === 'reel-web') { showView('reel-web'); initReelWebWorkspace(); return; }
  if (id === 'yt-automate') { showView('yt-automate'); initYtAutomateWorkspace(); return; }
  if (id === 'cookies-b64') { showView('cookies-b64'); initCookiesB64Workspace(); return; }
  if (id === 'routines') { showView('routines'); loadRoutines(); return; }
  if (id === 'live') { showView('live'); loadLive(); return; }
  if (id === 'hq' || id === 'resume' || id === 'website-tester' || id === 'brag-video' || id === 'seo') { showView('hq', { force: true }); loadHQSummary(); return; }
}

// ═══════════════════════════════════════════════════════
// HACKATHON WORKSPACE (3-col)
// ═══════════════════════════════════════════════════════

let hackathonsCache = [];
let currentHack = null;

async function loadHackathons() {
  try {
    const { hackathons } = await apiFetch('/api/hackathons');
    hackathonsCache = hackathons || [];
    renderHackList();
    if (hackathonsCache.length) {
      if (!currentHack) {
        selectHack(hackathonsCache[0].id);
      } else {
        const fresh = hackathonsCache.find(h => String(h.id) === String(currentHack.id));
        if (fresh) {
          selectHack(fresh.id);
        } else {
          selectHack(hackathonsCache[0].id);
        }
      }
    }
  } catch (err) {
    console.error('loadHackathons error:', err);
  }
}

function getCountdownBadge(h) {
  const now = Date.now();
  if (h.status === 'ended' || (h.endDate && h.endDate < now)) {
    if (!h.endDate) return `<span class="hack-countdown ended">Ended</span>`;
    const daysAgo = Math.floor((now - h.endDate) / (1000 * 60 * 60 * 24));
    return `<span class="hack-countdown ended">Ended ${daysAgo > 0 ? daysAgo + 'd ago' : 'today'}</span>`;
  }

  // Live hackathon
  if (h.status === 'live' || (h.startDate && h.startDate <= now && h.endDate && h.endDate >= now)) {
    const msLeft = h.endDate - now;
    const days = Math.floor(msLeft / (1000 * 60 * 60 * 24));
    const hrs = Math.floor((msLeft % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    return `<span class="hack-countdown live">Live! Ends in ${days > 0 ? days + 'd ' : ''}${hrs}h</span>`;
  }

  // Upcoming hackathon
  if (h.startDate && h.startDate > now) {
    const msToStart = h.startDate - now;
    const days = Math.floor(msToStart / (1000 * 60 * 60 * 24));
    const hrs = Math.floor((msToStart % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    return `<span class="hack-countdown upcoming">Starts in ${days > 0 ? days + 'd ' : ''}${hrs}h</span>`;
  }

  if (h.endDate) {
    const msLeft = h.endDate - now;
    const days = Math.floor(msLeft / (1000 * 60 * 60 * 24));
    return `<span class="hack-countdown active">${days}d left</span>`;
  }

  return `<span class="hack-countdown active">Active</span>`;
}

function renderHackList() {
  const tabCountEl = document.getElementById('hack-tab-count');
  if (tabCountEl) tabCountEl.textContent = hackathonsCache.length;
  const list = document.getElementById('hack-list');
  if (!hackathonsCache.length) {
    list.innerHTML = `
      <div class="empty-msg">
        <p>No hackathons yet.</p>
        <p style="font-size:12px; opacity:0.8; margin-top:4px;">Main Bob chat me hackathon details paste karo ya "＋ Add Hackathon" button use karo!</p>
      </div>`;
    return;
  }

  // Smart sort: Live/Active Participating -> Upcoming -> Ended (bottom)
  const sorted = [...hackathonsCache].sort((a, b) => {
    const score = (item) => {
      const isEnded = item.status === 'ended' || (item.endDate && item.endDate < Date.now());
      if (isEnded) return 1000;
      if (item.status === 'live' && item.participating) return 1;
      if (item.participating) return 2;
      if (item.status === 'live') return 3;
      return 10;
    };
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return (a.endDate || 0) - (b.endDate || 0);
  });

  const activeHacks = sorted.filter(h => h.status !== 'ended' && (!h.endDate || h.endDate >= Date.now()));
  const endedHacks = sorted.filter(h => h.status === 'ended' || (h.endDate && h.endDate < Date.now()));

  const renderItem = (h) => {
    const sel = currentHack?.id === h.id ? ' selected' : '';
    const countdown = getCountdownBadge(h);
    const isEnded = h.status === 'ended' || (h.endDate && h.endDate < Date.now());
    return `
      <div class="ws-item${sel}${isEnded ? ' item-ended' : ''}" data-id="${h.id}">
        <div class="ws-item-row">
          <span class="status-dot ${h.statusColor || 'grey'}"></span>
          <span class="ws-item-title">${escHtml(h.title)}</span>
        </div>
        <div class="ws-item-meta-row">
          ${countdown}
          <span class="ws-item-sub">${escHtml(h.source || 'manual')}${h.prize ? ' ·' + escHtml(h.prize) : ''}</span>
        </div>
        <div class="ws-item-actions">
          <label class="ws-toggle" title="Participating → Bob AI Chat Context">
            <input type="checkbox" ${h.participating ? 'checked' : ''} data-act="participating" /> <span>Participate</span>
          </label>
          <label class="ws-toggle" title="Auto-track routine">
            <input type="checkbox" ${h.tracking ? 'checked' : ''} data-act="tracking" /> <span>Track</span>
          </label>
          <button class="ws-del" data-id="${h.id}" title="Delete"></button>
        </div>
      </div>`;
  };

  let html = activeHacks.map(renderItem).join('');

  if (endedHacks.length) {
    html += `
      <div class="ws-section-divider">
        <span>Attempted / Past Hackathons (${endedHacks.length})</span>
      </div>
      ${endedHacks.map(renderItem).join('')}
    `;
  }

  list.innerHTML = html;

  list.querySelectorAll('.ws-item').forEach(el => el.addEventListener('click', (e) => {
    if (e.target.closest('button') || e.target.closest('input')) return;
    selectHack(el.dataset.id);
  }));

  list.querySelectorAll('.ws-toggle input').forEach(inp => inp.addEventListener('change', async () => {
    const item = inp.closest('.ws-item');
    const body = {}; body[inp.dataset.act] = inp.checked;
    try {
      await apiFetch(`/api/hackathons/${item.dataset.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await loadHackathons();
    } catch (err) { alert(err.message); await loadHackathons(); }
  }));

  list.querySelectorAll('.ws-del').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm('Delete this hackathon?')) return;
    await apiFetch(`/api/hackathons/${btn.dataset.id}`, { method: 'DELETE' });
    if (currentHack?.id === btn.dataset.id) { currentHack = null; resetHackChat(); }
    await loadHackathons();
  }));
}

async function selectHack(id) {
  currentHack = hackathonsCache.find(h => String(h.id) === String(id)) || null;
  renderHackList();
  if (!currentHack) return;

  // On mobile/tablet screens, auto switch to chat tab if currently on list
  if (window.innerWidth <= 1024) {
    const ws = document.querySelector('#view-hackathons .hack-workspace');
    if (ws && ws.dataset.activeTab === 'list') {
      setWorkspaceTab('hackathons', 'chat');
    }
  }

  document.getElementById('hack-chat-header').innerHTML = `<span>${escHtml(currentHack.title)}</span><span class="ws-chat-header-status ${currentHack.statusColor || 'grey'}">${currentHack.status}</span>`;
  document.getElementById('hack-chat-input').disabled = false;
  document.getElementById('hack-chat-input').placeholder = `${currentHack.title} ke baare me kuch pucho…`;
  document.getElementById('hack-send-btn').disabled = false;
  const hint = document.getElementById('hack-chat-hint');
  if (hint) hint.classList.add('hidden');
  renderHackKnowledge(currentHack);
  await loadHackChat(id);
  document.getElementById('hack-chat-input').focus();
}

function resetHackChat() {
  document.getElementById('hack-chat-header').innerHTML = '<span>Select a hackathon or describe a new one below</span>';
  document.getElementById('hack-chat-messages').innerHTML = '<div class="empty-msg">Koi hackathon describe karo — Bob list me add kar dega. Ya left me se select karo.</div>';
  document.getElementById('hack-chat-input').disabled = false;
  document.getElementById('hack-chat-input').placeholder = 'Hackathon describe karo ya left me se select karo…';
  document.getElementById('hack-send-btn').disabled = false;
  const hint = document.getElementById('hack-chat-hint');
  if (hint) hint.classList.remove('hidden');
  document.getElementById('hack-knowledge').innerHTML = '<div class="empty-msg">Right side me hackathon ka knowledge panel khulega.</div>';
}

// Paste complete hackathon info / announcement button handler
document.getElementById('paste-hack-btn')?.addEventListener('click', () => {
  openModal('Paste Hackathon Announcement / Info', `
    <div class="modal-form">
      <p style="font-size:12px; color:var(--text2); margin:0;">WhatsApp, LinkedIn ya website se poora hackathon text paste karo — Bob khud dates, prizes, rules parse kar lega!</p>
      <textarea id="paste-hack-text" rows="8" placeholder="Example:\n ViCodathon 2026 – India's AI-First Vibe Coding Hackathon\n Prize Pool up to ₹20,000\n Deadline: 6 August 2026\n Register Now: https://www.abtalks.in/..."></textarea>
      <button id="paste-hack-submit" class="btn-primary" style="width:100%;">Auto-Parse & Add Hackathon</button>
    </div>
  `);

  document.getElementById('paste-hack-submit').addEventListener('click', async () => {
    const rawText = document.getElementById('paste-hack-text').value.trim();
    if (!rawText) { alert('Please paste hackathon details text first.'); return; }
    const submitBtn = document.getElementById('paste-hack-submit');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Parsing with AI…';
    try {
      const { parsed } = await apiFetch('/api/hackathons/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText })
      });
      await apiFetch('/api/hackathons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...parsed,
          participating: true,
          tracking: true
        })
      });
      closeModal();
      await loadHackathons();
    } catch (err) {
      alert('Parse failed: ' + err.message);
      submitBtn.disabled = false;
      submitBtn.textContent = 'Auto-Parse & Add Hackathon';
    }
  });
});

function renderHackKnowledge(h) {
  const el = document.getElementById('hack-knowledge');
  const k = h.knowledge || {};
  el.innerHTML = `
    <div class="ws-kb-block"><div class="ws-kb-label">Problem Statement</div><div>${escHtml(k.summary || h.description || '—')}</div></div>
    <div class="ws-kb-block"><div class="ws-kb-label">Dates</div><div>${escHtml((k.dates || []).join(' · ') || (fmtDate(h.startDate) + ' → ' + fmtDate(h.endDate)))}</div></div>
    <div class="ws-kb-block"><div class="ws-kb-label">Prize</div><div>${escHtml((k.prizes || []).join(' · ') || h.prize || '—')}</div></div>
    <div class="ws-kb-block"><div class="ws-kb-label">Mode</div><div>${escHtml(k.mode || h.mode || 'unknown')}</div></div>
    ${(k.rules || []).length ? `<div class="ws-kb-block"><div class="ws-kb-label">Rules</div><div>${k.rules.map(r => escHtml(r)).join('<br/>')}</div></div>` : ''}
    ${k.eligibility && String(k.eligibility).trim() ? `<div class="ws-kb-block"><div class="ws-kb-label">Eligibility</div><div>${escHtml(Array.isArray(k.eligibility) ? k.eligibility.join(', ') : k.eligibility)}</div></div>` : ''}
    ${k.teamSize ? `<div class="ws-kb-block"><div class="ws-kb-label">Team Size</div><div>${escHtml(k.teamSize)}</div></div>` : ''}
    ${k.winners && String(k.winners).trim() ? `<div class="ws-kb-block"><div class="ws-kb-label">Past Winners</div><div>${escHtml(Array.isArray(k.winners) ? k.winners.join(', ') : k.winners)}</div></div>` : ''}
    ${(k.links || []).length ? `<div class="ws-kb-block"><div class="ws-kb-label">Sources</div><div>${k.links.map(l => `<a href="${escHtml(sanitizeHref(l))}" target="_blank" rel="noopener noreferrer">${escHtml(l)}</a>`).join('<br/>')}</div></div>` : ''}
    ${k.fromText ? `<div style="font-size:11px;color:var(--text3);margin-top:4px;">Updated from pasted text</div>` : ''}
    ${k.scrapedAt ? `<div style="font-size:11px;color:var(--text3);">Last updated: ${new Date(k.scrapedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}</div>` : ''}
    <button class="btn-small" id="re-scrape-hack" style="width:100%;margin-top:8px;">Re-scrape Knowledge</button>
    <button class="btn-small" id="paste-knowledge-btn" style="width:100%;margin-top:4px;opacity:0.85;">Paste Announcement → Update</button>
  `;

  // ── Re-scrape button ──────────────────────────────────────────
  const rs = document.getElementById('re-scrape-hack');
  if (rs) rs.addEventListener('click', async () => {
    const hackId = h.id;
    rs.disabled = true; rs.textContent = 'Scraping…';
    const safetyTimer = setTimeout(() => {
      const btn = document.getElementById('re-scrape-hack');
      if (btn) { btn.disabled = false; btn.textContent = 'Re-scrape Knowledge'; }
    }, 30000);
    try {
      // Use the response directly — no need to reload everything
      const { hackathon: updated } = await apiFetch(`/api/hackathons/${hackId}/scrape`, { method: 'POST' });
      clearTimeout(safetyTimer);
      // Update cache + currentHack + re-render panel in-place
      const idx = hackathonsCache.findIndex(x => String(x.id) === String(hackId));
      if (idx !== -1) hackathonsCache[idx] = updated;
      if (currentHack && String(currentHack.id) === String(hackId)) currentHack = updated;
      renderHackKnowledge(updated); // ← re-render panel immediately with fresh data
    } catch (err) {
      clearTimeout(safetyTimer);
      alert('Scrape failed: ' + err.message);
      const btn = document.getElementById('re-scrape-hack');
      if (btn) { btn.disabled = false; btn.textContent = 'Re-scrape Knowledge'; }
    }
  });

  // ── Paste-text → knowledge button ────────────────────────────
  const pb = document.getElementById('paste-knowledge-btn');
  if (pb) pb.addEventListener('click', () => {
    const hackId = h.id;
    openModal('Paste Announcement → Update Knowledge', `
      <div class="modal-form">
        <p style="font-size:12px;color:var(--text2);margin:0 0 8px;">WhatsApp / LinkedIn / website se hackathon announcement paste karo — Bob knowledge panel update kar dega bina scraping ke!</p>
        <textarea id="paste-kb-text" rows="8" placeholder="ViCodathon 2026...&#10;Prize ₹20,000&#10;Aug 7-9 2026..."></textarea>
        <button id="paste-kb-submit" class="btn-primary" style="width:100%;">Update Knowledge</button>
      </div>
    `);
    document.getElementById('paste-kb-submit').addEventListener('click', async () => {
      const rawText = document.getElementById('paste-kb-text').value.trim();
      if (!rawText) { alert('Kuch paste karo pehle!'); return; }
      const btn = document.getElementById('paste-kb-submit');
      btn.disabled = true; btn.textContent = 'Parsing…';
      try {
        const { hackathon: updated } = await apiFetch(`/api/hackathons/${hackId}/knowledge-from-text`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: rawText })
        });
        closeModal();
        const idx = hackathonsCache.findIndex(x => String(x.id) === String(hackId));
        if (idx !== -1) hackathonsCache[idx] = updated;
        if (currentHack && String(currentHack.id) === String(hackId)) currentHack = updated;
        renderHackKnowledge(updated);
      } catch (err) {
        alert('Failed: ' + err.message);
        btn.disabled = false; btn.textContent = 'Update Knowledge';
      }
    });
  });
}

async function loadHackChat(id) {
  const el = document.getElementById('hack-chat-messages');
  try {
    const { messages } = await apiFetch(`/api/hackathons/${id}/chat`);
    renderWsChat(el, messages, 'hack');
  } catch (err) { el.innerHTML = `<div class="empty-msg">${escHtml(err.message)}</div>`; }
}

document.getElementById('hack-send-btn').addEventListener('click', sendHackMessage);
attachAutoResizeTextarea('hack-chat-input', sendHackMessage);

async function sendHackMessage() {
  const input = document.getElementById('hack-chat-input');
  let text = input.value.trim();
  const fileToUpload = pendingHackFile || pendingHackPasteImage;
  if (!text && !fileToUpload) return;

  if (fileToUpload) {
    const uploadedRecord = await uploadFileRecord(fileToUpload);
    if (uploadedRecord) {
      const fileName = uploadedRecord.originalName || fileToUpload.name || 'file';
      const fileUrl = uploadedRecord.url || '';
      const extracted = uploadedRecord.extractedText ? `\n\n[File Content: ${uploadedRecord.extractedText.slice(0, 3000)}]` : '';
      text = text ? `Attached File: ${fileName} (${fileUrl})\n${text}${extracted}` : `Attached File: ${fileName} (${fileUrl})${extracted}`;
    }
    clearPendingHackFile();
    clearPastedHackImage();
  }

  input.value = ''; input.style.height = 'auto'; input.disabled = true;
  const el = document.getElementById('hack-chat-messages');
  appendWsMsg(el, 'user', 'Nikhil', text);

  if (!currentHack) {
    // No hackathon selected → parse text with AI, then create in DB, then select
    const loadingMsg = document.createElement('div');
    loadingMsg.className = 'ws-msg assistant';
    loadingMsg.innerHTML = '<div class="ws-msg-role">Bob</div><div class="ws-msg-text">Hackathon details parse kar raha hu…</div>';
    el.appendChild(loadingMsg); el.scrollTop = el.scrollHeight;
    try {
      // Step 1: AI extracts structured fields from raw text
      const { parsed } = await apiFetch('/api/hackathons/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rawText: text }) });

      // Step 2: Save to DB (parse only extracts, doesn't save)
      const { hackathon } = await apiFetch('/api/hackathons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: parsed.title || 'Untitled Hackathon',
          link: parsed.link || '',
          startDate: parsed.startDate || null,
          endDate: parsed.endDate || null,
          prize: parsed.prize || '',
          mode: parsed.mode || 'online',
          description: parsed.description || text.slice(0, 300),
          rules: parsed.rules || [],
          tracking: true
        })
      });

      el.removeChild(loadingMsg);
      await loadHackathons();
      await selectHack(String(hackathon.id));
      appendWsMsg(el, 'assistant', 'Bob', `"${hackathon.title}" list me add ho gaya! Ab tum directly iske baare me chat kar sakte ho. Left me dikhe ga.\n\n Dates: ${hackathon.startDate ? new Date(hackathon.startDate).toLocaleDateString() : '?'} → ${hackathon.endDate ? new Date(hackathon.endDate).toLocaleDateString() : '?'}\n Prize: ${hackathon.prize || '—'}`);
    } catch (err) {
      try { el.removeChild(loadingMsg); } catch(_) {}
      appendWsMsg(el, 'assistant', 'Bob', '' + err.message);
    }
    input.disabled = false; input.focus();
    return;
  }

  // Hackathon selected → normal workspace chat
  const loadingMsg = document.createElement('div');
  loadingMsg.className = 'ws-msg assistant';
  loadingMsg.innerHTML = '<div class="ws-msg-role">Bob</div><div class="ws-msg-text">Thinking…</div>';
  el.appendChild(loadingMsg); el.scrollTop = el.scrollHeight;

  try {
    const data = await apiFetch(`/api/hackathons/${currentHack.id}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
    try { el.removeChild(loadingMsg); } catch(_) {}
    appendWsMsg(el, 'assistant', 'Bob', data.reply);

    // ── Knowledge auto-updated from pasted announcement ──────────────
    if (data.knowledgeUpdated) {
      const lastMsg = el.querySelector('.ws-msg.assistant:last-child .ws-msg-text');
      if (lastMsg) {
        const badge = document.createElement('div');
        badge.style.cssText = 'margin-top:8px;padding:4px 10px;background:rgba(74,222,128,0.15);border:1px solid rgba(74,222,128,0.4);border-radius:6px;font-size:11px;color:#4ade80;display:inline-block;';
        badge.textContent = 'Knowledge panel updated from your paste!';
        lastMsg.appendChild(badge);
      }
      try {
        const { hackathon } = await apiFetch(`/api/hackathons/${currentHack.id}`);
        const idx = hackathonsCache.findIndex(h => String(h.id) === String(currentHack.id));
        if (idx !== -1) hackathonsCache[idx] = hackathon;
        currentHack = hackathon;
        renderHackKnowledge(hackathon);
      } catch(_) {}
    }
  } catch (err) {
    try { el.removeChild(loadingMsg); } catch(_) {}
    appendWsMsg(el, 'assistant', 'Bob', '' + err.message);
  }
  input.disabled = false; input.focus();
}

function openAddHackathonModal() {
  openModal('Add Hackathon', `
    <div class="modal-form">
      <label>Title *<input id="mk-title" type="text" placeholder="Smart India Hackathon 2026" /></label>
      <label>Link<input id="mk-link" type="url" placeholder="https://unstop.com/..." /></label>
      <div class="modal-row">
        <label>Start Date<input id="mk-start" type="date" /></label>
        <label>End Date<input id="mk-end" type="date" /></label>
      </div>
      <div class="modal-row">
        <label class="modal-check"><input id="mk-participating" type="checkbox" />Participating</label>
        <label class="modal-check"><input id="mk-tracking" type="checkbox" checked />Auto-track (3-day routine)</label>
      </div>
      <button id="mk-save" class="btn-primary" style="width:100%;">Save Hackathon</button>
    </div>`);
  document.getElementById('mk-save').addEventListener('click', async () => {
    const title = document.getElementById('mk-title').value.trim();
    if (!title) { alert('Title required'); return; }
    const body = {
      title,
      link: document.getElementById('mk-link').value.trim(),
      startDate: document.getElementById('mk-start').value ? new Date(document.getElementById('mk-start').value).getTime() : null,
      endDate: document.getElementById('mk-end').value ? new Date(document.getElementById('mk-end').value).getTime() : null,
      participating: document.getElementById('mk-participating').checked,
      tracking: document.getElementById('mk-tracking').checked,
    };
    try {
      await apiFetch('/api/hackathons', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      closeModal();
      await loadHackathons();
    } catch (err) { alert(err.message); }
  });
}

document.getElementById('add-hack-btn')?.addEventListener('click', openAddHackathonModal);
document.getElementById('add-hack-btn-sidebar')?.addEventListener('click', openAddHackathonModal);

// ═══════════════════════════════════════════════════════
// SEO WORKSPACE (3-col)
// ═══════════════════════════════════════════════════════

let seoSitesCache = [];
let currentSeoSite = null;

function seoScoreColor(score) {
  if (typeof score !== 'number') return '#888';
  if (score >= 70) return '#4ade80';
  if (score >= 50) return '#fbbf24';
  return '#f87171';
}

function seoScoreClass(score) {
  if (typeof score !== 'number') return 'grey';
  if (score >= 70) return 'green';
  if (score >= 50) return 'amber';
  return 'grey';
}

async function loadSeoSites() {
  try {
    const { sites } = await apiFetch('/api/seo');
    seoSitesCache = sites || [];
  } catch (err) {
    console.error('loadSeoSites error:', err);
    seoSitesCache = [];
  }
  renderSeoList();
  if (seoSitesCache.length) {
    if (!currentSeoSite || !seoSitesCache.some(s => String(s.id) === String(currentSeoSite.id))) {
      await selectSeo(seoSitesCache[0].id);
    } else {
      await selectSeo(currentSeoSite.id);
    }
  } else {
    resetSeoChat();
  }
}

function renderSeoList() {
  const tabCountEl = document.getElementById('seo-tab-count');
  if (tabCountEl) tabCountEl.textContent = seoSitesCache.length;
  const list = document.getElementById('seo-list');
  if (!seoSitesCache.length) {
    list.innerHTML = `<div class="empty-msg">Abhi koi website add nahi hui. Upar URL daal kar basic SEO audit chalao.</div>`;
    return;
  }
  list.innerHTML = seoSitesCache.map(s => {
    const score = s.lastScore;
    const sel = currentSeoSite && String(currentSeoSite.id) === String(s.id) ? ' selected' : '';
    const dot = typeof score !== 'number' ? 'grey' : score >= 70 ? 'green' : score >= 50 ? 'amber' : 'red';
    return `
      <div class="ws-item${sel}" data-id="${s.id}">
        <div class="ws-item-row">
          <span class="status-dot ${dot}"></span>
          <span class="ws-item-title">${escHtml(s.domain || s.url)}</span>
        </div>
        <div class="ws-item-meta-row">
          <span class="ws-item-sub">${escHtml(s.url)}</span>
        </div>
        <div class="ws-item-actions">
          <span style="font-size:11px;color:var(--text2);font-weight:600;">${typeof score === 'number' ? '' + score + '/100' : '— not audited'}</span>
          <button class="ws-del" data-id="${s.id}" title="Delete website"></button>
        </div>
      </div>`;
  }).join('');

  list.querySelectorAll('.ws-item[data-id]').forEach(item => {
    item.addEventListener('click', (e) => {
      if (e.target.closest('.ws-del')) return;
      selectSeo(item.dataset.id);
    });
  });
  list.querySelectorAll('.ws-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this website audit?')) return;
      try {
        await apiFetch('/api/seo/' + btn.dataset.id, { method: 'DELETE' });
        if (currentSeoSite && String(currentSeoSite.id) === String(btn.dataset.id)) resetSeoChat();
        await loadSeoSites();
      } catch (err) { alert('Delete failed: ' + err.message); }
    });
  });
}

function resetSeoChat() {
  currentSeoSite = null;
  const header = document.getElementById('seo-chat-header');
  if (header) header.innerHTML = `<span>Select a site to open its SEO chat</span>`;
  const msgs = document.getElementById('seo-chat-messages');
  if (msgs) msgs.innerHTML = `<div class="empty-msg">Koi website chuno — uski SEO audit discuss karo.</div>`;
  const input = document.getElementById('seo-chat-input');
  if (input) { input.disabled = true; input.placeholder = 'Pehle koi website select karo…'; }
  const sendBtn = document.getElementById('seo-send-btn');
  if (sendBtn) sendBtn.disabled = true;
  const audit = document.getElementById('seo-audit');
  if (audit) audit.innerHTML = `<div class="empty-msg">Right side me website ka SEO score + issues + recommendations khulega.</div>`;
}

async function selectSeo(id) {
  const cached = seoSitesCache.find(s => String(s.id) === String(id));
  if (!cached) return;
  let site = cached;
  currentSeoSite = site;
  renderSeoList();
  try {
    const { site: full } = await apiFetch('/api/seo/' + id);
    if (full) {
      site = full;
      currentSeoSite = full;
      const idx = seoSitesCache.findIndex(s => String(s.id) === String(id));
      if (idx >= 0) seoSitesCache[idx] = full;
    }
  } catch (err) {
    console.error('SEO full site load failed:', err);
  }

  if (window.innerWidth <= 1024) {
    const ws = document.querySelector('#view-seo .hack-workspace');
    if (ws && ws.dataset.activeTab === 'list') setWorkspaceTab('seo', 'chat');
  }

  const score = site.lastScore;
  const header = document.getElementById('seo-chat-header');
  if (header) header.innerHTML = `<span>${escHtml(site.domain || site.url)}</span>${typeof score === 'number' ? `<span class="ws-chat-header-status ${seoScoreClass(score)}">${score}/100</span>` : ''}`;

  const input = document.getElementById('seo-chat-input');
  if (input) { input.disabled = false; input.placeholder = 'Website ke SEO issues aur problems ke baare me poochho…'; }
  const sendBtn = document.getElementById('seo-send-btn');
  if (sendBtn) sendBtn.disabled = false;

  renderSeoAudit(site);
  await loadSeoChat(id);
  if (input) input.focus();
}

function seoSparkline(history) {
  const pts = (Array.isArray(history) ? history : []).map(h => h.score).filter(n => typeof n === 'number');
  if (pts.length < 2) return '';
  const min = Math.min(...pts), max = Math.max(...pts);
  const range = (max - min) || 1;
  const w = 200, h = 32;
  const step = w / (pts.length - 1);
  const coords = pts.map((p, i) => `${(i * step).toFixed(1)},${(h - 4 - ((p - min) / range) * (h - 8)).toFixed(1)}`).join(' ');
  return `<svg width="100%" viewBox="0 0 ${w} ${h}" style="display:block;margin-top:6px;"><polyline points="${coords}" fill="none" stroke="var(--amber)" stroke-width="2"/></svg><div style="font-size:10px;color:var(--text3);text-align:center;margin-top:2px;">${pts.join(' → ')}</div>`;
}

function seoDownloadBlob(name, content, type = 'text/plain') {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 600);
}

async function seoExportSite(site, fmt) {
  // fmt: 'doc' | 'pdf' | 'html' — replaced legacy JSON/CSV exports
  const safeDomain = (site.domain || site.url || 'site').replace(/[^a-zA-Z0-9._-]/g, '_');
  const reportBody = (html) => {
    const tmp = document.createElement('template');
    tmp.innerHTML = html;
    const style = (tmp.content.querySelector('style') || { textContent: '' }).textContent || '';
    const body = (tmp.content.querySelector('body') || tmp.content).innerHTML || html;
    return { style, body };
  };
  try {
    const { html } = await apiFetch('/api/seo/' + site.id + '/report');
    if (fmt === 'html') {
      seoDownloadBlob(`seo-report-${safeDomain}.html`, html, 'text/html');
      return;
    }
    if (fmt === 'pdf') {
      const { style, body } = reportBody(html);
      const f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
      f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>SEO Report: ${escHtml(site.domain || site.url)}</title><style>${style}</style></head><body>${body}</body></html>`;
      document.body.appendChild(f);
      f.addEventListener('load', () => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} }, 80));
      return;
    }
    const { style, body } = reportBody(html);
    const wordHtml = '\ufeff<html xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>SEO Report</title><style>' + style + '</style></head><body>' + body + '</body></html>';
    seoDownloadBlob(`seo-report-${safeDomain}.doc`, wordHtml, 'application/msword');
  } catch (err) {
    alert('Export failed: ' + err.message);
    throw err;
  }
}

function renderSeoAudit(site) {
  const el = document.getElementById('seo-audit');
  const a = site.audit || {};
  const score = a.score;
  const signals = a.signals || {};
  const techNotes = a.techNotes || {};
  const sitemapCount = typeof signals.sitemapUrls === 'number' ? signals.sitemapUrls : techNotes.sitemapUrlCount;
  const sitemapLastmod = typeof signals.sitemapLastmod === 'number' ? signals.sitemapLastmod : techNotes.sitemapLastmod;
  const robotsExists = typeof signals.robotsExists === 'boolean' ? signals.robotsExists : techNotes.robotsExists;

  const bar = (val) => {
    const color = val >= 70 ? 'var(--green)' : val >= 50 ? 'var(--amber)' : 'var(--red)';
    return `<div style="height:6px;background:#00000033;border-radius:4px;margin-top:4px;"><div style="width:${Math.max(0, Math.min(100, val))}%;height:100%;background:${color};border-radius:4px;"></div></div>`;
  };

  const breakdownRows = ['technical', 'onpage', 'content', 'links'].map(k => {
    const val = (a.breakdown && a.breakdown[k]) || 0;
    return `<div style="font-size:12px;margin-top:8px;"><div style="display:flex;justify-content:space-between;color:var(--text2);"><span>${k.charAt(0).toUpperCase() + k.slice(1)}</span><span>${val}/100</span></div>${bar(val)}</div>`;
  }).join('');

  const signalRow = (label, value) =>
    `<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;color:var(--text2);"><span>${label}</span><span style="font-weight:600;color:var(--text1);">${value}</span></div>`;

  const ps = a.pageSpeed || {};
  const psLive = ps.fetched === true || signals.pageSpeedFetched === true;
  const cwvRow = (label, val, good, warn) => {
    if (val == null || val === '') return '';
    const n = parseFloat(String(val));
    const color = !isNaN(n) ? (n <= good ? 'var(--green)' : n <= warn ? 'var(--amber)' : '#f87171') : 'var(--text1)';
    return signalRow(label, '<span style="color:' + color + ';">' + escHtml(String(val)) + '</span>');
  };
  const psPerf = (typeof ps.perfScore === 'number') ? ps.perfScore : (typeof signals.perfScore === 'number') ? signals.perfScore : null;
  const serpUrl = String(a.homeUrl || site.url || '');
  const serpDomain = String(site.domain || serpUrl.replace(/^https?:\/\//, '').split('/')[0] || '');
  let serpPath = '';
  try { serpPath = new URL(serpUrl).pathname.replace(/\/$/, ''); } catch (e) { }
  const serpCrumb = serpDomain + (serpPath ? ' › ' + serpPath.replace(/\//g, ' › ') : '');
  const serpTitle = String(site.title || site.domain || '');
  const serpSnippet = String(signals.metaDescription || a.summary || 'No meta description — Google koi bhi random snippet utha lega.').slice(0, 160);

  const allIssues = compileAllSeoIssues(site);

  const opTab = (id, active, label) =>
    `<button class="seo-op-tab${active ? ' seo-op-tab-on' : ''}" data-seop="${id}" style="padding:6px 12px;border-radius:8px;background:#00000033;color:var(--text2);font-size:11px;font-weight:700;border:1px solid #ffffff18;${active ? 'background:#00000055;color:var(--text1);box-shadow:inset 0 0 0 1px #ffffff33;' : ''}">${label}</button>`;

  el.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
      ${opTab('dash', true, 'Dashboard')}
      ${opTab('issues', false, 'Issues (' + allIssues.length + ')')}
      ${opTab('strengths', false, 'Strengths')}
      ${opTab('topics', false, '16-Topics')}
      ${opTab('pages', false, 'Pages (' + ((a.crawledPages || []).length) + ')')}
      ${opTab('keywords', false, 'Keywords')}
    </div>
    <div class="seo-op-pane" data-seopath="dash">
      <div class="ws-kb-block" style="text-align:center;">
        <div style="font-size:44px;font-weight:800;color:${seoScoreColor(score)};line-height:1.1;">${typeof score === 'number' ? score + '<span style="font-size:16px;">/100</span>' : '—'}</div>
        ${seoSparkline(site.history)}
        <div style="font-size:11px;color:var(--text3);">${typeof a.pagesFound === 'number' ? a.pagesFound + ' pages audited · ' : ''}${a.auditedAt ? new Date(a.auditedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''}</div>
        ${a.crawl && a.crawl.crawled != null ? `<div style="font-size:11px;color:var(--text3);margin-top:2px;">Crawl: ${a.crawl.crawled} page(s) crawled${a.crawl.truncated ? ' · time limit hit' : ' · all discovered pages' }${a.crawl.tookMs ? ' · ' + (a.crawl.tookMs / 1000).toFixed(1) + 's' : ''} | ${a.crawl.seedsFromSitemap || 0} from sitemap · ${a.crawl.seedsFromLinks || 0} from homepage links</div>` : ''}
      </div>
      <!-- Level 4: Token-Optimized AI Action Plan -->
      <div class="ws-kb-block" style="background: linear-gradient(135deg, rgba(var(--accent-rgb),0.1), rgba(0,0,0,0.3)); border: 1px solid rgba(var(--accent-rgb),0.25); border-radius: 8px; padding: 12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-weight:700;font-size:12px;color:var(--text1);">Bob AI Master Plan</span>
          ${(a.aiActionPlan) ? '<span style="font-size:10px;color:var(--green);font-weight:700;padding:2px 6px;border-radius:4px;background:rgba(52,211,153,0.12);">✓ Ready in Chat</span>' : ''}
        </div>
        <div style="font-size:11px;color:var(--text2);margin-zero:6px 0 10px;line-height:1.45;">
          ${(a.aiActionPlan) 
            ? 'Pura roadmap niche preview hai — chat section mein bhi available. Re-generate for fresh plan.' 
            : 'Master Bob website ke saare pages, Core Web Vitals aur vulnerabilities ko analyze karke action plan dega.'}
        </div>
        ${(a.aiActionPlan && a.aiActionPlan.text)
          ? `<div class="md-content" style="max-height:230px;overflow-y:auto;margin-bottom:10px;font-size:11.5px;color:var(--text1);line-height:1.55;background:rgba(0,0,0,0.28);border:1px solid rgba(var(--accent-rgb),0.2);border-radius:6px;padding:10px 12px;">${renderTextContent(a.aiActionPlan.text)}</div>`
          : ''}
        <button class="btn-small btn-primary" id="seo-generate-ai-plan" style="width:100%;font-weight:700;box-shadow: 0 2px 10px rgba(var(--accent-rgb),0.35);">
          ${(a.aiActionPlan) ? 'View / Re-Generate in Chat' : 'Generate AI Action Plan in Chat'}
        </button>
      </div>

      <!-- Level 3: Google SERP emulator + Core Web Vitals -->
      <div class="ws-kb-block"><div class="ws-kb-label">Google Search Preview</div>
        <div style="background:#ffffff;color:#202124;border-radius:6px;padding:10px 12px;margin-top:4px;font-family:'Segoe UI',Arial,sans-serif;">
          <div style="display:flex;gap:6px;align-items:center;font-size:10px;color:#5f6368;"><span></span><span>${escHtml(serpCrumb)}</span></div>
          <div style="font-size:15px;line-height:1.25;color:#1a0dab;margin:2px 0;">${escHtml(serpTitle)}</div>
          <div style="font-size:11px;line-height:1.45;">${escHtml(serpSnippet)}</div>
        </div>
        <div style="font-size:10px;color:var(--text3);margin-top:6px;">Google index par aapka site aise dikhega (title • meta description • URL).</div>
      </div>

      <div class="ws-kb-block"><div class="ws-kb-label">Core Web Vitals ${psLive ? '<span style="font-size:9px;color:var(--green);font-weight:700;padding:2px 6px;border-radius:4px;background:rgba(52,211,153,0.12);">Google PSI • Mobile</span>' : '<span style="font-size:9px;color:var(--amber);font-weight:700;padding:2px 6px;border-radius:4px;background:rgba(251,191,36,0.12);">Estimate</span>'}</div>
        ${psPerf != null ? signalRow('Performance', psPerf + '/100') : ''}
        ${cwvRow('LCP', (ps.lcp != null) ? ps.lcp : signals.lcp, 2.5, 4)}
        ${cwvRow('FCP', (ps.fcp != null) ? ps.fcp : signals.fcp, 1.8, 3)}
        ${cwvRow('CLS', (ps.cls != null) ? ps.cls : signals.cls, 0.1, 0.25)}
        ${cwvRow('TBT', (ps.tbt != null) ? ps.tbt : signals.tbt, 200, 600)}
        ${signalRow('Strategy', (ps.strategy != null) ? escHtml(ps.strategy) : 'mobile')}
      </div>

      <div class="ws-kb-block"><div class="ws-kb-label">Technical Signals</div>
        ${signalRow('TTFB', typeof signals.ttfbMs === 'number' ? signals.ttfbMs + 'ms' : '—')}
        ${signalRow('Page size', typeof signals.htmlBytes === 'number' ? (signals.htmlBytes / 1024).toFixed(0) + ' KB' : '—')}
        ${signalRow('Scripts', typeof signals.scriptSrcCount === 'number' ? signals.scriptSrcCount + ' (' + (signals.blockingScripts ? '' + signals.blockingScripts + ' blocking' : '0 blocking') + ')' : '—')}
        ${signalRow('CSS files', typeof signals.cssLinkCount === 'number' ? signals.cssLinkCount : '—')}
        ${signalRow('Images', typeof signals.imgCount === 'number' ? signals.imgCount + ' (' + (signals.lazyImages || 0) + ' lazy)' : '—')}
        ${signalRow('Semantic tags', typeof signals.semanticCount === 'number' ? signals.semanticCount + '/7' : '—')}
        ${signalRow('Sitemap', typeof sitemapCount === 'number' ? sitemapCount + ' URLs' + (sitemapLastmod ? ' (' + sitemapLastmod + ' lastmod)' : '') : '—')}
        ${signalRow('robots.txt', robotsExists ? 'found' : 'missing')}
        ${typeof signals.hreflangCount === 'number' ? signalRow('hreflang', signals.hreflangCount + (signals.hreflangCount === 1 ? ' lang' : ' langs')) : ''}
        ${Array.isArray(signals.schemaTypes) && signals.schemaTypes.length ? signalRow('Schema', signals.schemaTypes.join(', ')) : ''}
      </div>
      <div class="ws-kb-block"><div class="ws-kb-label">Site Management</div>
        <select id="seo-reaudit-freq" style="width:100%;padding:6px;border-radius:6px;background:#00000033;color:var(--text1);border:1px solid #ffffff22;font-size:12px;">
          <option value="0">Off — sirf manual re-audit</option>
          <option value="24">Daily (har 24h)</option>
          <option value="168">Weekly (har 168h)</option>
          <option value="custom">Custom... (apni day gap do)</option>
        </select>
        <div style="display:none;gap:6px;align-items:center;margin-top:6px;" id="seo-reaudit-custom">
          <input id="seo-reaudit-days" type="number" min="1" max="30" value="2" title="Days (1-30)" style="flex:1;padding:6px;border-radius:6px;background:#00000033;color:var(--text1);border:1px solid #ffffff22;font-size:12px;">
          <button class="btn-small" id="seo-reaudit-custom-apply" style="font-size:11px;">Har X din — Apply</button>
        </div>
        <div style="font-size:10px;color:var(--text3);margin-top:4px;">GitHub Actions background pump auto re-audit karega aur score history maintain rakhega. Custom = har 2 / 3 / 4 din jaisa gap.</div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <button class="btn-small" id="seo-export-pdf" title="Save as PDF (print dialog)" style="flex:1;">⤓ PDF</button>
          
          <button class="btn-small" id="seo-report-btn" title="Download full HTML report" style="flex:1;">HTML</button>
        </div>
        <button class="btn-small" id="re-audit-seo" style="width:100%;margin-top:8px;padding:6px 0;font-weight:700;">↻ Re-Audit Website</button>
      </div>
    </div>
    <div class="seo-op-pane" data-seopath="issues" hidden id="seo-op-issues"></div>
    <div class="seo-op-pane" data-seopath="strengths" hidden id="seo-op-strengths"></div>
    <div class="seo-op-pane" data-seopath="topics" hidden id="seo-op-topics"></div>
    <div class="seo-op-pane" data-seopath="pages" hidden id="seo-op-pages"></div>
    <div class="seo-op-pane" data-seopath="keywords" hidden id="seo-op-keywords"></div>
  `;

  renderSeoIssues(site);
  renderSeoStrengths(site);
  renderSeoTopics(site);
  renderSeoPages(site);
  renderSeoKeywords(site);

    const genPlanBtn = document.getElementById('seo-generate-ai-plan');
  if (genPlanBtn) {
    genPlanBtn.addEventListener('click', async () => {
      genPlanBtn.disabled = true;
      genPlanBtn.textContent = 'Formulating Plan…';
      try {
        const res = await apiFetch('/api/seo/' + site.id + '/actionplan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: !!(site.audit && site.audit.aiActionPlan) }) });
        if (site.audit) site.audit.aiActionPlan = res.plan;
        renderSeoAudit(site);
        // Switch mobile tab to chat if mobile
        setWorkspaceTab('seo', 'chat');
        // Reload chat to display the new action plan
        await loadSeoChat(site.id);
        const chatFeed = document.getElementById('seo-chat-messages');
        if (chatFeed) chatFeed.scrollTop = chatFeed.scrollHeight;
      } catch (err) {
        alert('Action plan generation failed: ' + err.message);
        if (genPlanBtn) { genPlanBtn.disabled = false; genPlanBtn.textContent = 'Generate AI Action Plan in Chat'; }
      }
    });
  }

  const ra = document.getElementById('re-audit-seo');
  if (ra) ra.addEventListener('click', async () => {
    ra.disabled = true; ra.textContent = 'Auditing…';
    const safetyTimer = setTimeout(() => { if (ra) { ra.disabled = false; ra.textContent = '↻ Re-Audit Website'; } }, 60000);
    try {
      const { site: updated } = await apiFetch('/api/seo/' + site.id + '/analyze', { method: 'POST' });
      clearTimeout(safetyTimer);
      const idx = seoSitesCache.findIndex(x => String(x.id) === String(site.id));
      if (idx !== -1) seoSitesCache[idx] = updated;
      currentSeoSite = updated;
      renderSeoList();
      renderSeoAudit(updated);
      const header = document.getElementById('seo-chat-header');
      if (header && typeof updated.lastScore === 'number') {
        header.innerHTML = `<span>${escHtml(updated.domain || updated.url)}</span><span class="ws-chat-header-status ${seoScoreClass(updated.lastScore)}">${updated.lastScore}/100</span>`;
      }
    } catch (err) {
      clearTimeout(safetyTimer);
      alert('Re-audit failed: ' + err.message);
      if (ra) { ra.disabled = false; ra.textContent = '↻ Re-Audit Website'; }
    }
  });

  el.querySelectorAll('.seo-op-tab').forEach(b => b.addEventListener('click', () => switchSeoOpTab(b.dataset.seop)));

  const expPdf = document.getElementById('seo-export-pdf');
  if (expPdf) expPdf.addEventListener('click', async () => {
    expPdf.disabled = true; expPdf.textContent = '';
    try { await seoExportSite(site, 'pdf'); } catch (e) {}
    finally { expPdf.disabled = false; expPdf.textContent = '⤓ PDF'; }
  });
  const expDoc = document.getElementById('seo-export-doc');
  if (expDoc) expDoc.addEventListener('click', async () => {
    expDoc.disabled = true; expDoc.textContent = '';
    try { await seoExportSite(site, 'doc'); } catch (e) {}
    finally { expDoc.disabled = false; expDoc.textContent = '⤓ DOC'; }
  });

  const rptBtn = document.getElementById('seo-report-btn');
  if (rptBtn) rptBtn.addEventListener('click', async () => {
    const old = rptBtn.textContent;
    rptBtn.disabled = true; rptBtn.textContent = '';
    try {
      const { html } = await apiFetch('/api/seo/' + site.id + '/report');
      const safeDomain = (site.domain || site.url || 'site').replace(/[^a-zA-Z0-9._-]/g, '_');
      seoDownloadBlob(`seo-report-${safeDomain}.html`, html, 'text/html');
    } catch (err) { alert('Report failed: ' + err.message); }
    finally { rptBtn.disabled = false; rptBtn.textContent = old; }
  });

  const freq = document.getElementById('seo-reaudit-freq');
  if (freq) {
    const customRow = document.getElementById('seo-reaudit-custom');
    const daysInp = document.getElementById('seo-reaudit-days');
    const presetInterval = site.reAuditEnabled ? (Number(site.reAuditIntervalHours) || 24) : 0;
    const preset = !site.reAuditEnabled ? '0' : presetInterval === 24 ? '24' : presetInterval === 168 ? '168' : 'custom';
    freq.value = preset;
    if (customRow && daysInp) {
      customRow.style.display = preset === 'custom' ? 'flex' : 'none';
      daysInp.value = String(Math.round((presetInterval || 24) / 24));
    }
    const applyReauditSettings = async (enabled, val) => {
      try {
        const { site: updated } = await apiFetch('/api/seo/' + site.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reAuditEnabled: enabled, reAuditIntervalHours: val }) });
        const idx = seoSitesCache.findIndex(x => String(x.id) === String(site.id));
        if (idx !== -1) seoSitesCache[idx] = updated;
        currentSeoSite = updated;
        alert(enabled ? 'Auto re-audit ON — har ' + (val / 24) + ' din mein background mein chalega.' : 'Auto re-audit OFF.');
      } catch (err) {
        freq.value = String(site.reAuditEnabled ? (Number(site.reAuditIntervalHours) || 24) : 0);
        alert('Settings update failed: ' + err.message);
      }
    };
    freq.addEventListener('change', async () => {
      if (freq.value === 'custom') { if (customRow) customRow.style.display = 'flex'; return; }
      if (customRow) customRow.style.display = 'none';
      const val = Number(freq.value) || 0;
      await applyReauditSettings(val > 0, val);
    });
    const customApply = document.getElementById('seo-reaudit-custom-apply');
    if (customApply && daysInp) customApply.addEventListener('click', async () => {
      const days = Math.max(1, Math.min(30, parseInt(daysInp.value || '2', 10) || 2));
      await applyReauditSettings(true, days * 24);
    });
  }
}

let seoIssueSev = 'all';
let seoIssueCat = 'all';

function switchSeoOpTab(name) {
  const ws = document.querySelector('#view-seo .hack-workspace');
  if (ws) {
    ws.dataset.activeTab = 'knowledge';
    setWorkspaceTab('seo', 'knowledge');
  }
  document.querySelectorAll('#seo-audit .seo-op-tab').forEach(b => {
    const isTarget = b.dataset.seop === name;
    b.classList.toggle('seo-op-tab-on', isTarget);
    if (isTarget) {
      b.style.background = '#00000055';
      b.style.color = 'var(--text1)';
      b.style.boxShadow = 'inset 0 0 0 1px #ffffff33';
    } else {
      b.style.background = '';
      b.style.color = '';
      b.style.boxShadow = '';
    }
  });
  document.querySelectorAll('#seo-audit .seo-op-pane').forEach(p => {
    p.hidden = p.dataset.seopath !== name;
  });
}

function compileAllSeoIssues(site) {
  const a = site.audit || {};
  const issues = a.issues || [];
  const pages = a.crawledPages || [];
  const signals = a.signals || {};
  const ps = a.pageSpeed || {};

  const compiled = [];

  // 1. Audit Crawler Issues
  issues.forEach(i => {
    compiled.push({
      title: i.text,
      category: i.category || 'crawl',
      severity: i.severity || 'medium',
      problem: `Found during crawler analysis (${i.category || 'on-page'}). Directly affects page crawlability and user experience.`,
      impact: i.severity === 'high' ? 'High bounce risk, organic ranking penalty, and crawler indexing failure.' : 'Sub-optimal indexing factor and minor SEO friction.'
    });
  });

  // 2. 16-Topics Failures & Warnings
  const tops = typeof seoTopicsOf === 'function' ? seoTopicsOf(site) : [];
  tops.forEach(t => {
    const st = (t.status || '').toLowerCase();
    if (st === 'fail' || st === 'warn') {
      // Avoid duplicate if crawler issue text is very similar
      const exists = compiled.some(c => c.title.toLowerCase().includes(t.title.toLowerCase()));
      if (!exists) {
        compiled.push({
          title: `${t.title}: ${t.finding}`,
          category: (t.group || 'technical').toLowerCase(),
          severity: st === 'fail' ? 'high' : 'medium',
          problem: t.problem || t.finding,
          impact: st === 'fail' ? 'Significant search ranking impairment and technical non-compliance.' : 'Advisory warning that reduces organic discovery performance.'
        });
      }
    }
  });

  // 3. Core Web Vitals & Performance Gaps (Dashboard)
  if (ps.lcp != null && Number(ps.lcp) > 2.5) {
    if (!compiled.some(c => c.title.toLowerCase().includes('lcp'))) {
      compiled.push({
        title: `Slow LCP (${ps.lcp}s > 2.5s goal)`,
        category: 'performance',
        severity: Number(ps.lcp) > 4.0 ? 'high' : 'medium',
        problem: 'Largest content element render hone mein 2.5s se zyada time le raha hai.',
        impact: 'Mobile users bounce ho jaate hain aur Google PageSpeed ranking gir sakti hai.'
      });
    }
  }
  if (ps.cls != null && Number(ps.cls) > 0.1) {
    if (!compiled.some(c => c.title.toLowerCase().includes('cls'))) {
      compiled.push({
        title: `Layout Shift CLS (${ps.cls} > 0.1 goal)`,
        category: 'performance',
        severity: 'medium',
        problem: 'Page load hote waqt visual content achanak jump karta hai.',
        impact: 'Accidental taps, high frustration, aur poor Core Web Vitals score.'
      });
    }
  }
  if (ps.tbt != null && Number(ps.tbt) > 200) {
    if (!compiled.some(c => c.title.toLowerCase().includes('tbt'))) {
      compiled.push({
        title: `High TBT Thread Blocking (${ps.tbt}ms > 200ms goal)`,
        category: 'performance',
        severity: 'medium',
        problem: 'Main JavaScript thread heavy scripts execute karne mein busy rehta hai.',
        impact: 'Buttons and user inputs feel unresponsive during initial load.'
      });
    }
  }

  // 4. Technical Security & Bot Signals (Dashboard)
  if (signals.hsts === false || signals.hsts === 'missing') {
    if (!compiled.some(c => c.title.toLowerCase().includes('hsts'))) {
      compiled.push({
        title: 'Missing HSTS (Strict-Transport-Security) Header',
        category: 'security',
        severity: 'medium',
        problem: 'Server response me Strict-Transport-Security header configured nahi hai.',
        impact: 'Insecure downgrade attacks ka risk rehta hai aur browser SSL security rating drop hoti hai.'
      });
    }
  }
  if (signals.robotsExists === false) {
    if (!compiled.some(c => c.title.toLowerCase().includes('robots.txt'))) {
      compiled.push({
        title: 'robots.txt Missing or 404',
        category: 'crawler',
        severity: 'high',
        problem: 'Search engine bots ko crawl rules aur directive boundaries nahi mil pa rahi hain.',
        impact: 'Crawl budget waste hota hai aur non-public URLs accidental index ho sakti hain.'
      });
    }
  }

  // 5. Crawled Pages Architecture (Broken, Orphans, Thin Content, Missing H1)
  pages.forEach(p => {
    const pageUrl = p.path || p.url || '';
    if (p.status && p.status !== 200) {
      compiled.push({
        title: `Broken Page (${p.status} Error): ${pageUrl}`,
        category: 'pages',
        severity: 'high',
        problem: `Internal page load par HTTP ${p.status} status return hua. Dead link detect hui.`,
        impact: 'Users encounter broken links leading to immediate bounce and negative user journey.'
      });
    }
    if (p.isOrphan) {
      compiled.push({
        title: `Orphan Internal Page: ${pageUrl}`,
        category: 'pages',
        severity: 'medium',
        problem: 'Website ke kisi bhi parent ya child navigation se is page ka internal incoming link nahi hai.',
        impact: 'Search crawlers is page ko easily discover ya rank nahi kar paate.'
      });
    }
    if (!p.h1) {
      compiled.push({
        title: `Missing H1 Heading on Page: ${pageUrl}`,
        category: 'pages',
        severity: 'low',
        problem: 'Page structure me primary H1 heading element absent hai.',
        impact: 'Search engines ko primary topic clarity nahi milti.'
      });
    }
    if (p.wordCount > 0 && p.wordCount < 120) {
      compiled.push({
        title: `Thin Content (${p.wordCount} words): ${pageUrl}`,
        category: 'pages',
        severity: 'medium',
        problem: `Page par sirf ${p.wordCount} words detected hue jo content depth guidelines (< 120 words) se kam hain.`,
        impact: 'Google thin content pages ko low-quality / auto-generated samajh kar de-index kar sakta hai.'
      });
    }
  });

  return compiled;
}

function copyAllSeoIssuesText(site, items) {
  const domain = site.domain || site.url || 'Website';
  let text = `========================================\n`;
  text += `SEO ISSUES & BUGS REPORT: ${domain}\n`;
  text += `Audited on: ${new Date().toLocaleString('en-IN')}\n`;
  text += `Total Issues Detected: ${items.length}\n`;
  text += `========================================\n\n`;

  items.forEach((item, idx) => {
    text += `[${idx + 1}] ${item.title}\n`;
    text += `Severity: ${(item.severity || 'medium').toUpperCase()} | Category: ${(item.category || 'general').toUpperCase()}\n`;
    text += `Problem Detail: ${item.problem}\n`;
    text += `Impact: ${item.impact}\n`;
    text += `----------------------------------------\n\n`;
  });

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      alert(`Saare ${items.length} issues clipboard me copy ho gaye!`);
    }).catch(() => {
      fallbackCopyText(text);
    });
  } else {
    fallbackCopyText(text);
  }
}

function fallbackCopyText(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    alert('Saare issues clipboard me copy ho gaye!');
  } catch (e) {
    alert('Copy failed, please copy manually.');
  }
  document.body.removeChild(ta);
}

function downloadSeoIssuesPdf(site, items) {
  const domain = site.domain || site.url || 'website';
  const rows = items.map((item, idx) => {
    const sevColor = item.severity === 'high' ? '#dc2626' : item.severity === 'medium' ? '#d97706' : '#2563eb';
    const sevBg = item.severity === 'high' ? '#fee2e2' : item.severity === 'medium' ? '#fef3c7' : '#dbeafe';
    return `
      <div style="page-break-inside:avoid;border:1px solid #e2e8f0;border-left:5px solid ${sevColor};border-radius:8px;padding:12px;margin-bottom:12px;background:#ffffff;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <span style="font-size:11px;font-weight:bold;background:${sevBg};color:${sevColor};padding:3px 8px;border-radius:4px;text-transform:uppercase;">${escHtml(item.severity)}</span>
          <span style="font-size:11px;color:#64748b;font-weight:600;text-transform:uppercase;">${escHtml(item.category)}</span>
        </div>
        <div style="font-size:14px;font-weight:bold;color:#0f172a;margin-bottom:6px;">#${idx + 1}. ${escHtml(item.title)}</div>
        <div style="font-size:12px;color:#334155;line-height:1.5;margin-bottom:8px;">
          <strong style="color:#0f172a;">Problem:</strong> ${escHtml(item.problem)}
        </div>
        <div style="font-size:11.5px;color:#b91c1c;background:#fef2f2;padding:8px 10px;border-radius:6px;line-height:1.45;border:1px solid #fecaca;">
          <strong>Impact:</strong> ${escHtml(item.impact)}
        </div>
      </div>
    `;
  }).join('');

  const html = `<!doctype html>
  <html>
  <head>
    <meta charset="utf-8">
    <title>SEO Issues & Bugs - ${escHtml(domain)}</title>
    <style>
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f8fafc; color: #0f172a; padding: 24px; margin: 0; }
      .header { background: #0f172a; color: #ffffff; padding: 18px 24px; border-radius: 8px; margin-bottom: 20px; }
      .header h1 { margin: 0 0 6px 0; font-size: 20px; }
      .header p { margin: 0; font-size: 12px; color: #94a3b8; }
      @media print {
        body { padding: 0; background: #ffffff; }
        .header { border-radius: 0; }
      }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>Comprehensive SEO Issues & Defects Report</h1>
      <p>Target: <strong>${escHtml(domain)}</strong> · Total Issues: <strong>${items.length}</strong> · Generated on: ${new Date().toLocaleString('en-IN')}</p>
      <p style="margin-top:4px;font-size:11px;color:#cbd5e1;">(Note: This report contains pure problem and vulnerability impact diagnostics without solution recommendations.)</p>
    </div>
    <div>${rows || '<p>No issues found.</p>'}</div>
  </body>
  </html>`;

  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  f.srcdoc = html;
  document.body.appendChild(f);
  f.addEventListener('load', () => {
    setTimeout(() => {
      try {
        f.contentWindow.focus();
        f.contentWindow.print();
      } catch (e) {
        alert('PDF dialog failed to open.');
      }
    }, 100);
  });
}

function renderSeoIssues(site) {
  const el = document.getElementById('seo-op-issues');
  if (!el) return;

  const allCompiled = compileAllSeoIssues(site);
  const cats = [...new Set(allCompiled.map(i => i.category || 'general'))];
  const sevOrder = { high: 3, medium: 2, low: 1 };

  const filtered = allCompiled.filter(i =>
    (seoIssueSev === 'all' || i.severity === seoIssueSev) &&
    (seoIssueCat === 'all' || i.category === seoIssueCat)
  ).sort((x, y) => (sevOrder[y.severity] || 0) - (sevOrder[x.severity] || 0));

  const pill = (kind, val, label, active) =>
    `<button class="seo-pill${active ? ' active' : ''}" data-kind="${kind}" data-val="${val}">${label}</button>`;
  
  const sevPills = pill('sev', 'all', 'All (' + allCompiled.length + ')', seoIssueSev === 'all') +
    ['high', 'medium', 'low'].map(s => pill('sev', s, `${s.toUpperCase()} (${allCompiled.filter(i => i.severity === s).length})`, seoIssueSev === s)).join('');
  
  const catPills = pill('cat', 'all', 'All', seoIssueCat === 'all') +
    cats.map(c => pill('cat', c, c.toUpperCase(), seoIssueCat === c)).join('');

  const counts = {
    high: allCompiled.filter(i => i.severity === 'high').length,
    medium: allCompiled.filter(i => i.severity === 'medium').length,
    low: allCompiled.filter(i => i.severity === 'low').length
  };

  const list = filtered.length ? filtered.map((i, idx) => {
    const sevClass = i.severity === 'high' ? 'sev-high' : i.severity === 'medium' ? 'sev-medium' : 'sev-low';
    return `
      <div class="seo-diag-card ${sevClass}" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <div style="display:flex;gap:6px;align-items:center;">
            <span class="seo-badge-tag ${i.severity}">● ${i.severity.toUpperCase()}</span>
            <span class="seo-badge-tag category">${escHtml(i.category || 'general')}</span>
          </div>
          <span style="font-size:10px;color:var(--text3);font-weight:700;">#${idx + 1}</span>
        </div>
        <div class="md-content" style="font-size:13px;font-weight:700;color:var(--text1);line-height:1.45;margin-bottom:6px;">${renderTextContent(i.title)}</div>
        <div style="font-size:11.5px;color:var(--text2);line-height:1.45;margin-bottom:6px;">
          <strong style="color:var(--text1);">Problem:</strong> ${escHtml(i.problem)}
        </div>
        <div style="background:rgba(239,68,68,0.06);border:1px solid rgba(239,68,68,0.18);border-radius:6px;padding:6px 8px;font-size:11px;color:#fecaca;line-height:1.4;">
          <strong style="color:#f87171;">Why It Matters (Impact):</strong> ${escHtml(i.impact)}
        </div>
      </div>`;
  }).join('') : `<div style="font-size:12px;color:var(--text3);padding:20px 0;text-align:center;">Is filter mein koi issue nahi mila — All clean!</div>`;

  el.innerHTML = `
    <div class="ws-kb-block" style="margin-bottom:12px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
        <div>
          <div class="ws-kb-label" style="font-size:13px;">Complete Negative Points & System Defects</div>
          <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">
            ${allCompiled.length} total issues compiled across Crawl, Topics, Dashboard & Pages — 
            <span style="color:#f87171;font-weight:700;">${counts.high} high</span> · 
            <span style="color:#fbbf24;font-weight:700;">${counts.medium} med</span> · 
            <span style="color:var(--accent-dim);font-weight:700;">${counts.low} low</span>
          </div>
        </div>
        <!-- 1-Click Copy & PDF Actions -->
        <div style="display:flex;gap:6px;">
          <button class="btn-small" id="seo-copy-issues-btn" title="Copy all issues without solutions" style="font-size:11px;font-weight:700;padding:5px 10px;background:#3b82f622;color:#60a5fa;border:1px solid #3b82f644;">Copy Issues</button>
          <button class="btn-small" id="seo-pdf-issues-btn" title="Download clean PDF report without solutions" style="font-size:11px;font-weight:700;padding:5px 10px;background:#ef444422;color:#f87171;border:1px solid #ef444444;">⤓ Download PDF</button>
        </div>
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:11px;color:var(--text3);font-weight:600;min-width:55px;">Severity:</span>
        <div class="seo-pill-group">${sevPills}</div>
      </div>
      ${cats.length > 1 ? `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:11px;color:var(--text3);font-weight:600;min-width:55px;">Category:</span>
        <div class="seo-pill-group">${catPills}</div>
      </div>` : ''}
    </div>
    ${list}
  `;

  // Attach event handlers
  el.querySelectorAll('.seo-pill').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.kind === 'sev') seoIssueSev = btn.dataset.val;
    else seoIssueCat = btn.dataset.val;
    renderSeoIssues(site);
  }));

  const copyBtn = document.getElementById('seo-copy-issues-btn');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      copyAllSeoIssuesText(site, filtered.length ? filtered : allCompiled);
    });
  }

  const pdfBtn = document.getElementById('seo-pdf-issues-btn');
  if (pdfBtn) {
    pdfBtn.addEventListener('click', () => {
      downloadSeoIssuesPdf(site, filtered.length ? filtered : allCompiled);
    });
  }
}

function renderSeoStrengths(site) {
  const el = document.getElementById('seo-op-strengths');
  if (!el) return;
  const a = site.audit || {};
  const sig = a.signals || {};
  const urls = Array.isArray(a.crawledUrls) ? a.crawledUrls : [];
  const broken = (Array.isArray(a.broken) ? a.broken : []).filter(b => b && !b.ok).length;

  const strengths = [];

  if (site.url && site.url.startsWith('https://')) strengths.push({ title: 'HTTPS Enabled', note: 'Website SSL secured connection par hai — ranking & security advantage.' });
  if (sig.noindex === false) strengths.push({ title: 'Search Engine Indexable', note: 'noindex directive nahi hai — search engines easily crawl aur index kar sakte hain.' });
  if (sig.canonical) strengths.push({ title: 'Canonical Tag Active', note: 'Self-referencing canonical tag maujood hai — duplicate content issues se protection.' });
  if (sig.semanticCount >= 2) strengths.push({ title: 'HTML5 Semantic Layout', note: `${sig.semanticCount}/7 semantic structure tags (header/nav/main/section/footer) use ho rahe hain.` });
  if (sig.robotsExists) strengths.push({ title: 'robots.txt Configured', note: 'Search engine crawler rules robots.txt mein accurately defined hain.' });
  if (sig.sitemapFound && (sig.sitemapUrls > 0)) strengths.push({ title: 'XML Sitemap Discovered', note: `${sig.sitemapUrls} URLs sitemap structure mein available hain — search engines easily crawl kar sakte hain.` });
  if (sig.ttfbMs && sig.ttfbMs < 1000) strengths.push({ title: 'Fast Server TTFB', note: `Server first byte response time healthy hai (${sig.ttfbMs}ms).` });
  if (sig.htmlBytes && sig.htmlBytes < 300 * 1024) strengths.push({ title: 'Lightweight HTML Payload', note: `HTML page weight sirf ${(sig.htmlBytes / 1024).toFixed(0)} KB hai.` });
  if (sig.blockingScripts === 0) strengths.push({ title: 'Zero Render-Blocking Scripts', note: 'Sabhi scripts async/defer ya non-blocking mode mein load ho rahe hain.' });
  if (Array.isArray(sig.schemaTypes) && sig.schemaTypes.length > 0) strengths.push({ title: 'JSON-LD Structured Data', note: `Rich snippet schemas: ${sig.schemaTypes.join(', ')}.` });
  if (broken === 0 && urls.length > 0) strengths.push({ title: 'Zero Broken Internal Links', note: 'Koi 404 ya broken page internal crawl mein nahi mila.' });
  if (sig.ogTitle && sig.ogImage) strengths.push({ title: 'Social Graph Ready', note: 'Open Graph (og:title, og:image) preview social media sharing ke liye configured hai.' });
  if (sig.twitterCard) strengths.push({ title: 'Twitter Card Meta Active', note: 'Twitter share cards summary_large_image properly configured hain.' });
  // ── Level 1: Security, DOM & Content Quality ──
  if (sig.hsts) strengths.push({ title: 'HSTS Security Header Active', note: 'Strict-Transport-Security header set hai — browsers aur crawlers ko HTTPS enforce karta hai.' });
  if (sig.csp || sig.xFrame) strengths.push({ title: 'Clickjacking Protection Configured', note: 'Content-Security-Policy / X-Frame-Options header present — malicious iframe embedding se protected.' });
  if (typeof sig.totalDomNodes === 'number' && !sig.domBloated) strengths.push({ title: 'Efficient DOM Architecture', note: `DOM sirf ${sig.totalDomNodes} nodes aur ${sig.maxDomDepth} levels deep — rendering fast aur bot-friendly hai.` });
  if (sig.readability === 'Good') strengths.push({ title: 'Excellent Content Readability', note: `Average sentence length ~${sig.avgWordsPerSentence || 0} words/sentence — clear, scannable aur user-friendly content.` });
  if (sig.headingSkipped === false && sig.semanticCount >= 2) strengths.push({ title: 'Sequential Heading Hierarchy', note: 'H1 → H2 → H3 proper order mein follow ho raha hai — content structure bot-parseable hai.' });


  const list = strengths.length ? strengths.map(s => `
    <div class="seo-diag-card is-strength">
      <div style="display:flex;align-items:center;gap:6px;">
        <span style="color:var(--green);font-weight:800;font-size:13px;">✓</span>
        <span style="font-weight:700;font-size:12.5px;color:var(--text1);">${escHtml(s.title)}</span>
      </div>
      <div style="font-size:11.5px;color:var(--text2);margin-top:4px;line-height:1.45;">${escHtml(s.note)}</div>
    </div>`).join('') : `<div style="font-size:12px;color:var(--text3);padding:10px 0;">Strengths calculate ho rahi hain…</div>`;

  el.innerHTML = `
    <div class="ws-kb-block" style="margin-bottom:12px;">
      <div class="ws-kb-label">Positive Points & Highlights</div>
      <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">${strengths.length} verified positive signals jo website ki ranking aur user experience ko boost karte hain.</div>
    </div>
    ${list}
  `;
}

function seoTopicsOf(site) {
  const a = site.audit || {};
  const s = a.signals || {};
  const urls = Array.isArray(a.crawledUrls) ? a.crawledUrls : [];
  const internal = urls.length;
  const broken = (Array.isArray(a.broken) ? a.broken : []).filter(b => b && !b.ok).length;
  const meta = s.metaDescription || '';
  const schema = Array.isArray(s.schemaTypes) ? s.schemaTypes : [];
  const hasOg = s.ogTitle || s.ogImage;
  const blocking = typeof s.blockingScripts === 'number' ? s.blockingScripts : 0;
  const ttfb = s.ttfbMs || 0;
  const load = s.loadMs || 0;
  const queryUrls = urls.filter(u => /[?&=]/.test(u));

  return [
    {
      title: 'URL Architecture',
      group: 'Technical',
      status: queryUrls.length ? 'Warn' : 'Pass',
      finding: queryUrls.length ? `${queryUrls.length} URL(s) contain query parameters or uppercase segments.` : 'All discovered URLs have clean, lowercase, semantic structure.',
      problem: queryUrls.length ? 'Query parameters (?id=..) aur special characters search engines ko page intent samajhne mein confuse karte hain.' : 'None. URL architecture clean hai.',
      guide: 'Clean, descriptive lowercase URLs use karein with hyphens separating words (e.g. /category/product-name).'
    },
    {
      title: 'Redirects & Status Codes',
      group: 'Technical',
      status: broken ? 'Fail' : 'Pass',
      finding: broken ? `${broken} broken internal link(s) returned 404 or connection failure.` : 'All crawled internal links returned valid HTTP 200 OK.',
      problem: broken ? 'Broken internal links waste crawler budget and lead to poor user experience (404 errors).' : 'None. Saare internal links healthy hain.',
      guide: 'Dead links ko update karein ya 301 Permanent Redirect lagakar active destination page par point karein.'
    },
    {
      title: 'Canonicalization',
      group: 'Technical',
      status: s.canonical ? 'Pass' : 'Fail',
      finding: s.canonical ? `Canonical tag present: ${s.canonical}` : 'No self-referencing canonical tag found in <head>.',
      problem: !s.canonical ? 'Without canonical tags, query variations (e.g. ?ref=..) duplicate content issues create kar sakti hain.' : 'None. Canonical tag active hai.',
      guide: 'Har page ke <head> mein <link rel="canonical" href="https://yourdomain.com/page" /> add karein.'
    },
    {
      title: 'Structured Data (JSON-LD)',
      group: 'Content',
      status: schema.length ? 'Pass' : 'Fail',
      finding: schema.length ? `Detected schemas: ${schema.join(', ')}` : 'No schema.org structured data script found.',
      problem: !schema.length ? 'Google Rich Snippets (stars, FAQ, organization) display nahi honge search result me.' : 'None. JSON-LD schema detect ho gaya.',
      guide: 'Schema.org compliant <script type="application/ld+json"> format mein Organization/WebSite/Article schemas embed karein.'
    },
    {
      title: 'Meta Description',
      group: 'On-page',
      status: !meta ? 'Fail' : (meta.length < 120 || meta.length > 200) ? 'Warn' : 'Pass',
      finding: !meta ? 'Meta description tag is missing.' : `${meta.length} characters long (${meta.length < 120 ? 'Too short' : meta.length > 200 ? 'Too long' : 'Optimal'}).`,
      problem: !meta ? 'Search result snippet me description missing hone se Click-Through Rate (CTR) drop ho sakta hai.' : 'Ideal character count 120-160 characters hota hai.',
      guide: 'Har page par ek unique 120-160 characters ki compelling meta description with call-to-action provide karein.'
    },
    {
      title: 'Open Graph & Social Cards',
      group: 'On-page',
      status: (hasOg && s.twitterCard) ? 'Pass' : (hasOg || s.twitterCard) ? 'Warn' : 'Fail',
      finding: (hasOg && s.twitterCard) ? 'OG tags and Twitter card are both active.' : hasOg ? 'Open Graph present, but Twitter card missing.' : 'Social sharing meta tags are missing.',
      problem: (!hasOg || !s.twitterCard) ? 'Social media (WhatsApp, LinkedIn, X) par share karne par preview card blank ya distorted aayega.' : 'None. Social previews configured hain.',
      guide: 'og:title, og:description, og:image aur twitter:card="summary_large_image" tags <head> mein add karein.'
    },
    {
      title: 'XML Sitemap',
      group: 'Technical',
      status: s.sitemapFound ? 'Pass' : 'Fail',
      finding: s.sitemapFound ? `Sitemap found containing ${typeof s.sitemapUrls === 'number' ? s.sitemapUrls : 0} URLs.` : 'sitemap.xml not discovered at standard paths or robots.txt.',
      problem: !s.sitemapFound ? 'Google aur Bing search engines deep pages ko discover karne mein time lagayenge.' : 'None. Sitemap discovered.',
      guide: 'sitemap.xml file generate karke site root par host karein aur robots.txt mein Sitemap: URL declare karein.'
    },
    {
      title: 'robots.txt Configuration',
      group: 'Technical',
      status: s.robotsExists ? 'Pass' : 'Fail',
      finding: s.robotsExists ? 'robots.txt found with crawl guidelines.' : 'robots.txt not found at /robots.txt.',
      problem: !s.robotsExists ? 'Search crawlers ko crawl paths aur private sections restrict karne ke rules nahi milenge.' : 'None. robots.txt available hai.',
      guide: 'Root path par robots.txt create karein jisme User-agent: * rules aur Sitemap link ho.'
    },
    {
      title: 'hreflang / International SEO',
      group: 'Content',
      status: (typeof s.hreflangCount === 'number' && s.hreflangCount > 0) ? 'Pass' : 'Manual',
      finding: s.hreflangCount ? `${s.hreflangCount} alternate language mapping(s) found.` : 'No hreflang tags found (Only required if multilingual).',
      problem: 'Agar website multiple languages target karti hai to bina hreflang ke duplicate content flag ho sakta hai.',
      guide: 'Multilingual sites par <link rel="alternate" hreflang="lang-code" href="url" /> add karein.'
    },
    {
      title: 'Crawl Budget & Renderability',
      group: 'Technical',
      status: blocking === 0 ? 'Pass' : blocking <= 3 ? 'Warn' : 'Fail',
      finding: `${blocking} render-blocking external script(s) found in document.`,
      problem: blocking > 0 ? 'Render-blocking JavaScript first paint time aur core web vitals ko delay karta hai.' : 'None. Sabhi scripts non-blocking hain.',
      guide: '<script src=".."> par async ya defer attribute use karein taaki parsing block na ho.'
    },
    {
      title: 'Core Web Vitals & Speed',
      group: 'Technical',
      status: (ttfb < 600 && load < 2500) ? 'Pass' : (ttfb < 1500 && load < 4000) ? 'Warn' : 'Fail',
      finding: `Server TTFB: ${ttfb}ms · Page load proxy: ~${load}ms.`,
      problem: ttfb >= 600 ? 'Slow server response time (>600ms) user bounce rate badhata hai aur ranking hurt karta hai.' : 'None. Fast server response.',
      guide: 'Server caching (Redis/CDN), Gzip/Brotli compression, aur edge caching enable karein.'
    },
    {
      title: 'Indexability & Directives',
      group: 'Technical',
      status: s.noindex ? 'Fail' : 'Pass',
      finding: s.noindex ? 'Page contains <meta name="robots" content="noindex">.' : 'Page is fully indexable with no blocking noindex tag.',
      problem: s.noindex ? 'noindex tag laga hone se yeh website Google search index se completely gayab ho jayegi.' : 'None. Page is indexable.',
      guide: 'Robots meta tag se noindex remove karein agar page public search ke liye intended hai.'
    },
    {
      title: 'Internal Linking Architecture',
      group: 'Content',
      status: internal >= 3 ? 'Pass' : internal > 0 ? 'Warn' : 'Fail',
      finding: `${internal} internal navigational link(s) discovered on the homepage.`,
      problem: internal < 3 ? 'Kam internal links hone se search bots deep pages tak efficiently nahi pahunch paate.' : 'None. Healthy internal linking structure.',
      guide: 'Relevant anchor text ke sath header menu, footer aur contextual content links connect karein.'
    },
    {
      title: 'Security HTTP Headers',
      group: 'Technical',
      status: (s.hsts && (s.csp || s.xFrame)) ? 'Pass' : (s.hsts || s.csp || s.xFrame) ? 'Warn' : 'Fail',
      finding: [
        s.hsts ? '✓ HSTS (Strict-Transport-Security) active' : '✗ HSTS missing',
        (s.csp || s.xFrame) ? `✓ Framing protection (${s.xFrame || 'CSP'}) configured` : '✗ Clickjacking protection missing',
      ].join(' · '),
      problem: (!s.hsts || (!s.csp && !s.xFrame)) ? 'Missing security headers from browser aur CDN-level attacks se protect nahi karte. HSTS ensure karta hai ki HTTPS bypass na ho.' : 'None. Security headers correctly configured hain.',
      guide: 'Server pe ye headers add karein: Strict-Transport-Security: max-age=31536000; includeSubDomains | X-Frame-Options: SAMEORIGIN | Content-Security-Policy: default-src \'self\''
    },
    {
      title: 'DOM Complexity & Performance Depth',
      group: 'Technical',
      status: s.domBloated ? 'Warn' : (typeof s.totalDomNodes === 'number' ? 'Pass' : 'Manual'),
      finding: typeof s.totalDomNodes === 'number'
        ? `${s.totalDomNodes} total DOM nodes · Max depth: ${s.maxDomDepth} levels${s.domBloated ? ' — exceeds recommended thresholds' : ' — within optimal range'}.`
        : 'DOM complexity data not yet collected — re-audit karain.',
      problem: s.domBloated ? `Excessive DOM complexity (>${s.totalDomNodes > 1500 ? '1500 nodes' : ''} ${s.maxDomDepth > 32 ? '/ >32 depth' : ''}) cause karta hai slow rendering, browser memory pressure aur poor Lighthouse scores.` : 'None. DOM architecture clean hai.',
      guide: 'Unnecessary wrapper divs hataein, virtual scrolling use karein for large lists, aur browser DevTools > Performance > DOM Stats se profile karein.'
    },
    {
      title: 'Content Readability & Heading Flow',
      group: 'Content',
      status: (s.readability === 'Good' && !s.headingSkipped) ? 'Pass' : (s.readability === 'Complex' || s.headingSkipped) ? 'Warn' : 'Pass',
      finding: `Readability: ${s.readability || 'Unknown'} (~${s.avgWordsPerSentence || 0} words/sentence) · Heading hierarchy: ${s.headingSkipped ? 'Levels skipped' : '✓ Sequential'}.`,
      problem: (s.readability === 'Complex' || s.headingSkipped) ? `Complex sentences (>${s.avgWordsPerSentence} words avg) Google ke "helpful content" guidelines aur AEO (AI search) ke liye parse karna mushkil bana deti hain. Skipped heading levels (e.g. H1→H4) screen readers aur bots ko confuse karte hain.` : 'None. Content readable aur well-structured hai.',
      guide: 'Sentences 18-20 words se kam rakhein. Heading order maintain karein: ek H1, phir H2 sections, phir H3 subsections — kabhi skip mat karein.'
    }
  ];
}

function renderSeoTopics(site) {
  const el = document.getElementById('seo-op-topics');
  if (!el) return;
  const tops = seoTopicsOf(site);

  const card = (t, idx) => {
    const stLower = (t.status || 'manual').toLowerCase();
    return `
      <div class="seo-topic-card" data-topic-idx="${idx}">
        <div class="seo-topic-header">
          <div class="seo-topic-title">
            <span>${escHtml(t.title)}</span>
            <span class="seo-topic-status-badge ${stLower}">${escHtml(t.status)}</span>
          </div>
          <span class="seo-topic-chevron">▼</span>
        </div>
        <div class="seo-topic-body">
<div class="md-content" style="font-size:11.5px;color:var(--text1);margin-bottom:8px;line-height:1.45;">
            <strong style="color:var(--text2);display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:2px;">Live Audit Finding:</strong>
            ${renderTextContent(t.finding)}
          </div>
          <div class="md-content" style="font-size:11.5px;color:#fbbf24;margin-bottom:8px;line-height:1.45;background:rgba(251,191,36,0.06);padding:6px 8px;border-radius:5px;">
            <strong style="display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:2px;">Problem & Impact:</strong>
            ${renderTextContent(t.problem)}
          </div>
          <div class="md-content" style="font-size:11.5px;color:var(--text2);line-height:1.45;background:rgba(255,255,255,0.04);padding:6px 8px;border-radius:5px;">
            <strong style="color:var(--green);display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:2px;">Recommended Correction:</strong>
            ${renderTextContent(t.guide)}
          </div>
        </div>
      </div>`;
  };

  el.innerHTML = `
    <div class="ws-kb-block" style="margin-bottom:12px;">
      <div class="ws-kb-label">16-Topic SEO Health Map</div>
      <div style="font-size:11.5px;color:var(--text3);margin-top:2px;">
        Kisi bhi topic par click karke live finding, problem detail aur correction guideline dekhein.
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:4px;">
      ${tops.map((t, idx) => card(t, idx)).join('')}
    </div>
  `;

  el.querySelectorAll('.seo-topic-header').forEach(hdr => {
    hdr.addEventListener('click', () => {
      const parent = hdr.closest('.seo-topic-card');
      if (parent) parent.classList.toggle('open');
    });
  });
}


let seoPageFilterMode = 'issues'; // 'issues' or 'all'

function renderSeoPages(site) {
  const el = document.getElementById('seo-op-pages');
  if (!el) return;
  const pages = (site.audit && site.audit.crawledPages) || [];

  if (!pages.length) {
    el.innerHTML = `
      <div class="ws-kb-block">
        <div class="ws-kb-label">Page Architecture Explorer</div>
        <div style="font-size:12px;color:var(--text3);padding:12px 0;text-align:center;">
          No internal pages crawled yet — Re-Audit website to start multi-page scan.
        </div>
      </div>`;
    return;
  }

  // --- Strict issue detection: only real structural problems count ---
  const getPageIssues = (p) => {
    const tags = [];
    if (p.status !== 200) tags.push({ label: p.status + ' Error', color: '#f87171' });
    if (p.isOrphan) tags.push({ label: 'Orphan Page', color: '#f87171' });
    if (!p.h1) tags.push({ label: 'No H1', color: '#fbbf24' });
    if (!p.metaDesc) tags.push({ label: 'No Meta', color: '#fbbf24' });
    if (p.wordCount > 0 && p.wordCount < 120) tags.push({ label: 'Thin Content', color: '#fbbf24' });
    return tags;
  };

  const isPageIssue = (p) => getPageIssues(p).length > 0;
  const issuePages = pages.filter(isPageIssue);
  const orphans = pages.filter(p => p.isOrphan).length;

  // "All Pages" mode: issue pages first (sorted by severity), then healthy pages
  const sortedAllPages = seoPageFilterMode === 'all'
    ? [...issuePages, ...pages.filter(p => !isPageIssue(p))]
    : issuePages;

  const statusDot = (p) => {
    const issues = getPageIssues(p);
    if (issues.length === 0) return '<span style="color:var(--green);font-size:10px;">✓</span>';
    if (p.status !== 200) return '<span style="color:#f87171;font-size:10px;font-weight:700;">✗</span>';
    if (p.isOrphan) return '<span style="color:#f87171;font-size:10px;font-weight:700;" title="Orphan page"></span>';
    return '<span style="color:#fbbf24;font-size:10px;"></span>';
  };

  const issueBadges = (p) => {
    const tags = getPageIssues(p);
    if (!tags.length) return '';
    return tags.map(t =>
      `<span style="font-size:9px;padding:1px 5px;border-radius:3px;background:${t.color}22;color:${t.color};border:1px solid ${t.color}44;white-space:nowrap;">${t.label}</span>`
    ).join('');
  };

  const rows = sortedAllPages.map((p, i) => {
    const hasIssues = isPageIssue(p);
    return `
    <div class="seo-page-row${hasIssues ? ' seo-page-row--issue' : ''}" data-page-idx="${i}">
      <div class="seo-page-row-header">
        <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;">
          ${statusDot(p)}
          <span style="font-size:11.5px;font-weight:600;color:var(--text1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(p.url)}">${escHtml(p.path || p.url)}</span>
          ${issueBadges(p)}
        </div>
        <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">
          <span style="font-size:10px;padding:1px 5px;border-radius:4px;background:${p.status === 200 ? 'rgba(52,211,153,0.12)' : 'rgba(248,113,113,0.12)'};color:${p.status === 200 ? 'var(--green)' : '#f87171'};">${p.status}</span>
          <span style="font-size:10px;color:var(--text3);">${p.wordCount} wds</span>
          <span class="seo-page-chevron" style="font-size:9px;color:var(--text3);transition:transform 0.2s;">▼</span>
        </div>
      </div>
      <div class="seo-page-body">
        <div style="display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:11px;color:var(--text2);line-height:1.6;">
          <strong style="color:var(--text3);">Title</strong><span style="color:${p.title ? 'var(--text2)' : '#f87171'}">${escHtml(p.title || '(missing)')}</span>
          <strong style="color:var(--text3);">H1</strong><span style="color:${p.h1 ? 'var(--text2)' : '#fbbf24'}">${escHtml(p.h1 || '(missing)')}</span>
          <strong style="color:var(--text3);">Meta</strong><span style="color:${p.metaDesc ? 'var(--text2)' : '#f87171'}">${p.metaDesc ? escHtml(p.metaDesc.slice(0, 80)) + (p.metaDesc.length > 80 ? '…' : '') : '(missing)'}</span>
          <span style="color:var(--text3);">Incoming</span><span style="color:${p.incomingLinks > 0 ? 'var(--green)' : '#f87171'}">${p.incomingLinks} internal link${p.incomingLinks !== 1 ? 's' : ''}${p.isOrphan ? 'orphan' : ''}</span>
          <span style="color:var(--text3);">Canonical</span><span style="color:${p.hasCanonical ? 'var(--green)' : '#fbbf24'}">${p.hasCanonical ? '✓ set' : '✗ missing'}</span>
          <span style="color:var(--text3);">Scripts</span><span style="color:${p.blockingScripts > 0 ? '#fbbf24' : 'var(--text2)'}">${p.blockingScripts > 0 ? p.blockingScripts + ' blocking' : 'clean'}</span>
        </div>
      </div>
    </div>`;
  }).join('');

  const healthyCount = pages.length - issuePages.length;
  el.innerHTML = `
    <div class="ws-kb-block" style="margin-bottom:12px;">
      <div class="ws-kb-label">PAGE ARCHITECTURE EXPLORER (${pages.length} PAGES)</div>
      <div style="font-size:11.5px;color:var(--text3);margin-top:4px;display:flex;gap:12px;flex-wrap:wrap;">
        ${issuePages.length
          ? `<span><strong style="color:#f87171;">${issuePages.length} pages</strong> me issues hain</span>`
          : ''}
        <span><strong style="color:var(--green);">${healthyCount} pages</strong> healthy hain</span>
        ${orphans ? `<span><strong style="color:#f87171;">${orphans} orphan</strong> pages</span>` : ''}
      </div>
    </div>
    <div style="display:flex;gap:6px;align-items:center;margin-bottom:10px;">
      <button class="seo-page-filter-btn${seoPageFilterMode === 'issues' ? ' active' : ''}" data-filter="issues">
Issues Only (${issuePages.length})
      </button>
      <button class="seo-page-filter-btn${seoPageFilterMode === 'all' ? ' active' : ''}" data-filter="all">
        All Pages (${pages.length})
      </button>
    </div>
    <div style="display:flex;flex-direction:column;gap:3px;">
      ${rows.length ? rows : `<div style="font-size:12px;color:var(--green);text-align:center;padding:16px 0;">Saare crawled pages healthy hain — koi structural issue nahi mila!</div>`}
    </div>
  `;

  el.querySelectorAll('.seo-page-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      seoPageFilterMode = btn.dataset.filter;
      renderSeoPages(site);
    });
  });

  el.querySelectorAll('.seo-page-row-header').forEach(hdr => {
    hdr.addEventListener('click', () => {
      const row = hdr.closest('.seo-page-row');
      if (row) row.classList.toggle('open');
    });
  });
}

// ── Keywords Tab ──────────────────────────────────────────────────────────────
let kwSubTab = 'rankings';
let kwPrioFilter = 'all';
let kwSortKey = 'volume';
let kwCompOpen = false;

function renderSeoKeywords(site) {
  const el = document.getElementById('seo-op-keywords');
  if (!el) return;
  const kd = site.keywordData || {};
  const kws = Array.isArray(kd.keywords) ? kd.keywords : [];
  const actions = Array.isArray(kd.growthActions) ? kd.growthActions : [];
  const comps = Array.isArray(kd.competitors) ? kd.competitors : [];
  const gaps = Array.isArray(kd.competitorGaps) ? kd.competitorGaps : [];
  const hist = Array.isArray(kd.history) ? kd.history : [];
  const score = typeof kd.score === 'number' ? kd.score : null;
  const hasData = kws.length > 0;

  const compClass = (ci) => { const n = typeof ci === 'number' ? ci : 0.2; return n < 0.33 ? 'low' : n < 0.66 ? 'medium' : 'high'; };
  const compLabel = (ci) => { const n = typeof ci === 'number' ? ci : 0.2; return n < 0.33 ? 'LOW' : n < 0.66 ? 'MEDIUM' : 'HIGH'; };
  const fmtVol = (v) => typeof v === 'number' ? v.toLocaleString('en-IN') : '—';
  const fmtCpc = (k) => { const lo = typeof k.cpcLow === 'number' ? k.cpcLow : 0; const hi = typeof k.cpcHigh === 'number' ? k.cpcHigh : 0; return lo ? '$' + lo.toFixed(2) + (hi ? '–$' + hi.toFixed(2) : '') : '—'; };
  const isReal = (k) => !!k && k.source && k.source !== 'estimated' && typeof k.volume === 'number' && typeof k.competitionIndex === 'number';
  const hasRealMetrics = kws.some(isReal);
  const blankCell = '<span style="color:var(--text3);">—</span>';
  const fmtRank = (k) => { const pos = typeof k.currentRank === 'number' && k.currentRank > 0 ? k.currentRank : null; return pos ? `<span style="font-weight:800;color:${pos <= 3 ? 'var(--green)' : pos <= 10 ? 'var(--accent-dim)' : pos <= 30 ? 'var(--amber)' : 'var(--text2)'};">#${pos}</span>` : '<span style="color:var(--text3);">—</span>'; };
  const fmtTrend = (k) => {
    const rh = (Array.isArray(k.rankHistory) ? k.rankHistory : []).map(r => typeof r.position === 'number' && r.position > 0 ? r.position : null).filter(n => n !== null);
    if (!rh.length) return '<span style="color:var(--text3);">—</span>';
    const now = rh[rh.length - 1];
    if (rh.length === 1) return '<span style="color:var(--accent-dim);">new</span>';
    const prev = rh[rh.length - 2];
    if (now < prev) return `<span style="color:var(--green);font-weight:700;">▲ ${prev - now}</span>`;
    if (now > prev) return `<span style="color:#f87171;font-weight:700;">▼ ${now - prev}</span>`;
    return '<span style="color:var(--text3);">hold</span>';
  };
  const prioBadge = (p) => { const v = String(p || 'low').toLowerCase(); const c = v === 'high' ? 'high' : v === 'medium' ? 'medium' : 'low'; return `<span class="seo-badge-tag ${c}">● ${v.toUpperCase()} PRIO</span>`; };
  const prioOrder = { high: 3, medium: 2, low: 1 };

  const pill = (kind, val, label, active) =>
    `<button class="seo-pill${active ? ' active' : ''}" data-kind="${kind}" data-val="${val}">${label}</button>`;

  // ── Empty state ─────────────────────────────────────────────────────────────
  if (!hasData && !actions.length) {
    el.innerHTML = `
      <div class="ws-kb-block" style="text-align:center;padding:24px 16px;">
        <div style="font-size:28px;margin-bottom:8px;"></div>
        <div style="font-size:13px;font-weight:700;color:var(--text1);margin-bottom:6px;">Keyword Research</div>
        <div style="font-size:11.5px;color:var(--text2);line-height:1.45;margin-bottom:16px;max-width:420px;margin-left:auto;margin-right:auto;">
          Site ke pages, headings aur content se seeds nikalkar keyword ideas generate karenge,
          Google / SerpAPI se ranking check karenge, competitors discover karenge, aur actionable growth actions denge.
        </div>
        <button class="btn-small btn-primary" id="kw-run-research" style="padding:8px 24px;font-weight:700;">Run Keyword Research</button>
        ${kd.lastFullResearch ? `<div style="font-size:10px;color:var(--text3);margin-top:10px;">Last research: ${new Date(kd.lastFullResearch).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</div>` : ''}
      </div>`;
    const btn = document.getElementById('kw-run-research');
    if (btn) btn.addEventListener('click', () => doRunResearch(site, btn));
    return;
  }

  // ── Filter & sort keywords ──────────────────────────────────────────────────
  const filtered = kws.filter(k => kwPrioFilter === 'all' || (k.priority || 'low') === kwPrioFilter);
  const sorted = [...filtered].sort((a, b) => {
    if (kwSortKey === 'rank') { const av = typeof a.currentRank === 'number' && a.currentRank > 0 ? a.currentRank : 999; const bv = typeof b.currentRank === 'number' && b.currentRank > 0 ? b.currentRank : 999; return av - bv; }
    if (kwSortKey === 'priority') return (prioOrder[b.priority || 'low'] || 0) - (prioOrder[a.priority || 'low'] || 0);
    return (b.volume || 0) - (a.volume || 0);
  });
  const prioCounts = { high: kws.filter(k => k.priority === 'high').length, medium: kws.filter(k => k.priority === 'medium').length, low: kws.filter(k => k.priority === 'low').length };
  const kwSource = kd.rankingSource || (kws[0] && kws[0].rankHistory && kws[0].rankHistory.length ? kws[0].rankHistory[kws[0].rankHistory.length - 1].source : null);

  // ── Keyword table rows ──────────────────────────────────────────────────────
  const kwRows = sorted.map((k, idx) => {
    const lastSrc = Array.isArray(k.rankHistory) && k.rankHistory.length ? k.rankHistory[k.rankHistory.length - 1].source : '';
    const promos = (Array.isArray(k.rankHistory) ? k.rankHistory.filter(r => r.source === 'gsc' || r.source === 'serpapi') : []).length > 0;
    const real = isReal(k);
    return `<tr style="border-bottom:1px solid #ffffff0d;">
      <td style="padding:7px 8px;font-weight:600;color:var(--text1);white-space:nowrap;">
        ${escHtml(k.keyword)}
        ${promos ? `<span style="font-size:8px;padding:1px 4px;border-radius:3px;background:var(--accent-soft);color:var(--accent-dim);margin-left:4px;">${escHtml(lastSrc)}</span>` : ''}
      </td>
      <td style="padding:7px 8px;text-align:right;color:var(--text2);">${real ? fmtVol(k.volume) : blankCell}</td>
      <td style="padding:7px 8px;text-align:center;">${real ? `<span class="seo-badge-tag ${compClass(k.competitionIndex)}" style="font-size:9px;">${compLabel(k.competitionIndex)}</span>` : blankCell}</td>
      <td style="padding:7px 8px;text-align:right;color:var(--text3);">${real && fmtCpc(k) !== '—' ? fmtCpc(k) : blankCell}</td>
      <td style="padding:7px 8px;text-align:center;">${fmtRank(k)}</td>
      <td style="padding:7px 8px;text-align:center;">${fmtTrend(k)}</td>
    </tr>`;
  }).join('');

  // ── Growth Actions rows ─────────────────────────────────────────────────────
  const filteredActions = actions.filter(a => kwPrioFilter === 'all' || (a.priority || 'low') === kwPrioFilter)
    .sort((a, b) => (prioOrder[b.priority || 'low'] || 0) - (prioOrder[a.priority || 'low'] || 0));
  const actionCards = filteredActions.map((a, idx) => {
    const sevCls = a.priority === 'high' ? 'sev-high' : a.priority === 'medium' ? 'sev-medium' : 'sev-low';
    return `
      <div class="seo-diag-card ${sevCls}" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            ${prioBadge(a.priority)}
            <span class="seo-badge-tag category">${escHtml(a.category || 'content')}</span>
            ${a.keyword ? `<span class="seo-badge-tag category">${escHtml(a.keyword)}</span>` : ''}
          </div>
          <span style="font-size:10px;color:var(--text3);font-weight:700;">#${idx + 1}</span>
        </div>
        <div class="md-content" style="font-size:13px;font-weight:700;color:var(--text1);line-height:1.45;margin-bottom:6px;">${renderTextContent(a.issue || a.keyword || '')}</div>
        <div style="background:rgba(52,211,153,0.06);border:1px solid rgba(52,211,153,0.18);border-radius:6px;padding:6px 8px;font-size:11px;color:#a7f3d0;line-height:1.4;">
          <strong style="color:var(--green);">Recommendation:</strong> ${escHtml(a.recommendation || '')}
        </div>
      </div>`;
  }).join('');

  // ── Competitor Gap rows ─────────────────────────────────────────────────────
  const gapRows = gaps.length ? gaps.slice(0, 10).map(g => `
    <div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid #ffffff0d;font-size:11px;">
      <span style="color:var(--text1);font-weight:600;min-width:110px;">${escHtml(g.keyword)}</span>
      <span style="color:${g.myCovered ? 'var(--green)' : '#f87171'};font-weight:600;min-width:50px;">You ${g.myCovered ? '✓' : '✗'}</span>
      <span style="color:${g.competitorsCovering > 0 ? 'var(--amber)' : 'var(--text3)'};min-width:50px;">${g.competitorsCovering || 0} comp${(g.competitorsCovering || 0) !== 1 ? 's' : ''}</span>
      <span style="font-size:10px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(g.note || '')}</span>
    </div>
  `).join('') : '';

  // ── Competitors panel ───────────────────────────────────────────────────────
  const compRows = comps.length ? comps.map(c => `
    <div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid #ffffff0d;">
      <span style="font-size:11px;font-weight:600;color:var(--text1);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(c.url)}">${escHtml(c.url)}</span>
      <span style="font-size:9px;padding:1px 5px;border-radius:3px;background:${c.source === 'user' ? 'rgba(var(--green-rgb),0.12)' : 'var(--accent-soft)'};color:${c.source === 'user' ? 'var(--green)' : 'var(--accent-dim)'};">${c.source === 'user' ? 'USER' : 'AUTO'}</span>
      ${c.title ? `<span style="font-size:10px;color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:120px;" title="${escHtml(c.title)}">${escHtml(c.title)}</span>` : ''}
      <button data-remove-url="${escHtml(c.url)}" style="background:none;border:none;color:#f87171;cursor:pointer;font-size:11px;padding:2px 4px;" title="Remove competitor">✕</button>
    </div>
  `).join('') : '<div style="font-size:11px;color:var(--text3);padding:8px 0;">No competitors tracked yet. Add URLs or auto-discover from niche.</div>';

  // ── Build full HTML ─────────────────────────────────────────────────────────
  const subPills = pill('sub', 'rankings', 'Rankings (' + kws.length + ')', kwSubTab === 'rankings') +
    pill('sub', 'actions', 'Growth Actions (' + actions.length + ')', kwSubTab === 'actions');
  const prioPills = pill('prio', 'all', 'All (' + kws.length + ')', kwPrioFilter === 'all') +
    pill('prio', 'high', 'High (' + prioCounts.high + ')', kwPrioFilter === 'high') +
    pill('prio', 'medium', 'Med (' + prioCounts.medium + ')', kwPrioFilter === 'medium') +
    pill('prio', 'low', 'Low (' + prioCounts.low + ')', kwPrioFilter === 'low');
  const sortPills = pill('sort', 'volume', 'Volume', kwSortKey === 'volume') +
    pill('sort', 'priority', 'Priority', kwSortKey === 'priority') +
    pill('sort', 'rank', 'Rank', kwSortKey === 'rank');

  el.innerHTML = `
    <div class="ws-kb-block" style="text-align:center;margin-bottom:12px;">
      <div style="font-size:13px;font-weight:700;color:var(--text1);">Keyword Research</div>
      ${score !== null ? `
        <div style="font-size:32px;font-weight:800;color:${seoScoreColor(score)};line-height:1.1;margin:6px 0;">${score}<span style="font-size:14px;">/100</span></div>
        <div style="font-size:10px;color:var(--text3);margin-bottom:6px;">Keyword Health Score${!hasRealMetrics ? ' (rankings only)' : ''}</div>
        ${seoSparkline(hist)}
      ` : ''}
      <div style="font-size:10px;color:var(--text3);margin-top:4px;">
        ${kd.lastFullResearch ? 'Last research: ' + new Date(kd.lastFullResearch).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''}
        ${kwSource ? ' · Source: ' + escHtml(kwSource) : ''}
        ${kd.lastRankingCheck ? ' · Ranks checked: ' + new Date(kd.lastRankingCheck).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : ''}
      </div>
      ${kd.meta && kd.meta.niche && kd.meta.niche.label ? `<div style="font-size:10px;color:var(--amber);margin-top:3px;">Detected niche: ${escHtml(kd.meta.niche.label)}</div>` : ''}
      ${hasData && !hasRealMetrics ? `<div style="font-size:10px;color:var(--amber);margin-top:4px;line-height:1.4;">Google Ads Keyword Planner connect nahi hai — Volume / Comp / CPC blank rakh rahe hain (kabhi estimate nahi). Rank real hai (SerpAPI).</div>` : ''}
      ${hasData && hasRealMetrics ? `<div style="font-size:10px;color:var(--green);margin-top:4px;">Live Google Ads metrics connected.</div>` : ''}
      ${kd.meta && kd.meta.gscVerification ? `<div style="font-size:10px;margin-top:4px;"><span style="color:${kd.meta.gscVerification.verified ? 'var(--green)' : '#fbbf24'};">GSC: ${kd.meta.gscVerification.verified ? 'Verified ✓' : escHtml(kd.meta.gscVerification.reason || 'not verified')}</span></div>` : ''}
    </div>

    <div style="display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap;">
      <button class="btn-small btn-primary" id="kw-run-research" style="font-weight:700;box-shadow:0 2px 10px rgba(var(--accent-rgb),0.35);">Run Research</button>
      <button class="btn-small" id="kw-refresh-ranks" style="font-weight:700;">↻ Refresh Rankings</button>
      <button class="btn-small" id="kw-manage-comp" style="font-weight:700;">Manage Competitors</button>
      <button class="btn-small" id="kw-verify-gsc" style="font-weight:700;">Verify GSC</button>
    </div>

    <div id="kw-comp-panel" style="${kwCompOpen ? '' : 'display:none;'}margin-bottom:12px;">
      <div class="ws-kb-block">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:11px;font-weight:700;color:var(--text1);">Competitors (${comps.length})</span>
        </div>
        <div style="margin-top:6px;">
          ${compRows}
        </div>
        <div style="display:flex;gap:6px;margin-top:8px;">
          <input id="kw-comp-input" placeholder="https://competitor.com" style="flex:1;padding:6px;border-radius:6px;background:#00000033;color:var(--text1);border:1px solid #ffffff22;font-size:11px;">
          <button class="btn-small" id="kw-comp-add" style="font-weight:700;">Add</button>
        </div>
        <button class="btn-small" id="kw-comp-discover" style="width:100%;margin-top:6px;font-weight:700;">Auto-discover from niche</button>
      </div>
    </div>

    <div class="seo-pill-group" style="margin-bottom:10px;">${subPills}</div>

    ${kwSubTab === 'rankings' ? `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
        <span style="font-size:10px;color:var(--text3);font-weight:600;min-width:55px;">Priority:</span>
        <div class="seo-pill-group" style="font-size:10px;">${prioPills}</div>
        <span style="font-size:10px;color:var(--text3);font-weight:600;margin-left:4px;">Sort:</span>
        <div class="seo-pill-group" style="font-size:10px;">${sortPills}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:11px;">
        <thead>
          <tr style="color:var(--text3);font-size:10px;text-transform:uppercase;letter-spacing:0.4px;border-bottom:1px solid #ffffff18;">
            <th style="text-align:left;padding:6px 8px;font-weight:600;">Keyword</th>
            <th style="text-align:right;padding:6px 8px;font-weight:600;">Volume</th>
            <th style="text-align:center;padding:6px 8px;font-weight:600;">Comp</th>
            <th style="text-align:right;padding:6px 8px;font-weight:600;">CPC</th>
            <th style="text-align:center;padding:6px 8px;font-weight:600;">Rank</th>
            <th style="text-align:center;padding:6px 8px;font-weight:600;">Trend</th>
          </tr>
        </thead>
        <tbody>
          ${kwRows.length ? kwRows : `<tr><td colspan="6" style="padding:16px;text-align:center;color:var(--text3);">No keywords match this filter.</td></tr>`}
        </tbody>
      </table>
    ` : `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
        <span style="font-size:10px;color:var(--text3);font-weight:600;min-width:55px;">Priority:</span>
        <div class="seo-pill-group" style="font-size:10px;">${prioPills}</div>
        <span style="flex:1;"></span>
        <button class="btn-small" id="kw-actions-copy" style="font-weight:700;">Copy</button>
        <button class="btn-small" id="kw-actions-pdf" style="font-weight:700;">PDF</button>
      </div>
      ${actionCards.length ? actionCards : `<div style="font-size:12px;color:var(--text3);padding:16px 0;text-align:center;">No growth actions for this filter. Run keyword research first!</div>`}
      ${gapRows ? `
        <div class="ws-kb-block" style="margin-top:12px;">
          <div class="ws-kb-label" style="font-size:11px;">Competitor Gap Analysis</div>
          ${gapRows}
          ${(kd.gapInsights) ? `<div style="font-size:11px;color:var(--text2);line-height:1.45;margin-top:8px;"><strong style="color:var(--text1);">LLM Insights:</strong> ${escHtml(typeof kd.gapInsights === 'string' ? kd.gapInsights : JSON.stringify(kd.gapInsights).slice(0,300))}</div>` : ''}
        </div>
      ` : ''}
    `}
  `;

  // ── Bind events ─────────────────────────────────────────────────────────────
  const rBtn = document.getElementById('kw-run-research');
  if (rBtn) rBtn.addEventListener('click', () => doRunResearch(site, rBtn));
  const rfBtn = document.getElementById('kw-refresh-ranks');
  if (rfBtn) rfBtn.addEventListener('click', () => doRefreshRankings(site, rfBtn));
  const mBtn = document.getElementById('kw-manage-comp');
  if (mBtn) mBtn.addEventListener('click', () => { kwCompOpen = !kwCompOpen; renderSeoKeywords(site); });
  const vBtn = document.getElementById('kw-verify-gsc');
  if (vBtn) vBtn.addEventListener('click', () => doVerifyGSC(site, vBtn));
  const axCopy = document.getElementById('kw-actions-copy');
  if (axCopy) axCopy.addEventListener('click', () => doExportKeywordActions(site, 'copy', axCopy));
  const axPdf = document.getElementById('kw-actions-pdf');
  if (axPdf) axPdf.addEventListener('click', () => doExportKeywordActions(site, 'pdf', axPdf));
  const cInp = document.getElementById('kw-comp-input');
  const cAdd = document.getElementById('kw-comp-add');
  if (cAdd && cInp) cAdd.addEventListener('click', () => {
    const v = cInp.value.trim();
    if (!v) return;
    const urls = comps.map(c => c.url).concat(v);
    cInp.value = '';
    doSaveCompetitors(site, urls, false, cAdd);
  });
  const cDisc = document.getElementById('kw-comp-discover');
  if (cDisc) cDisc.addEventListener('click', () => doSaveCompetitors(site, [], true, cDisc));
  el.querySelectorAll('[data-remove-url]').forEach(btn => btn.addEventListener('click', () => {
    const url = btn.dataset.removeUrl;
    doSaveCompetitors(site, comps.map(c => c.url).filter(u => u !== url), false, btn);
  }));
  el.querySelectorAll('.seo-pill').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.kind === 'sub') kwSubTab = btn.dataset.val;
    if (btn.dataset.kind === 'prio') kwPrioFilter = btn.dataset.val;
    if (btn.dataset.kind === 'sort') kwSortKey = btn.dataset.val;
    renderSeoKeywords(site);
  }));
}

function doSeoKwCacheUpdate(site, kd) {
  site.keywordData = kd;
  const idx = seoSitesCache.findIndex(x => String(x.id) === String(site.id));
  if (idx !== -1) seoSitesCache[idx] = site;
  currentSeoSite = site;
}

async function doRunResearch(site, btn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Researching keywords… (20-60s)';
  try {
    const { keywordData } = await apiFetch('/api/keywords/' + site.id + '/research', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    doSeoKwCacheUpdate(site, keywordData);
    renderSeoKeywords(site);
  } catch (err) {
    alert('Keyword research failed: ' + err.message);
  } finally { btn.disabled = false; btn.textContent = old; }
}

async function doRefreshRankings(site, btn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Checking rankings…';
  try {
    const { keywordData } = await apiFetch('/api/keywords/' + site.id + '/refresh-rankings', { method: 'POST' });
    if (keywordData) doSeoKwCacheUpdate(site, keywordData);
    renderSeoKeywords(site);
  } catch (err) {
    alert('Ranking refresh failed: ' + err.message);
  } finally { btn.disabled = false; btn.textContent = old; }
}

async function doVerifyGSC(site, btn) {
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Verifying…';
  try {
    const { verification } = await apiFetch('/api/keywords/' + site.id + '/verify-gsc', { method: 'POST' });
    const kd = site.keywordData || { meta: {} };
    doSeoKwCacheUpdate(site, { ...kd, meta: { ...(kd.meta || {}), gscVerification: verification } });
    renderSeoKeywords(site);
    alert(verification.verified
      ? 'GSC verified: ' + verification.message
      : 'GSC not verified: ' + (verification.message || verification.reason));
  } catch (err) {
    alert('GSC verification failed: ' + err.message);
  } finally { btn.disabled = false; btn.textContent = old; }
}

async function doSaveCompetitors(site, urls, discover, btn) {
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = discover ? 'Discovering…' : 'Saving…'; }
  try {
    const body = discover ? { discover: true } : { userProvidedUrls: urls };
    const res = await apiFetch('/api/keywords/' + site.id + '/competitors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    doSeoKwCacheUpdate(site, { ...(site.keywordData || {}), competitors: res.competitorsAll });
    renderSeoKeywords(site);
  } catch (err) {
    alert('Competitor update failed: ' + err.message);
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}

async function loadSeoChat(id) {
  const el = document.getElementById('seo-chat-messages');
  if (!el) return;
  try {
    const { messages } = await apiFetch('/api/seo/' + id + '/chat');
    renderWsChat(el, messages || [], 'seo');
  } catch (err) {
    el.innerHTML = `<div class="empty-msg">${escHtml(err.message)}</div>`;
  }
}

function kwExportData(site) {
  const kd = site.keywordData || {};
  const kws = Array.isArray(kd.keywords) ? kd.keywords : [];
  const acts = Array.isArray(kd.growthActions) ? kd.growthActions : [];
  const gaps = Array.isArray(kd.competitorGaps) ? kd.competitorGaps : [];
  return { kd, kws, acts, gaps };
}

function buildKeywordReportText(site, d) {
  const { kd, kws, acts, gaps } = d;
  const fmtTrend = (k) => {
    const rh = (Array.isArray(k.rankHistory) ? k.rankHistory : []).map(r => typeof r.position === 'number' && r.position > 0 ? r.position : null).filter(n => n !== null);
    if (!rh.length) return '—';
    if (rh.length === 1) return 'new';
    const now = rh[rh.length - 1], prev = rh[rh.length - 2];
    return now < prev ? '▲ ' + (prev - now) : now > prev ? '▼ ' + (now - prev) : 'hold';
  };
  const L = [];
  L.push('KEYWORD RESEARCH REPORT');
  L.push('Site: ' + (site.domain || site.url || ''));
  L.push('Niche: ' + ((kd.meta && kd.meta.niche && kd.meta.niche.label) || '—'));
  if (typeof kd.score === 'number') {
    const realMetrics = kws.some(k => k.source && k.source !== 'estimated' && typeof k.volume === 'number');
    L.push('Keyword Health Score: ' + kd.score + '/100' + (realMetrics ? '' : ' (rankings only)'));
  }
  L.push('Ranks checked: ' + (kd.lastRankingCheck ? new Date(kd.lastRankingCheck).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—'));
  if (kd.rankingSource) L.push('Ranking source: ' + kd.rankingSource);
  L.push('');
  L.push('GROWTH ACTIONS (' + acts.length + ')');
  if (!acts.length) L.push('No growth actions yet. Run keyword research first.');
  acts.forEach((a, i) => {
    L.push('[' + (i + 1) + '] ' + String(a.priority || 'low').toUpperCase() + ' · ' + String(a.category || 'content').toUpperCase() + ' · ' + (a.keyword || ''));
    L.push('  Issue: ' + (a.issue || ''));
    L.push('  Action: ' + (a.recommendation || ''));
  });
  L.push('');
  L.push('KEYWORD RANKINGS (' + kws.length + ')');
  kws.forEach(k => {
    L.push(String(k.keyword || '') + ' | rank: ' + (k.currentRank ? '#' + k.currentRank : '—') + ' | trend: ' + fmtTrend(k) + ' | priority: ' + String(k.priority || 'low'));
  });
  if (gaps.length) {
    L.push('');
    L.push('COMPETITOR GAPS (' + gaps.length + ')');
    gaps.forEach(g => {
      L.push((g.keyword || '') + ' | You ' + (g.myCovered ? '✓' : '✗') + ' | ' + (g.competitorsCovering || 0) + ' comps | ' + (g.note || ''));
    });
  }
  return L.join('\n');
}

async function doExportKeywordActions(site, mode, btn) {
  const d = kwExportData(site);
  if (!d.acts.length && !d.kws.length) { alert('No keyword data yet. Run research first.'); return; }
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = mode === 'copy' ? 'Copying…' : 'Preparing…'; }
  try {
    if (mode === 'copy') {
      const text = buildKeywordReportText(site, d);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        ta.remove();
      }
      if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { btn.textContent = old; }, 1500); }
      return;
    }
    const { kd, kws, acts, gaps } = d;
    const safeMetrics = (k) => k.source && k.source !== 'estimated' && typeof k.volume === 'number';
    const rankCell = (k) => typeof k.currentRank === 'number' && k.currentRank > 0 ? '#' + k.currentRank : '—';
    const trendCell = (k) => {
      const rh = (Array.isArray(k.rankHistory) ? k.rankHistory : []).map(r => typeof r.position === 'number' && r.position > 0 ? r.position : null).filter(n => n !== null);
      if (!rh.length) return '—';
      if (rh.length === 1) return 'new';
      const now = rh[rh.length - 1], prev = rh[rh.length - 2];
      return now < prev ? '▲ ' + (prev - now) : now > prev ? '▼ ' + (now - prev) : 'hold';
    };
    const actionRows = (acts.length ? acts : []).map((a, i) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #eee;vertical-align:top;width:120px;">${i + 1}<br><b>${String(a.priority || 'low').toUpperCase()}</b><br><span style="color:#7a7a7a;">${String(a.category || 'content').toUpperCase()}</span></td>
        <td style="padding:8px;border-bottom:1px solid #eee;vertical-align:top;width:180px;"><b>${escHtml(a.keyword || '')}</b></td>
        <td style="padding:8px;border-bottom:1px solid #eee;vertical-align:top;"><b>${escHtml(a.issue || '')}</b><br><span style="color:#333;">${escHtml(a.recommendation || '')}</span></td>
      </tr>`).join('');
    const kwRows = (kws.length ? kws : []).map(k => `
      <tr>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;"><b>${escHtml(k.keyword || '')}</b></td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${safeMetrics(k) ? k.volume.toLocaleString('en-IN') : '—'}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${safeMetrics(k) ? (k.competitionIndex < 0.33 ? 'LOW' : k.competitionIndex < 0.66 ? 'MEDIUM' : 'HIGH') : '—'}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${rankCell(k)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${trendCell(k)}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${String(k.priority || 'low').toUpperCase()}</td>
      </tr>`).join('');
    const gapRows = (gaps.length ? gaps : []).map(g => `
      <tr>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;"><b>${escHtml(g.keyword || '')}</b></td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${g.myCovered ? '✓' : '✗'}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:center;">${g.competitorsCovering || 0}</td>
        <td style="padding:6px 8px;border-bottom:1px solid #eee;color:#555;">${escHtml(g.note || '')}</td>
      </tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8">
      <title>Keyword Research: ${escHtml(site.domain || site.url || '')}</title>
      <style>
        body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;font-size:12px;margin:32px;}
        h1{font-size:18px;margin:0 0 4px;} h2{font-size:13px;text-transform:uppercase;color:#7a7a7a;margin:28px 0 8px;letter-spacing:0.5px;}
        table{width:100%;border-collapse:collapse;} th{text-align:left;padding:6px 8px;border-bottom:2px solid #333;font-size:11px;text-transform:uppercase;color:#555;}
        .meta{color:#555;margin-bottom:20px;line-height:1.5;}
      </style></head><body>
      <h1>Keyword Research Report</h1>
      <div class="meta">
        <div><b>Site:</b> ${escHtml(site.domain || site.url || '')}</div>
        <div><b>Niche:</b> ${escHtml((kd.meta && kd.meta.niche && kd.meta.niche.label) || '—')}</div>
        ${typeof kd.score === 'number' ? `<div><b>Keyword Health Score:</b> ${kd.score}/100</div>` : ''}
        <div><b>Ranks checked:</b> ${kd.lastRankingCheck ? new Date(kd.lastRankingCheck).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—'}${kd.rankingSource ? ' · source: ' + escHtml(kd.rankingSource) : ''}</div>
      </div>
      ${acts.length ? `<h2>Growth Actions (${acts.length})</h2><table><tr><th>#</th><th>Keyword</th><th>Issue &amp; Recommendation</th></tr>${actionRows}</table>` : '<h2>Growth Actions</h2><p>No growth actions yet — run keyword research first.</p>'}
      ${kws.length ? `<h2>Keyword Rankings (${kws.length})</h2><table><tr><th>Keyword</th><th>Volume</th><th>Comp</th><th>Rank</th><th>Trend</th><th>Priority</th></tr>${kwRows}</table>` : ''}
      ${gaps.length ? `<h2>Competitor Gaps (${gaps.length})</h2><table><tr><th>Keyword</th><th>You</th><th>Comps</th><th>Note</th></tr>${gapRows}</table>` : ''}
      <p style="color:#999;margin-top:28px;">Generated by Bob · ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
      </body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    f.srcdoc = html;
    document.body.appendChild(f);
    f.addEventListener('load', () => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} }, 80));
  } catch (err) {
    alert('Export failed: ' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}

async function sendSeoMessage() {
  const input = document.getElementById('seo-chat-input');
  const el = document.getElementById('seo-chat-messages');
  const text = (input.value || '').trim();
  if (!text || !el) return;
  input.value = '';
  input.style.height = 'auto';
  appendWsMsg(el, 'user', 'Nikhil', text);

  if (!currentSeoSite) {
    appendWsMsg(el, 'assistant', 'Bob', 'Website audit + chat setup ho raha hai…');
    try {
      const { site } = await apiFetch('/api/seo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: text }) });
      el.querySelector('.ws-msg.assistant:last-of-type')?.remove();
      seoSitesCache.unshift(site);
      renderSeoList();
      await selectSeo(site.id);
      appendWsMsg(el, 'assistant', 'Bob', `"${site.domain}" ka audit complete! Score: ${typeof site.lastScore === 'number' ? site.lastScore + '/100' : '—'} — right side panel me details milegi.`);
    } catch (err) {
      const last = el.querySelector('.ws-msg.assistant:last-of-type');
      if (last) last.innerHTML = wsMsgHTML('assistant', 'Bob', '' + err.message);
    }
  } else {
    appendWsMsg(el, 'assistant', 'Bob', 'Thinking…');
    try {
      const data = await apiFetch('/api/seo/' + currentSeoSite.id + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
      const last = el.querySelector('.ws-msg.assistant:last-of-type');
      if (last) last.remove();
      appendWsMsg(el, 'assistant', 'Bob', data.reply || '…');
    } catch (err) {
      const last = el.querySelector('.ws-msg.assistant:last-of-type');
      if (last) last.innerHTML = wsMsgHTML('assistant', 'Bob', '' + err.message);
    }
  }
  input.focus();
}

async function addSeoSiteFromInput() {
  const input = document.getElementById('seo-url-input');
  const addBtn = document.getElementById('seo-add-btn');
  const url = (input.value || '').trim();
  if (!url) return;
  input.disabled = true;
  if (addBtn) { addBtn.disabled = true; addBtn.textContent = ''; }
  try {
    const { site } = await apiFetch('/api/seo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
    seoSitesCache.unshift(site);
    renderSeoList();
    input.value = '';
    await selectSeo(site.id);
  } catch (err) {
    alert('Audit failed: ' + err.message);
  } finally {
    input.disabled = false;
    if (addBtn) { addBtn.disabled = false; addBtn.textContent = 'Audit'; }
  }
}

document.getElementById('seo-send-btn')?.addEventListener('click', sendSeoMessage);
document.getElementById('seo-add-btn')?.addEventListener('click', addSeoSiteFromInput);
document.getElementById('add-seo-btn-sidebar')?.addEventListener('click', () => document.getElementById('seo-url-input')?.focus());
document.getElementById('seo-url-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') addSeoSiteFromInput(); });
document.querySelectorAll('#seo-mobile-tabs .ws-tab-btn').forEach(btn => {
  btn.addEventListener('click', () => setWorkspaceTab('seo', btn.dataset.tab));
});
document.getElementById('seo-panel-toggle')?.addEventListener('click', () => {
  document.querySelector('#view-seo .hack-workspace')?.classList.toggle('list-collapsed');
});

// ═══════════════════════════════════════════════════════
// STALKING WORKSPACE
// ═══════════════════════════════════════════════════════

let stalkCache = [];
let currentStalk = null;
let stalkPollTimer = null;

async function loadStalking() {
  try {
    const { profiles } = await apiFetch('/api/stalking');
    stalkCache = profiles || [];
    renderStalkList();

    // If currently selected profile updated in background, refresh card & chat header
    if (currentStalk) {
      const updated = stalkCache.find(x => String(x.id) === String(currentStalk.id));
      if (updated) {
        currentStalk = updated;
        renderProfileCard(updated);
        updateStalkHeader(updated);
      }
    }

    // Auto-poll if any profile is currently in 'researching' status (only when view & tab are visible)
    const hasResearching = stalkCache.some(p => p.status === 'researching');
    if (hasResearching && document.getElementById('view-stalking')?.classList.contains('active')) {
      if (stalkPollTimer) clearTimeout(stalkPollTimer);
      stalkPollTimer = setTimeout(() => {
        stalkPollTimer = null;
        if (document.visibilityState === 'hidden') return;
        loadStalking();
      }, 5000);
    } else if (stalkPollTimer) {
      clearTimeout(stalkPollTimer);
      stalkPollTimer = null;
    }
  } catch (err) { console.error('loadStalking error:', err); }
}

function updateStalkHeader(prof) {
  const header = document.getElementById('stalk-chat-header');
  if (!header) return;
  if (!prof) {
    header.innerHTML = `<span>Select a profile to open its private chat</span>`;
    return;
  }
  header.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;width:100%;">
      <div>
        <strong style="font-size:15px;color:var(--text-main);">${escHtml(prof.name)}</strong>
        <span class="status-badge ${prof.status === 'ready' ? 'green' : (prof.status === 'researching' ? 'amber' : 'grey')}" style="margin-left:8px;font-size:11px;padding:2px 6px;border-radius:4px;">${prof.status}</span>
      </div>
      ${(() => {
        if (!prof.link) return '';
        const candidate = /^https?:\/\//i.test(prof.link) ? prof.link : (/^[a-z][a-z0-9+.-]*:/i.test(prof.link) ? prof.link : 'https://' + prof.link);
        const safeHref = sanitizeHref(candidate);
        return safeHref !== '#' ? `<a href="${escHtml(safeHref)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:var(--accent-blue);text-decoration:none;display:inline-flex;align-items:center;gap:4px;"><span>Open Source</span></a>` : '';
      })()}
    </div>`;
}

function renderStalkList() {
  const tabCountEl = document.getElementById('stalk-tab-count');
  if (tabCountEl) tabCountEl.textContent = stalkCache.length;
  const list = document.getElementById('stalk-list');
  if (!stalkCache.length) { list.innerHTML = '<div class="empty-msg">No profiles yet. Click ＋ to add one.</div>'; return; }
  list.innerHTML = stalkCache.map(p => `
    <div class="ws-item${currentStalk?.id === p.id ? ' selected' : ''}" data-id="${p.id}">
      <div class="ws-item-row">
        <span class="status-dot ${p.status === 'ready' ? 'green' : (p.status === 'researching' ? 'amber' : 'grey')}"></span>
        <span class="ws-item-title">${escHtml(p.name)}</span>
      </div>
      <div class="ws-item-sub">${escHtml(p.link || 'No URL')} · ${p.status}</div>
      <div class="ws-item-actions">
        ${p.status !== 'researching' ? `<button class="ws-re-research" data-id="${p.id}">Re-Research</button>` : '<span class="ws-researching">researching…</span>'}
        <button class="ws-del" data-id="${p.id}" title="Delete"></button>
      </div>
    </div>`).join('');

  list.querySelectorAll('.ws-item').forEach(el => el.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    selectStalk(el.dataset.id);
  }));

  list.querySelectorAll('.ws-del').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirm('Delete this profile?')) return;
    await apiFetch(`/api/stalking/${btn.dataset.id}`, { method: 'DELETE' });
    if (currentStalk?.id === btn.dataset.id) { currentStalk = null; resetStalkChat(); }
    await loadStalking();
  }));

  list.querySelectorAll('.ws-re-research').forEach(btn => btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Researching…';
    const p = stalkCache.find(x => String(x.id) === String(btn.dataset.id));
    if (p) p.status = 'researching';
    if (currentStalk && String(currentStalk.id) === String(btn.dataset.id)) {
      currentStalk.status = 'researching';
      updateStalkHeader(currentStalk);
    }
    try {
      const res = await apiFetch(`/api/stalking/${btn.dataset.id}/research`, { method: 'POST' });
      if (res?.profile) {
        const idx = stalkCache.findIndex(x => String(x.id) === String(btn.dataset.id));
        if (idx !== -1) stalkCache[idx] = res.profile;
        if (currentStalk && String(currentStalk.id) === String(btn.dataset.id)) {
          currentStalk = res.profile;
          renderProfileCard(res.profile);
          updateStalkHeader(res.profile);
        }
        renderStalkList();
      } else {
        await loadStalking();
      }
    } catch (err) {
      alert('Re-research error: ' + err.message);
      await loadStalking();
    }
  }));
}

async function selectStalk(id) {
  const p = stalkCache.find(x => String(x.id) === String(id)) || null;
  currentStalk = p;
  renderStalkList();
  if (!p) return;

  // On mobile/tablet screens, auto switch to chat tab if currently on list
  if (window.innerWidth <= 1024) {
    const ws = document.querySelector('#view-stalking .hack-workspace');
    if (ws && ws.dataset.activeTab === 'list') {
      setWorkspaceTab('stalking', 'chat');
    }
  }

  updateStalkHeader(p);
  try {
    const { profile } = await apiFetch(`/api/stalking/${id}`);
    const prof = profile || p;
    currentStalk = prof;
    updateStalkHeader(prof);
    renderProfileCard(prof);
    document.getElementById('stalk-chat-input').disabled = false;
    document.getElementById('stalk-chat-input').placeholder = `${prof.name} ke baare me kuch pucho…`;
    document.getElementById('stalk-send-btn').disabled = false;
    const { messages } = await apiFetch(`/api/stalking/${id}/chat`);
    renderWsChat(document.getElementById('stalk-chat-messages'), messages, 'stalk');
  } catch (err) {
    document.getElementById('stalk-chat-messages').innerHTML = `<div class="empty-msg">${escHtml(err.message)}</div>`;
  }
}

function resetStalkChat() {
  updateStalkHeader(null);
  document.getElementById('stalk-profile-card').innerHTML = '<div class="empty-msg">Kisi person ka naam + LinkedIn/GitHub URL do ya left me se select karo.</div>';
  document.getElementById('stalk-chat-messages').innerHTML = '<div class="empty-msg">Left list me se koi person select karo ya naya add karo.</div>';
  document.getElementById('stalk-chat-input').disabled = false;
  document.getElementById('stalk-chat-input').placeholder = 'Person ka naam aur LinkedIn/GitHub URL do, ya left me se select karo…';
  document.getElementById('stalk-send-btn').disabled = false;
}

function getLinkInfo(urlStr) {
  const url = String(urlStr || '').toLowerCase();
  if (url.includes('github.com')) return { icon: '', label: 'GitHub Profile' };
  if (url.includes('linkedin.com')) return { icon: '', label: 'LinkedIn Profile' };
  if (url.includes('leetcode.com')) return { icon: '', label: 'LeetCode' };
  if (url.includes('codechef.com')) return { icon: '', label: 'CodeChef' };
  if (url.includes('codeforces.com')) return { icon: '', label: 'Codeforces' };
  if (url.includes('hackerrank.com')) return { icon: '', label: 'HackerRank' };
  if (url.includes('kaggle.com')) return { icon: '', label: 'Kaggle' };
  if (url.includes('twitter.com') || url.includes('x.com')) return { icon: '', label: 'X / Twitter' };
  if (url.includes('instagram.com')) return { icon: '', label: 'Instagram' };
  if (url.includes('medium.com')) return { icon: '', label: 'Medium' };
  if (url.includes('dev.to')) return { icon: '', label: 'DEV.to' };
  if (url.includes('hashnode.')) return { icon: '', label: 'Hashnode' };
  if (url.includes('producthunt.com')) return { icon: '', label: 'ProductHunt' };
  if (url.includes('youtube.com')) return { icon: '', label: 'YouTube' };
  if (url.includes('vercel.app') || url.includes('netlify.app') || url.includes('.pages.dev') || url.includes('.web.app')) return { icon: '', label: 'Live Deployed App' };
  try { return { icon: '', label: new URL(urlStr).hostname.replace(/^www\./, '') }; } catch(e) { return { icon: '', label: urlStr }; }
}

function renderProfileCard(p) {
  const d = p.profileData || {};
  const el = document.getElementById('stalk-profile-card');
  const primaryLinks = new Set((d.links || []).map(l => l.toLowerCase()));
  const ghNavPattern = /^https?:\/\/github\.com\/(resources|customer-stories|events|whitepapers|trust-center|partners|open-source|trending|sponsors|readme|features|security|pricing|marketplace|about|contact|explore|blog|docs|why-github|solutions|enterprise|team|collections|topics|changelog|releases|discussions|codespaces|copilot|actions|packages|skills|issues|pulls|notifications|showcases|guides|new|organizations|settings)(\/|$)/i;

  const discovered = (d.discoveredLinks || []).filter(l => {
    const url = String(l.url || '').toLowerCase();
    if (primaryLinks.has(url)) return false;
    if (ghNavPattern.test(l.url)) return false;
    return true;
  });

  const verifiedProfiles = [];
  const deployedDemos = [];
  const otherDiscovered = [];

  discovered.forEach(l => {
    const info = getLinkInfo(l.url);
    if (info.icon === '') {
      deployedDemos.push({ ...l, info });
    } else if (['','','','','','','','','','','',''].includes(info.icon)) {
      verifiedProfiles.push({ ...l, info });
    } else {
      otherDiscovered.push({ ...l, info });
    }
  });
  
  const codingRows = [];
  const cs = d.codingStats || {};
  if (cs.leetcode) codingRows.push(`LeetCode (@${cs.leetcode.username}): ${cs.leetcode.solvedTotal} solved (Rank: ${cs.leetcode.ranking})`);
  if (cs.codeforces) codingRows.push(`Codeforces (@${cs.codeforces.handle || cs.codeforces.username}): ${cs.codeforces.rating || 'N/A'} (${cs.codeforces.rank || 'unrated'})`);
  if (cs.hackerrank) codingRows.push(`HackerRank (@${cs.hackerrank.username}): ${cs.hackerrank.badgesCount ?? cs.hackerrank.badges?.length ?? 0} badges`);
  if (cs.devto) codingRows.push(`DEV.to (@${cs.devto.username}): ${cs.devto.articlesCount ?? 0} articles`);

  el.innerHTML = `
    <div class="profile-card">
      <div class="profile-head">
        <div class="profile-avatar">${escHtml((p.name || '?')[0].toUpperCase())}</div>
        <div>
          <div class="profile-name">${escHtml(p.name)}</div>
          <div class="profile-headline">${escHtml((d.headline && d.headline !== 'Unknown' && d.headline !== p.name) ? d.headline : '')}</div>
          <div class="profile-meta">${escHtml(d.location && d.location.toLowerCase() !== 'unknown' ? d.location : '')}</div>
        </div>
      </div>
      ${p.status === 'error' && p.error ? `<div class="profile-sec" style="border-color:rgba(239,68,68,0.4);background:rgba(239,68,68,0.08);padding:8px 10px;border-radius:6px;font-size:12px;color:#fca5a5;">${escHtml(p.error)}</div>` : ''}
      ${d.bio ? `<div class="profile-sec"><div class="profile-sec-title">Bio</div><div>${escHtml(d.bio)}</div></div>` : ''}
      ${codingRows.length ? `<div class="profile-sec"><div class="profile-sec-title">Coding Platform Stats</div><div>${codingRows.map(r => `<div class="profile-bullet">${escHtml(r)}</div>`).join('')}</div></div>` : ''}
      ${(d.certifications || []).length ? `<div class="profile-sec"><div class="profile-sec-title">Certifications, Badges & Achievements (${d.certifications.length})</div><div>${d.certifications.map(c => `<div class="profile-bullet">${escHtml(c)}</div>`).join('')}</div></div>` : ''}
      ${(d.tech || []).length ? `<div class="profile-sec"><div class="profile-sec-title">Tech Stack</div><div class="tech-chips">${d.tech.map(t => `<span class="tech-chip">${escHtml(t)}</span>`).join('')}</div></div>` : ''}
      ${(d.summary || []).length ? `<div class="profile-sec"><div class="profile-sec-title">Deep-Dive Insights</div><div>${d.summary.map(s => `<div class="profile-bullet">• ${escHtml(s)}</div>`).join('')}</div></div>` : ''}
      ${(d.links || []).length ? `<div class="profile-sec"><div class="profile-sec-title">Primary Profile Link</div><div class="profile-links" style="display:flex;flex-direction:column;gap:5px;">${d.links.map(l => {
        const info = getLinkInfo(l);
        return `<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:14px;">${info.icon}</span><a href="${escHtml(sanitizeHref(l))}" target="_blank" rel="noopener noreferrer" style="font-size:12px;word-break:break-all;"><strong>${escHtml(info.label)}</strong> — ${escHtml(l)}</a></div>`;
      }).join('')}</div></div>` : ''}
      ${verifiedProfiles.length ? `
        <div class="profile-sec">
          <div class="profile-sec-title">Verified Profiles (${verifiedProfiles.length})</div>
          <div class="profile-links" style="display:flex;flex-direction:column;gap:5px;max-height:160px;overflow-y:auto;">
            ${verifiedProfiles.map(l => `<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:14px;">${l.info.icon}</span><a href="${escHtml(sanitizeHref(l.url))}" target="_blank" rel="noopener noreferrer" style="font-size:12px;word-break:break-all;"><strong>${escHtml(l.info.label)}</strong> — ${escHtml(l.url)}</a></div>`).join('')}
          </div>
        </div>` : ''}
      ${deployedDemos.length ? `
        <div class="profile-sec">
          <div class="profile-sec-title">Deployed Live Demos (${deployedDemos.length})</div>
          <div class="profile-links" style="display:flex;flex-direction:column;gap:5px;">
            ${deployedDemos.map(l => `<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:14px;"></span><a href="${escHtml(sanitizeHref(l.url))}" target="_blank" rel="noopener noreferrer" style="font-size:12px;word-break:break-all;"><strong>${escHtml(l.label || l.url)}</strong></a></div>`).join('')}
          </div>
        </div>` : ''}
      ${otherDiscovered.length ? `
        <div class="profile-sec">
          <div class="profile-sec-title">Discovered Links Network (${otherDiscovered.length})</div>
          <div class="profile-links" style="display:flex;flex-direction:column;gap:4px;max-height:140px;overflow-y:auto;">
            ${otherDiscovered.map(l => `<a href="${escHtml(sanitizeHref(l.url))}" target="_blank" rel="noopener noreferrer" title="${escHtml(l.url)}">${escHtml(l.label || l.url)} <span style="color:var(--text3);font-size:11px;">(${escHtml(l.source || 'web')})</span></a>`).join('')}
          </div>
        </div>` : ''}
      ${(d.githubRepos || []).length ? `
        <div class="profile-sec">
          <div class="profile-sec-title">GitHub Repositories (${d.githubRepos.length})</div>
          <div style="display:flex;flex-direction:column;gap:4px;max-height:160px;overflow-y:auto;">
            ${d.githubRepos.map(r => `
              <div class="repo-row" style="display:flex;align-items:center;justify-content:space-between;background:rgba(255,255,255,0.03);padding:4px 8px;border-radius:4px;">
                <a href="${escHtml(sanitizeHref(r.url || `https://github.com/${r.name}`))}" target="_blank" rel="noopener noreferrer" style="font-weight:600;font-size:12px;color:var(--accent-blue);text-decoration:none;">${escHtml(r.name)}</a>
                <span class="repo-stars" style="font-size:11px;color:var(--text-sub);">${r.stars}</span>
              </div>`).join('')}
          </div>
        </div>` : ''}
      <div class="profile-foot" style="margin-top:12px;font-size:11px;color:var(--text-sub);">Last researched: ${d.lastResearchAt ? new Date(d.lastResearchAt).toLocaleString('en-IN') : 'never'}</div>
    </div>`;
}

document.getElementById('stalk-send-btn').addEventListener('click', sendStalkMessage);
attachAutoResizeTextarea('stalk-chat-input', sendStalkMessage);

async function sendStalkMessage() {
  const input = document.getElementById('stalk-chat-input');
  let text = input.value.trim();
  const fileToUpload = pendingStalkFile || pendingStalkPasteImage;
  if (!text && !fileToUpload) return;

  if (fileToUpload) {
    const uploadedRecord = await uploadFileRecord(fileToUpload);
    if (uploadedRecord) {
      const fileName = uploadedRecord.originalName || fileToUpload.name || 'file';
      const fileUrl = uploadedRecord.url || '';
      const extracted = uploadedRecord.extractedText ? `\n\n[File Content: ${uploadedRecord.extractedText.slice(0, 3000)}]` : '';
      text = text ? `Attached File: ${fileName} (${fileUrl})\n${text}${extracted}` : `Attached File: ${fileName} (${fileUrl})${extracted}`;
    }
    clearPendingStalkFile();
    clearPastedStalkImage();
  }

  input.value = ''; input.style.height = 'auto'; input.disabled = true;
  const el = document.getElementById('stalk-chat-messages');
  appendWsMsg(el, 'user', 'Nikhil', text);

  if (!currentStalk) {
    // No profile selected → treat as "add new person" via description
    const loadingMsg = document.createElement('div');
    loadingMsg.className = 'ws-msg assistant';
    loadingMsg.innerHTML = '<div class="ws-msg-role">Bob</div><div class="ws-msg-text">Deep-dive research chal raha hai (GitHub, search & profile card build ho rahi hai)…</div>';
    el.appendChild(loadingMsg); el.scrollTop = el.scrollHeight;
    try {
      const urlMatch = text.match(/(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/i);
      const link = urlMatch ? urlMatch[0] : '';
      const rawName = text.replace(link || '', '').replace(/[\-–:|,]/g, ' ').trim().split('\n')[0].substring(0, 60);
      const { profile } = await apiFetch('/api/stalking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: rawName, link, notes: text }) });
      el.removeChild(loadingMsg);
      await loadStalking();
      await selectStalk(String(profile.id));
      appendWsMsg(el, 'assistant', 'Bob', profile.status === 'ready'
        ? `"${profile.name}" ki deep-dive research complete ho gayi! Right panel me report dekho — ab tum iske baare me kuch bhi puch sakte ho.`
        : `"${profile.name}" profile add hui hai (status: ${profile.status}). Re-Research button se retry kar sakte ho.`);
    } catch (err) {
      try { el.removeChild(loadingMsg); } catch(_) {}
      appendWsMsg(el, 'assistant', 'Bob', '' + err.message + '\n\nTip: Name aur LinkedIn/GitHub URL dena zaroori hai, jaise: "Rahul Sharma - https://linkedin.com/in/rahul"');
    }
    input.disabled = false; input.focus();
    return;
  }

  // Profile selected → normal workspace chat
  try {
    const data = await apiFetch(`/api/stalking/${currentStalk.id}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
    appendWsMsg(el, 'assistant', 'Bob', data.reply);

    if (data.action === 'data_updated' && data.updatedProfile) {
      currentStalk = data.updatedProfile;
      const idx = stalkCache.findIndex(x => String(x.id) === String(currentStalk.id));
      if (idx !== -1) stalkCache[idx] = currentStalk;
      renderProfileCard(currentStalk);
      renderStalkList();
    } else if (data.action === 'studying') {
      setTimeout(async () => {
        if (currentStalk) {
          const { profile } = await apiFetch(`/api/stalking/${currentStalk.id}`);
          if (profile) {
            currentStalk = profile;
            renderProfileCard(currentStalk);
            renderStalkList();
          }
        }
      }, 8000);
    }
  } catch (err) { appendWsMsg(el, 'assistant', 'Bob', '' + err.message); }
  input.disabled = false; input.focus();
}

function openAddStalkModal() {
  openModal('Add Person to Research', `
    <div class="modal-form">
      <label>Name / Username *<input id="sk-name" type="text" placeholder="e.g. Rahul Sharma or @rahul" /></label>
      <label>LinkedIn / GitHub / Site Link<input id="sk-link" type="url" placeholder="https://linkedin.com/in/... or https://github.com/..." /></label>
      <label>Notes / Context<textarea id="sk-notes" rows="3" placeholder="Pehle se kya pata hai, ya kis topic pe deep-dive karwani hai..."></textarea></label>
      <button id="sk-save" class="btn-primary" style="width:100%;">Start Deep-Dive Research</button>
    </div>`);
  const saveBtn = document.getElementById('sk-save');
  saveBtn.addEventListener('click', async () => {
    const name = document.getElementById('sk-name').value.trim();
    const link = document.getElementById('sk-link').value.trim();
    if (!name && !link) { alert('Provide a name or link to stalk.'); return; }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Researching profile…';
    try {
      const { profile } = await apiFetch('/api/stalking', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, link, notes: document.getElementById('sk-notes').value.trim() }) });
      closeModal();
      await loadStalking();
      if (profile && profile.id) {
        await selectStalk(String(profile.id));
      }
    } catch (err) {
      alert(err.message);
      saveBtn.disabled = false;
      saveBtn.textContent = 'Start Deep-Dive Research';
    }
  });
}

document.getElementById('add-stalk-btn')?.addEventListener('click', openAddStalkModal);
document.getElementById('add-stalk-btn-sidebar')?.addEventListener('click', openAddStalkModal);

// ═══════════════════════════════════════════════════════
// ROUTINES ENGINE
// ═══════════════════════════════════════════════════════

async function loadRoutines() {
  const grid = document.getElementById('routines-grid');
  try {
    const [routRes, pulseRes] = await Promise.allSettled([
      apiFetch('/api/routines'),
      apiFetch('/api/live/pulse')
    ]);

    const routines = (routRes.status === 'fulfilled' && routRes.value.routines) || [];
    const pulseData = (pulseRes.status === 'fulfilled' && pulseRes.value) || {};
    const discMeta = pulseData.meta || {};

    const isPaused = discMeta.enabled === false;
    let nextScanStr = 'Ready';
    if (discMeta.nextRunAt) {
      const diffMs = discMeta.nextRunAt - Date.now();
      if (diffMs > 0) {
        const days = Math.floor(diffMs / (3600000 * 24));
        const hours = Math.floor((diffMs % (3600000 * 24)) / 3600000);
        nextScanStr = days > 0 ? `in ${days}d ${hours}h` : `in ${hours}h`;
      }
    }

    const radarAckCard = `
      <div class="routine-item" style="border: 1px solid rgba(var(--accent-rgb), 0.35); background: rgba(var(--accent-rgb), 0.06); grid-column: 1 / -1; margin-bottom: 12px;">
        <div class="routine-head">
          <span class="routine-title" style="color: var(--accent-dim);">Hackathon Discovery Engine - Autonomous 4-Day Cycle</span>
          <span class="routine-ws" style="background: var(--accent-soft); color: var(--accent-dim);">AUTONOMOUS CYCLE</span>
        </div>
        <div class="routine-prompt" style="color: var(--text2);">
          Ye schedule Bob backend me autonomously active rehta hai. Har 4 din ke gap me Devpost, Unstop aur Devfolio se naye CSE hackathons automatically scan karke radar me populate karta hai.
        </div>
        <div class="routine-meta" style="color: var(--text2); font-weight: 600;">
          Status: <span style="color: ${isPaused ? 'var(--amber)' : 'var(--green)'};">${isPaused ? 'PAUSED' : 'ACTIVE (Running every 4 days)'}</span> · Next Auto-Scan: <span style="color: var(--amber);">${nextScanStr}</span>
        </div>
        <div style="font-size: 11px; color: var(--text3); margin-top: 6px;">
Tip: Iska "Run Now", "Pause/Resume" aur discovery management seedha <strong>Hackathon Radar</strong> card ke andar se operate hota hai.
        </div>
      </div>
    `;

    if (!routines.length) {
      grid.innerHTML = radarAckCard + '<div class="empty-msg">No custom user routines yet. Ek routine banao — Bob khud prompt karega aur workspace me output dega.</div>';
      return;
    }

    grid.innerHTML = radarAckCard + routines.map(r => `
      <div class="routine-item ${r.active ? '' : 'routine-off'}">
        <div class="routine-head">
          <span class="routine-title">${escHtml(r.title)}</span>
          <span class="routine-ws">${escHtml(r.workspace || 'custom')}</span>
        </div>
        <div class="routine-prompt">${escHtml(r.prompt)}</div>
        <div class="routine-meta">every ${r.intervalHours}h · next ${r.nextRunAt ? new Date(r.nextRunAt).toLocaleString() : '—'}</div>
        <div class="routine-actions">
          <button class="btn-small" data-act="run" data-id="${r.id}">Run Now</button>
          <button class="btn-small" data-act="toggle" data-id="${r.id}">${r.active ? 'Pause' : 'Activate'}</button>
          <button class="btn-small" data-act="del" data-id="${r.id}" style="background:rgba(var(--red-rgb),0.15);color:var(--red);">Delete</button>
        </div>
      </div>`).join('');

    grid.querySelectorAll('[data-act]').forEach(btn => btn.addEventListener('click', async () => {
      const { act, id } = btn.dataset;
      try {
        if (act === 'run') { btn.textContent = '…'; await apiFetch(`/api/routines/${id}/run`, { method: 'POST' }); }
        if (act === 'toggle') { const r = routines.find(x => String(x.id) === String(id)); if (!r) return; await apiFetch(`/api/routines/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !r.active }) }); }
        if (act === 'del') { if (!confirm('Delete routine?')) return; await apiFetch(`/api/routines/${id}`, { method: 'DELETE' }); }
        await loadRoutines();
      } catch (err) { alert(err.message); }
    }));
  } catch (err) { grid.innerHTML = `<div class="empty-msg">Error: ${escHtml(err.message)}</div>`; }
}

document.getElementById('add-routine-btn').addEventListener('click', () => {
  openModal('New Routine', `
    <div class="modal-form">
      <label>Title *<input id="rt-title" type="text" placeholder="Hackathon Status Review" /></label>
      <label>Prompt (Bob khud ye krega) *<textarea id="rt-prompt" rows="4" placeholder="Kya progress hua, kya next step hai…"></textarea></label>
      <div class="modal-row">
        <label>Interval (hours)<input id="rt-interval" type="number" value="72" min="1" /></label>
        <label>Workspace
          <select id="rt-ws">
            <option value="hackathon">Hackathons</option>
            <option value="stalking">Deep Research</option>
            <option value="market">Market</option>
            <option value="habit">Habit</option>
            <option value="bob">Bob</option>
            <option value="custom">Custom</option>
          </select>
        </label>
      </div>
      <button id="rt-save" class="btn-primary" style="width:100%;">Create Routine</button>
    </div>`);
  document.getElementById('rt-save').addEventListener('click', async () => {
    const title = document.getElementById('rt-title').value.trim();
    const prompt = document.getElementById('rt-prompt').value.trim();
    if (!title || !prompt) { alert('Title and prompt required'); return; }
    try {
      await apiFetch('/api/routines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, prompt, intervalHours: parseInt(document.getElementById('rt-interval').value) || 72, workspace: document.getElementById('rt-ws').value }) });
      closeModal();
      await loadRoutines();
    } catch (err) { alert(err.message); }
  });
});

// ═══════════════════════════════════════════════════════
// HACKATHON RADAR (Live Pulse Hub)
// ═══════════════════════════════════════════════════════

let liveDiscoveryCache = [];
let liveDiscoveryMeta = {};

async function loadLive() {
  const body = document.getElementById('live-body');
  body.innerHTML = '<div class="empty-msg">Scanning Hackathon Radar…</div>';

  try {
    const data = await apiFetch('/api/live/pulse');
    liveDiscoveryCache = data.hackathons || [];
    liveDiscoveryMeta = data.meta || {};

    const toggleBtn = document.getElementById('live-toggle-btn');
    if (toggleBtn) {
      const isPaused = liveDiscoveryMeta.enabled === false;
      toggleBtn.textContent = isPaused ? 'Resume Auto-Scan' : 'Pause Auto-Scan';
      toggleBtn.style.background = isPaused ? 'rgba(74, 222, 128, 0.15)' : 'rgba(245, 158, 11, 0.15)';
      toggleBtn.style.color = isPaused ? '#4ade80' : '#f59e0b';
      toggleBtn.style.border = isPaused ? '1px solid #4ade80' : '1px solid #f59e0b';
    }

    renderLiveRadar();
  } catch (err) {
    body.innerHTML = `<div class="empty-msg">Radar fetch failed: ${escHtml(err.message)}</div>`;
  }
}

function renderLiveRadar() {
  const body = document.getElementById('live-body');
  const isPaused = liveDiscoveryMeta.enabled === false;
  const nextRunAt = liveDiscoveryMeta.nextRunAt || 0;
  
  function getCountdownText(ts) {
    if (!ts || isPaused) return isPaused ? 'Paused' : 'Ready to scan';
    const diff = ts - Date.now();
    if (diff <= 0) return 'Due for auto-scan now';
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (days > 0) return `Next auto-scan in ${days}d ${hours}h`;
    return `Next auto-scan in ${hours}h ${mins}m`;
  }

  const countdownStr = getCountdownText(nextRunAt);

  // Dynamic Hero Control Bar visible inside page body
  const heroBarHtml = `
    <div style="background: var(--surface); border: 1px solid var(--border); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04); border-radius: 12px; padding: 14px 18px; margin-bottom: 20px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
      <div>
        <div style="font-weight: 800; font-size: 15px; color: var(--text); display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
          <span>Autonomous Crawler Radar</span>
          <span style="font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 10px; background: ${isPaused ? 'rgba(var(--amber-rgb), 0.14)' : 'rgba(var(--green-rgb), 0.14)'}; color: ${isPaused ? 'var(--amber)' : 'var(--green)'};">
            ${isPaused ? 'PAUSED' : 'ACTIVE (4-Day Auto Cycle)'}
          </span>
          <span id="live-countdown-badge" style="font-size: 11px; font-weight: 700; padding: 2px 9px; border-radius: 10px; background: var(--accent-soft); color: var(--accent-dim); border: 1px solid rgba(var(--accent-rgb), 0.35);">
            ${countdownStr}
          </span>
        </div>
        <div style="font-size: 12px; color: var(--text2); margin-top: 4px;">
          Scrapes real CSE hackathons from <strong>Devpost</strong>, <strong>Unstop</strong> & <strong>Devfolio</strong> with permanent link de-duplication (no repeated hackathons).
        </div>
      </div>
      <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
        <button id="live-hero-to-ws" class="btn-small btn-secondary" title="Switch to Tracked Hackathons Workspace">My Hackathons</button>
        <button id="live-hero-toggle" class="btn-small" style="background: ${isPaused ? 'rgba(var(--green-rgb), 0.14)' : 'rgba(var(--amber-rgb), 0.14)'}; color: ${isPaused ? 'var(--green)' : 'var(--amber)'}; border: 1px solid ${isPaused ? 'rgba(var(--green-rgb), 0.45)' : 'rgba(var(--amber-rgb), 0.45)'};">
          ${isPaused ? 'Resume Auto-Scan' : 'Pause'}
        </button>
        <button id="live-hero-scan" class="btn-small btn-primary" style="font-weight: 700;">
Scan Now
        </button>
      </div>
    </div>
  `;

  if (!liveDiscoveryCache.length) {
    body.innerHTML = `
      <div style="max-width:800px; margin:0 auto;">
        ${heroBarHtml}
        <div class="empty-msg" style="padding: 50px 20px; text-align: center; background: var(--surface); border: 1px dashed var(--border2); border-radius: 16px;">
          <div style="font-size: 40px; margin-bottom: 12px;"></div>
          <div style="font-weight: 800; font-size: 18px; color: var(--text);">No Hackathons in Discovery Radar</div>
          <div style="font-size: 13px; color: var(--text2); max-width: 460px; margin: 8px auto 20px; line-height: 1.5;">
            Bob automatically crawls Devpost, Unstop and Devfolio every 4 days. Click below to trigger an immediate live scan right now!
          </div>
          <button id="live-empty-scan-btn" class="btn-primary" style="padding: 10px 24px; font-size: 14px; font-weight: 700;">
Scan Hackathons Now
          </button>
        </div>
      </div>
    `;

    document.getElementById('live-empty-scan-btn')?.addEventListener('click', triggerLiveScan);
    document.getElementById('live-hero-scan')?.addEventListener('click', triggerLiveScan);
    document.getElementById('live-hero-toggle')?.addEventListener('click', toggleLiveScan);
    document.getElementById('live-hero-to-ws')?.addEventListener('click', () => { showView('hackathons'); loadHackathons(); });
    return;
  }

  const cardsHtml = liveDiscoveryCache.map(h => {
    const platformColors = {
      devpost: '#4f7df3',
      unstop: '#6b93f8',
      devfolio: '#22c55e'
    };
    const pColor = platformColors[h.platform] || '#4f7df3';
    const deadline = h.registrationDeadline ? new Date(h.registrationDeadline).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Open';
    const tags = (h.tags || []).slice(0, 3).map(t => `<span style="font-size:10px; font-weight:700; padding:3px 7px; border-radius:6px; background:var(--accent-soft); color:var(--accent-dim);">#${escHtml(t)}</span>`).join(' ');
    
    // Clean any residual HTML from prize
    const cleanPrize = (h.prize || 'Prizes & Swags').replace(/<[^>]*>/g, '').trim();
    const feeText = h.fee || 'Free Entry';
    const isFree = feeText.toLowerCase().includes('free');
    const mode = h.mode || 'online';
    const isOnline = mode.toLowerCase() === 'online';
    const location = h.location || (isOnline ? 'Online / Virtual' : 'In-Person Venue');
    const seats = h.seatsStatus || 'Open';

    return `
      <div class="hack-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; gap:8px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:10px; font-weight:900; padding:3px 9px; border-radius:6px; background:${pColor}25; color:${pColor}; border:1px solid ${pColor}50; text-transform:uppercase; letter-spacing:0.5px;">${escHtml(h.platform || 'CSE')}</span>
            <span style="font-size:10px; font-weight:800; padding:2px 8px; border-radius:6px; background:${isFree ? 'rgba(var(--green-rgb), 0.14)' : 'rgba(var(--amber-rgb), 0.14)'}; color:${isFree ? 'var(--green)' : 'var(--amber)'}; border:1px solid ${isFree ? 'rgba(var(--green-rgb),0.3)' : 'rgba(var(--amber-rgb),0.3)'};">
              ${isFree ? 'FREE ENTRY' : '' + escHtml(feeText.toUpperCase())}
            </span>
            <span style="font-size:10px; font-weight:700; padding:2px 8px; border-radius:6px; background:${isOnline ? 'var(--accent-soft)' : 'rgba(var(--amber-rgb), 0.12)'}; color:${isOnline ? 'var(--accent-dim)' : 'var(--amber)'};">
              ${isOnline ? 'Online' : '' + escHtml(location)}
            </span>
          </div>
          <span style="font-size:11px; font-weight:800; color:var(--amber); background:rgba(var(--amber-rgb), 0.1); padding:2px 8px; border-radius:6px;">${escHtml(deadline)}</span>
        </div>

        <h3 style="font-size:17px; font-weight:900; color:var(--text); margin-bottom:8px; line-height:1.35;">${escHtml(h.title)}</h3>
        <p style="font-size:13px; color:var(--text2); line-height:1.6; margin-bottom:12px;">${escHtml(h.summary || '')}</p>

        <!-- What to Build highlight block -->
        ${h.whatToBuild ? `
        <div style="background:rgba(var(--accent-rgb), 0.06); border-left:3px solid var(--accent); border-radius:0 8px 8px 0; padding:10px 14px; margin-bottom:12px;">
          <div style="font-size:11px; font-weight:800; color:var(--accent-dim); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:4px; display:flex; align-items:center; gap:5px;">
            <span>What to Build</span>
          </div>
          <div style="font-size:12px; color:var(--text); line-height:1.5;">${escHtml(h.whatToBuild)}</div>
        </div>
        ` : ''}

        <!-- Hackathon Key Facts Quick Bar -->
        <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap:8px; background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.05); padding:10px 12px; border-radius:8px; margin-bottom:12px; font-size:11px;">
          <div><span style="color:var(--text2);">Team:</span> <strong style="color:var(--text);">${escHtml(h.teamSize || '1-4 Members')}</strong></div>
          <div><span style="color:var(--text2);">Location:</span> <strong style="color:var(--text);">${escHtml(location)}</strong></div>
          <div><span style="color:var(--text2);">Certificates:</span> <strong style="color:${h.hasCertificates !== false ? '#4ade80' : '#94a3b8'};">${escHtml(h.certificatesInfo || (h.hasCertificates !== false ? 'Yes (All Valid)' : 'No'))}</strong></div>
          <div><span style="color:var(--text2);">Status:</span> <strong style="color:#4ade80;">${escHtml(seats)}</strong></div>
        </div>

        ${h.prizeBasis ? `
        <div style="font-size:11px; color:var(--text2); margin-bottom:12px; display:flex; align-items:flex-start; gap:6px; background:rgba(250, 204, 21, 0.05); border:1px solid rgba(250, 204, 21, 0.15); border-radius:6px; padding:6px 10px;">
          <span style="color:#facc15;"></span>
          <div><strong style="color:#facc15;">Judging & Prize Basis:</strong> <span style="color:var(--text);">${escHtml(h.prizeBasis)}</span></div>
        </div>
        ` : ''}

        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px;">
          ${tags}
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); flex-wrap:wrap; gap:10px;">
          <div style="font-weight:900; font-size:14px; color:#facc15;">${escHtml(cleanPrize)}</div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            ${h.link && sanitizeHref(h.link) !== '#' ? `<a href="${escHtml(sanitizeHref(h.link))}" target="_blank" rel="noopener noreferrer" class="btn-small" style="text-decoration:none; background:var(--accent-soft); color:var(--accent-dim); border:1px solid rgba(var(--accent-rgb),0.3); font-weight:700;">Register</a>` : ''}
            <button class="btn-small btn-primary" data-live-save="${h.id}" title="Transfer to Hackathons Workspace" style="font-weight:700;">Save to Workspace</button>
            <button class="btn-small" data-live-del="${h.id}" style="background:rgba(var(--red-rgb),0.12); color:var(--red); border:1px solid rgba(var(--red-rgb),0.3);">✕ Dismiss</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  body.innerHTML = `<div style="max-width:800px; margin:0 auto;">${heroBarHtml}${cardsHtml}</div>`;

  document.getElementById('live-hero-scan')?.addEventListener('click', triggerLiveScan);
  document.getElementById('live-hero-toggle')?.addEventListener('click', toggleLiveScan);
  document.getElementById('live-hero-to-ws')?.addEventListener('click', () => { showView('hackathons'); loadHackathons(); });

  body.querySelectorAll('[data-live-save]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.liveSave;
      btn.disabled = true; btn.textContent = 'Saving…';
      try {
        await apiFetch(`/api/live/hackathon-discovery/${id}/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ participating: false }) });
        liveDiscoveryCache = liveDiscoveryCache.filter(x => String(x.id) !== String(id));
        renderLiveRadar();
        alert('Hackathons Workspace me transfer ho gaya! Click "My Hackathons" to view.');
      } catch (e) { alert(e.message); btn.disabled = false; btn.textContent = 'Save to Workspace'; }
    });
  });

  body.querySelectorAll('[data-live-del]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.liveDel;
      try {
        await apiFetch(`/api/live/hackathon-discovery/${id}/dismiss`, { method: 'POST' });
        liveDiscoveryCache = liveDiscoveryCache.filter(x => String(x.id) !== String(id));
        renderLiveRadar();
      } catch (e) { alert(e.message); }
    });
  });
}

async function triggerLiveScan() {
  const scanBtns = [document.getElementById('live-scan-btn'), document.getElementById('live-hero-scan'), document.getElementById('live-empty-scan-btn')].filter(Boolean);
  scanBtns.forEach(b => { b.disabled = true; b.textContent = 'Scanning…'; });

  try {
    const res = await apiFetch('/api/live/hackathon-discovery/run', { method: 'POST' });
    if (res.skipped) {
      alert('Scan already scheduled soon. 4-day interval cycle is running.');
    } else {
      alert(`Live scan complete! Discovered ${res.added || 0} new hackathons across Devpost, Unstop & Devfolio.`);
    }
    await loadLive();
  } catch (err) {
    alert('Scan failed: ' + err.message);
  } finally {
    scanBtns.forEach(b => { b.disabled = false; b.textContent = 'Scan Now'; });
  }
}

async function toggleLiveScan() {
  const isPaused = liveDiscoveryMeta.enabled === false;
  try {
    await apiFetch('/api/live/hackathon-discovery/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enable: isPaused })
    });
    await loadLive();
  } catch (e) {
    alert(e.message);
  }
}

document.getElementById('open-radar-btn')?.addEventListener('click', () => openHqCard('live'));
document.getElementById('live-to-ws-btn')?.addEventListener('click', () => openHqCard('hackathons'));

document.getElementById('live-scan-btn')?.addEventListener('click', async (e) => {
  const btn = e.target;
  btn.disabled = true; btn.textContent = 'Scanning…';
  try {
    const res = await apiFetch('/api/live/hackathon-discovery/run', { method: 'POST' });
    if (res.skipped) {
      alert(`Scan scheduled soon. 4-day interval cycle active.`);
    } else {
      alert(`Scan complete! Found ${res.added || 0} new hackathons.`);
    }
    await loadLive();
  } catch (err) { alert('Scan failed: ' + err.message); }
  finally { btn.disabled = false; btn.textContent = 'Scan Now'; }
});

document.getElementById('live-toggle-btn')?.addEventListener('click', async (e) => {
  const btn = e.target;
  const isPaused = liveDiscoveryMeta.enabled === false;
  btn.disabled = true;
  try {
    await apiFetch('/api/live/hackathon-discovery/toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enable: isPaused }) });
    liveDiscoveryMeta.enabled = isPaused;
    btn.textContent = isPaused ? 'Pause Auto-Scan' : 'Resume Auto-Scan';
    btn.style.background = isPaused ? 'rgba(245, 158, 11, 0.15)' : 'rgba(74, 222, 128, 0.15)';
    btn.style.color = isPaused ? '#f59e0b' : '#4ade80';
    btn.style.border = isPaused ? '1px solid #f59e0b' : '1px solid #4ade80';
    renderLiveRadar();
    alert(isPaused ? 'Auto-scan resumed! Har 4 din me naye hackathons aayenge.' : 'Auto-scan paused!');
  } catch (err) { alert(err.message); }
  finally { btn.disabled = false; }
});

// ── Shared workspace chat helpers ─────────────────────
function renderWsChat(el, messages, tag) {
  if (!messages || !messages.length) { el.innerHTML = '<div class="empty-msg">Is workspace me abhi koi baat nahi hui. Pehla message bhejo — context totally isolated hai.</div>'; return; }
  el.innerHTML = messages.map(m => wsMsgHTML(m.role, m.role === 'user' ? 'Nikhil' : (tag === 'hack' ? 'Bob' : tag === 'seo' ? 'Bob' : 'Bob'), m.content)).join('');
  el.scrollTop = el.scrollHeight;
}
function wsMsgHTML(role, author, text) { return `<div class="ws-msg ${role}"><div class="ws-msg-role">${escHtml(author)}</div><div class="ws-msg-text">${renderTextContent(text)}</div></div>`; }
function appendWsMsg(el, role, author, text) { el.insertAdjacentHTML('beforeend', wsMsgHTML(role, author, text)); el.scrollTop = el.scrollHeight; }


// ═══════════════════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════════════════

function escHtml(str) {
  return String(str)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024)       return bytes + ' B';
  if (bytes < 1048576)    return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(1) + ' MB';
}

// ═══════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════
// KEYS LIMIT ENGINE (view)
// ═══════════════════════════════════════════════════════
let keysRefreshTimer = null;

async function loadKeys() {
  const grid = document.getElementById('keys-grid');
  try {
    const data = await apiFetch('/api/keys/health');
    const bags = data.bags || {};
    const unified = bags.unifiedBag || bags.openRouterBag || bags.bobBag || { queueA: [], queueB: [], totalKeys: 0, activeCount: 0 };
    const gemini = bags.geminiBag || data.gemini || { keys: [], queueA: [], queueB: [], totalKeys: 0, activeCount: 0 };

    grid.innerHTML = `
      <!-- BLOCK 1: UNIFIED OPENROUTER KEY BAG (BOB + BUILDER) -->
      <div class="key-block-section">
        <div class="keys-summary-bar">
          <span class="ks-label" style="color:var(--accent-dim); font-weight:700; font-size:14px;">BLOCK 1: UNIFIED OPENROUTER KEY BAG (BOB + BUILDER)</span>
          <span class="ks-label">Queue A (Active Working):</span><span class="ks-val ks-ok">${unified.queueACount || (unified.queueA||[]).length} keys</span>
          <span class="ks-label">Queue B (Cooldown/Rest):</span><span class="ks-val ks-bad">${unified.queueBCount || (unified.queueB||[]).length} keys</span>
          <span class="ks-label">Total in Bag:</span><span class="ks-val">${unified.totalKeys || 0}</span>
          <span class="ks-label">Routing:</span><span class="ks-val ks-ok">Turn-by-Turn (Small) · Distributed (Heavy Batch)</span>
        </div>
        <div class="keys-section-title" style="margin-top:12px; color:var(--accent-dim);">Queue A - Active Rotating &amp; Distributed Pool</div>
        <div class="key-chips">
          ${(unified.queueA || []).map(k => queueKeyChip(k, 'ok')).join('') || '<div class="empty-msg">No active keys in Queue A</div>'}
        </div>
        ${(unified.queueB || []).length ? `
          <div class="keys-section-title" style="margin-top:14px; color:var(--red);">Queue B - Cooldown &amp; Next-Day Rest Queue</div>
          <div class="key-chips">
            ${unified.queueB.map(k => queueKeyChip(k, 'rest')).join('')}
          </div>
        ` : ''}
      </div>

      <!-- BLOCK 2: GEMINI BURST BAG -->
      <div class="key-block-section">
        <div class="keys-summary-bar">
          <span class="ks-label" style="color:var(--accent-dim); font-weight:700; font-size:14px;">BLOCK 2: GEMINI BURST BAG</span>
          <span class="ks-label">Active:</span><span class="ks-val ks-gemini">${gemini.activeCount || 0} / ${gemini.totalKeys || 11}</span>
          <span class="ks-label">Requests Today:</span><span class="ks-val" style="color:var(--accent2);">${gemini.totalRequestsToday || 0}</span>
          <span class="ks-label">Daily Capacity:</span><span class="ks-val" style="color:var(--amber);">${(gemini.dailyCapacity || 11000).toLocaleString()} req/day</span>
          <span class="ks-label">Workload:</span><span class="ks-val ks-ok">SEO, Research, Dossier, Radar &amp; Memory</span>
        </div>
        <div class="keys-section-title" style="margin-top:12px; color:var(--accent-dim);">11-Key Rotating Burst Pool</div>
        <div class="key-chips">
          ${(gemini.keys || []).map(gk => geminiKeyChip(gk)).join('')}
        </div>
      </div>
    `;
  } catch (err) {
    grid.innerHTML = `<div class="empty-msg">Keys health load fail: ${escHtml(err.message)}</div>`;
  }
}

function queueKeyChip(k, variant) {
  const isRest = variant === 'rest' || k.status === 'cooldown';
  const cls = isRest ? 'key-bad' : 'key-ok';
  const bal = typeof k.lastBalance === 'number' ? k.lastBalance : (typeof k.balance === 'number' ? k.balance : '—');
  const used = typeof k.tokensUsed === 'number' ? k.tokensUsed : 0;
  const label = k.keyId || (k.last4 ? `…${k.last4}` : '#');
  return `<div class="key-chip ${cls}">
    <span class="key-last4">${escHtml(label)}</span>
    <span class="key-role">${isRest ? 'REST / COOLDOWN' : 'QUEUE A (ACTIVE)'}</span>
    <span class="key-bal">bal ${bal}</span>
    <span class="key-used">tokens ${used}</span>
    <span class="key-status" style="color:${isRest ? '#f87171' : '#34d399'};">${isRest ? 'COOLDOWN' : 'READY'}</span>
  </div>`;
}

function geminiKeyChip(gk) {
  const isOk = gk.status === 'active';
  const cls = isOk ? 'key-gemini' : 'key-gemini-warn';
  const last = gk.lastUsedAt ? new Date(gk.lastUsedAt).toLocaleTimeString('en-IN', { hour12: false }) : '—';
  const reqs = gk.requestsToday || 0;
  const limit = gk.dailyLimit || 1000;
  return `<div class="key-chip ${cls}">
    <span class="key-last4">GEMINI #${gk.index}</span>
    <span class="key-role" style="color:var(--accent-dim);">…${gk.keySuffix || '****'}</span>
    <span class="key-bal" style="color:var(--text2);">${reqs}/${limit} reqs</span>
    <span class="key-status" style="color:${isOk ? 'var(--green)' : 'var(--amber)'};">${(gk.status || 'ACTIVE').toUpperCase()}</span>
    <span class="key-pool">BURST POOL</span>
    <span class="key-time">${last}</span>
  </div>`;
}

document.addEventListener('click', async (e) => {
  if (e.target && e.target.id === 'keys-refresh-btn') {
    e.target.disabled = true; e.target.textContent = 'Refreshing…';
    try { await loadKeys(); } catch (err) { console.error('keys refresh:', err.message); }
    setTimeout(async () => {
      e.target.disabled = false; e.target.textContent = 'Refresh now';
      await loadKeys();
    }, 2000);
  }
  if (e.target && e.target.id === 'keys-reset-queues-btn') {
    e.target.disabled = true; e.target.textContent = 'Resetting…';
    try {
      await apiFetch('/api/keys/reset', { method: 'POST' });
      await loadKeys();
      alert('All keys reset back to Active Working Queue A!');
    } catch (err) {
      alert('Error resetting keys: ' + err.message);
    } finally {
      e.target.disabled = false; e.target.textContent = 'Reset Queues (Queue A)';
    }
  }
});


// ═══════════════════════════════════════════════════════
// RESUME AUDIT & BUILDER WORKSPACE
// ═══════════════════════════════════════════════════════

let resumeWorkspaceInitialized = false;
let currentResumeProfileData = null;

async function loadResumeProfileStore() {
  try {
    let token = idToken;
    if (!token && currentUser) {
      try { token = await currentUser.getIdToken(); } catch (e) {}
    }
    const headers = {};
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch('/api/resume/profile', { headers });
    const data = await res.json();
    if (data && data.success && data.profile) {
      currentResumeProfileData = data.profile;
      renderResumeProfileUI(data.profile);
    }
  } catch (err) {
    console.warn('[ResumeStore] Failed to load profile:', err.message);
  }
}

function renderResumeProfileUI(profile) {
  if (!profile) return;

  // 1. Populate Candidate inputs if available
  const nameInput = document.getElementById('builder-name-input');
  const emailInput = document.getElementById('builder-email-input');
  const phoneInput = document.getElementById('builder-phone-input');
  const githubInput = document.getElementById('builder-github-input');
  const urlsInput = document.getElementById('builder-urls-input');

  if (nameInput && profile.candidateName) nameInput.value = profile.candidateName;
  if (emailInput && profile.email) emailInput.value = profile.email;
  if (phoneInput && profile.phone) phoneInput.value = profile.phone;
  if (githubInput && profile.githubUsername) githubInput.value = profile.githubUsername;

  const customInstrInput = document.getElementById('builder-custom-instructions-input');
  const jobGoalInput = document.getElementById('builder-job-goal-input');
  if (customInstrInput && typeof profile.customInstructions === 'string') {
    customInstrInput.value = profile.customInstructions;
  }
  if (jobGoalInput && typeof profile.jobGoal === 'string') {
    jobGoalInput.value = profile.jobGoal;
  }

  // 2. Render Smart Links Chips & textarea
  const links = Array.isArray(profile.smartLinks) ? profile.smartLinks : [];
  if (urlsInput && links.length > 0) {
    urlsInput.value = links.map(l => l.url).join('\n');
  }

  const linksChipsContainer = document.getElementById('builder-links-chips');
  if (linksChipsContainer) {
    if (links.length === 0) {
      linksChipsContainer.innerHTML = '';
    } else {
      linksChipsContainer.innerHTML = links.map(l => `
        <span class="link-badge-chip">
          <a href="${escHtml(sanitizeHref(l.url))}" target="_blank" rel="noopener noreferrer">${escHtml(l.label || 'Link')}</a>
          <button type="button" class="link-chip-del" data-url="${escHtml(l.url)}" title="Remove link">✕</button>
        </span>
      `).join('');

      linksChipsContainer.querySelectorAll('.link-chip-del').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const urlToRemove = btn.getAttribute('data-url');
          await deleteResumeLink(urlToRemove);
        });
      });
    }
  }

  // 3. Render Synced Repositories with 4-Mode Placement Pills (Auto / Project / Freelance / Excluded)
  const repos = Array.isArray(profile.githubProjects) ? profile.githubProjects : [];
  const placements = (profile.repoPlacements && typeof profile.repoPlacements === 'object') ? profile.repoPlacements : {};
  const reposCountEl = document.getElementById('builder-repos-count');
  const reposListEl = document.getElementById('builder-repos-list');

  const getRepoMode = (r) => {
    const m = r.placement || placements[r.name] || (r.isExcluded ? 'excluded' : 'auto');
    return ['auto', 'project', 'freelance', 'excluded'].includes(m) ? m : 'auto';
  };

  if (reposCountEl) {
    const pinnedCnt = repos.filter(r => getRepoMode(r) === 'project').length;
    const freelanceCnt = repos.filter(r => getRepoMode(r) === 'freelance').length;
    const activeCount = repos.filter(r => getRepoMode(r) !== 'excluded').length;
    const tags = [];
    if (pinnedCnt) tags.push(`${pinnedCnt} pinned`);
    if (freelanceCnt) tags.push(`${freelanceCnt} freelance`);
    reposCountEl.textContent = `${activeCount}/${repos.length} active${tags.length ? ' · ' + tags.join(' · ') : ''}`;
  }

  if (reposListEl) {
    if (repos.length === 0) {
      reposListEl.innerHTML = '<div class="curation-empty-text">No repos synced yet. Click "Fetch Repos".</div>';
    } else {
      reposListEl.innerHTML = repos.map(r => {
        const mode = getRepoMode(r);
        const name = r.name || r.title || 'repo';
        const stars = r.stars ? `${r.stars}` : '';
        return `
          <div class="repo-placement-card mode-${mode}" data-repo="${escHtml(name)}">
            <div class="repo-placement-name">
              <span>${escHtml(name)}</span>
              ${stars ? `<span class="chip-stars">${stars}</span>` : ''}
            </div>
            <div class="repo-mode-pills">
              <button type="button" class="repo-mode-pill ${mode === 'auto' ? 'active' : ''}" data-mode="auto" title="Smart auto selection">Auto</button>
              <button type="button" class="repo-mode-pill ${mode === 'project' ? 'active' : ''}" data-mode="project" title="1st priority: keep in Projects">Project</button>
              <button type="button" class="repo-mode-pill ${mode === 'freelance' ? 'active' : ''}" data-mode="freelance" title="1st priority: put in Freelancing Experience">Freelance</button>
              <button type="button" class="repo-mode-pill ${mode === 'excluded' ? 'active' : ''}" data-mode="excluded" title="Exclude from resume">✕</button>
            </div>
          </div>
        `;
      }).join('');

      reposListEl.querySelectorAll('.repo-mode-pill').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const card = btn.closest('.repo-placement-card');
          const repoName = card?.getAttribute('data-repo');
          const mode = btn.getAttribute('data-mode');
          if (repoName && mode) {
            await setRepoPlacementMode(repoName, mode);
          }
        });
      });
    }
  }

  // 4. Render Persistent Documents Vault
  const docs = Array.isArray(profile.documents) ? profile.documents : [];
  const vaultListEl = document.getElementById('builder-docs-vault-list');

  if (vaultListEl) {
    if (docs.length === 0) {
      vaultListEl.innerHTML = '<div class="curation-empty-text">No documents in vault yet. Click "+ Upload Doc(s)" to add turn-by-turn.</div>';
    } else {
      vaultListEl.innerHTML = docs.map(d => {
        const docId = d.id || d.originalName;
        const title = d.title || d.originalName || 'Document';
        const type = (d.docType || 'OTHER').toLowerCase();
        const dateStr = d.createdAt ? new Date(d.createdAt).toLocaleDateString() : '';
        const sizeStr = d.sizeBytes ? `${Math.round(d.sizeBytes / 1024)} KB` : '';
        return `
          <div class="vault-doc-row" data-id="${escHtml(docId)}">
            <div class="vault-doc-left">
              <span class="vault-doc-icon"></span>
              <div class="vault-doc-info">
                <span class="vault-doc-title">${escHtml(title)}</span>
                <span class="vault-doc-meta">${escHtml(d.originalName)} · ${dateStr} ${sizeStr ? '· ' + sizeStr : ''}</span>
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <span class="vault-doc-badge ${type}">${escHtml(d.docType || 'OTHER')}</span>
              ${d.url && sanitizeHref(d.url) !== '#' ? `<a href="${escHtml(sanitizeHref(d.url))}" target="_blank" rel="noopener noreferrer" class="btn-micro-sync" style="text-decoration:none;">View</a>` : ''}
              <button type="button" class="vault-doc-delete-btn" data-doc-id="${escHtml(docId)}" title="Delete document">Delete</button>
            </div>
          </div>
        `;
      }).join('');

      vaultListEl.querySelectorAll('.vault-doc-delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const docId = btn.getAttribute('data-doc-id');
          await deleteVaultDocument(docId);
        });
      });
    }
  }
}

// ── Actions for Resume Store ──

async function deleteResumeLink(url) {
  if (!confirm(`Remove link "${url}"?`)) return;
  try {
    let token = idToken;
    if (!token && currentUser) {
      try { token = await currentUser.getIdToken(); } catch (e) {}
    }
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch('/api/resume/links', {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ url })
    });
    const data = await res.json();
    if (data && data.success) {
      await loadResumeProfileStore();
    }
  } catch (err) {
    alert('Failed to remove link: ' + err.message);
  }
}

async function deleteVaultDocument(docId) {
  if (!confirm('Permanently remove this document from Firestore?')) return;
  try {
    let token = idToken;
    if (!token && currentUser) {
      try { token = await currentUser.getIdToken(); } catch (e) {}
    }
    const headers = {};
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch(`/api/resume/document/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
      headers
    });
    const data = await res.json();
    if (data && data.success) {
      await loadResumeProfileStore();
    }
  } catch (err) {
    alert('Failed to remove document: ' + err.message);
  }
}

async function setRepoPlacementMode(repoName, placement) {
  try {
    let token = idToken;
    if (!token && currentUser) {
      try { token = await currentUser.getIdToken(); } catch (e) {}
    }
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch('/api/resume/github/repo-placement', {
      method: 'POST',
      headers,
      body: JSON.stringify({ repoName, placement })
    });
    const data = await res.json();
    if (data && data.success) {
      await loadResumeProfileStore();
    }
  } catch (err) {
    alert('Failed to update repo placement: ' + err.message);
  }
}

async function toggleRepoStatus(repoName, exclude) {
  return setRepoPlacementMode(repoName, exclude ? 'excluded' : 'auto');
}

function initResumeAuditWorkspace() {
  loadResumeAuditHistory();
  loadResumeProfileStore();
  if (resumeWorkspaceInitialized) return;
  resumeWorkspaceInitialized = true;

  const fileInput = document.getElementById('resume-audit-file-input');
  const uploadBtn = document.getElementById('resume-audit-upload-btn');
  const heroBtn = document.getElementById('resume-hero-btn');
  const dropzone = document.getElementById('resume-hero-dropzone');

  // Mode buttons
  const tabAuditBtn = document.getElementById('resume-tab-audit-btn');
  const tabBuildBtn = document.getElementById('resume-tab-build-btn');
  const builderPanel = document.getElementById('resume-builder-panel');
  const runBuildBtn = document.getElementById('resume-run-build-btn');
  const downloadPdfBtn = document.getElementById('builder-download-pdf-btn');
  const viewAuditBtn = document.getElementById('builder-view-audit-btn');

  // Custom curation triggers
  const syncGhBtn = document.getElementById('builder-sync-github-btn');
  const resetReposBtn = document.getElementById('builder-reset-repos-btn');
  const saveLinksBtn = document.getElementById('builder-save-links-btn');
  const savePrioritiesBtn = document.getElementById('builder-save-priorities-btn');
  const docsUploadTrigger = document.getElementById('builder-docs-upload-trigger');
  const docsInput = document.getElementById('builder-docs-input');

  // Save Optional First-Priority Directives (Custom Instructions & Job Goal)
  if (savePrioritiesBtn) {
    savePrioritiesBtn.addEventListener('click', async () => {
      const customInstructions = (document.getElementById('builder-custom-instructions-input')?.value || '').trim();
      const jobGoal = (document.getElementById('builder-job-goal-input')?.value || '').trim();
      savePrioritiesBtn.disabled = true;
      savePrioritiesBtn.textContent = 'Saving…';
      try {
        let token = idToken;
        if (!token && currentUser) {
          try { token = await currentUser.getIdToken(); } catch (e) {}
        }
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/resume/preferences', {
          method: 'POST',
          headers,
          body: JSON.stringify({ customInstructions, jobGoal })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save priorities');
        alert('Priorities & Job Goal saved! They will be used as 1st priority.');
      } catch (err) {
        alert('Error saving priorities: ' + err.message);
      } finally {
        savePrioritiesBtn.disabled = false;
        savePrioritiesBtn.textContent = 'Save Priorities';
      }
    });
  }

  // Sync GitHub Repos button
  if (syncGhBtn) {
    syncGhBtn.addEventListener('click', async () => {
      const username = (document.getElementById('builder-github-input')?.value || '').trim();
      if (!username) {
        alert('Please enter a GitHub username first.');
        return;
      }
      syncGhBtn.disabled = true;
      syncGhBtn.textContent = 'Fetching…';
      try {
        let token = idToken;
        if (!token && currentUser) {
          try { token = await currentUser.getIdToken(); } catch (e) {}
        }
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/resume/github/sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({ username })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to sync GitHub');
        await loadResumeProfileStore();
      } catch (err) {
        alert('GitHub Fetch Error: ' + err.message);
      } finally {
        syncGhBtn.disabled = false;
        syncGhBtn.textContent = 'Fetch Repos';
      }
    });
  }

  // Restore All Repos button
  if (resetReposBtn) {
    resetReposBtn.addEventListener('click', async () => {
      try {
        let token = idToken;
        if (!token && currentUser) {
          try { token = await currentUser.getIdToken(); } catch (e) {}
        }
        const headers = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/resume/github/reset', { method: 'POST', headers });
        const data = await res.json();
        if (data && data.success) await loadResumeProfileStore();
      } catch (err) {
        alert('Error restoring repos: ' + err.message);
      }
    });
  }

  // Save Links button
  if (saveLinksBtn) {
    saveLinksBtn.addEventListener('click', async () => {
      const rawUrls = (document.getElementById('builder-urls-input')?.value || '').trim();
      const urlsArray = rawUrls.split(/[\n,]+/).map(u => u.trim()).filter(Boolean);
      const links = urlsArray.map(u => ({ url: u }));

      saveLinksBtn.disabled = true;
      saveLinksBtn.textContent = 'Saving…';
      try {
        let token = idToken;
        if (!token && currentUser) {
          try { token = await currentUser.getIdToken(); } catch (e) {}
        }
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/resume/links', {
          method: 'POST',
          headers,
          body: JSON.stringify({ links })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to save links');
        await loadResumeProfileStore();
        alert('Links saved permanently to Firestore!');
      } catch (err) {
        alert('Error saving links: ' + err.message);
      } finally {
        saveLinksBtn.disabled = false;
        saveLinksBtn.textContent = 'Save Links';
      }
    });
  }

  // Turn-by-Turn Docs Upload Trigger
  if (docsUploadTrigger && docsInput) {
    docsUploadTrigger.addEventListener('click', () => docsInput.click());
    docsInput.addEventListener('change', async (e) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;

      docsUploadTrigger.disabled = true;
      docsUploadTrigger.textContent = 'Uploading…';

      try {
        const formData = new FormData();
        for (let i = 0; i < files.length; i++) {
          formData.append('files', files[i]);
        }

        let token = idToken;
        if (!token && currentUser) {
          try { token = await currentUser.getIdToken(); } catch (e) {}
        }
        const headers = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/resume/document/upload', {
          method: 'POST',
          headers,
          body: formData
        });

        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Failed to upload document');

        docsInput.value = '';
        await loadResumeProfileStore();
      } catch (err) {
        alert('Upload Error: ' + err.message);
      } finally {
        docsUploadTrigger.disabled = false;
        docsUploadTrigger.textContent = '+ Upload Doc(s)';
      }
    });
  }

  if (tabAuditBtn && tabBuildBtn && dropzone && builderPanel) {
    tabAuditBtn.addEventListener('click', () => {
      tabAuditBtn.classList.add('active');
      tabBuildBtn.classList.remove('active');
      dropzone.classList.remove('hidden');
      builderPanel.classList.add('hidden');
    });

    tabBuildBtn.addEventListener('click', () => {
      tabBuildBtn.classList.add('active');
      tabAuditBtn.classList.remove('active');
      dropzone.classList.add('hidden');
      builderPanel.classList.remove('hidden');
    });
  }

  // Autonomous Builder execution
  let currentGeneratedPdfBase64 = null;
  let currentGeneratedFilename = 'Nikhil_Rawat_ATS_Resume.pdf';

  if (runBuildBtn) {
    runBuildBtn.addEventListener('click', async () => {
      const name = (document.getElementById('builder-name-input')?.value || 'Nikhil Rawat').trim();
      const email = (document.getElementById('builder-email-input')?.value || '').trim();
      const phone = (document.getElementById('builder-phone-input')?.value || '').trim();
      const githubUsername = (document.getElementById('builder-github-input')?.value || '').trim();
      const rawUrls = (document.getElementById('builder-urls-input')?.value || '').trim();
      const customInstructions = (document.getElementById('builder-custom-instructions-input')?.value || '').trim();
      const jobGoal = (document.getElementById('builder-job-goal-input')?.value || '').trim();
      const docsInput = document.getElementById('builder-docs-input');

      const loadingState = document.getElementById('builder-loading-state');
      const successBanner = document.getElementById('builder-success-banner');

      if (loadingState) loadingState.classList.remove('hidden');
      if (successBanner) successBanner.classList.add('hidden');
      runBuildBtn.disabled = true;

      try {
        const formData = new FormData();
        formData.append('name', name);
        formData.append('email', email);
        formData.append('phone', phone);
        formData.append('githubUsername', githubUsername);
        formData.append('customInstructions', customInstructions);
        formData.append('jobGoal', jobGoal);

        const urlsArray = rawUrls.split(/[\n,]+/).map(u => u.trim()).filter(Boolean);
        formData.append('urls', JSON.stringify(urlsArray));

        if (docsInput && docsInput.files) {
          for (let i = 0; i < docsInput.files.length; i++) {
            formData.append('documents', docsInput.files[i]);
          }
        }

        let token = idToken;
        if (!token && currentUser) {
          try { token = await currentUser.getIdToken(); } catch (e) {}
        }
        const headers = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/resume/build', {
          method: 'POST',
          headers,
          body: formData
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to build resume');
        }

        currentGeneratedPdfBase64 = data.pdfBase64;
        currentGeneratedFilename = data.filename || 'ATS_Resume.pdf';

        if (successBanner) {
          successBanner.classList.remove('hidden');
          const titleEl = document.getElementById('builder-result-title');
          const subEl = document.getElementById('builder-result-sub');
          if (titleEl) titleEl.textContent = `1-Page ATS Resume Generated (${data.report.overallAtsScore}/100)`;
          if (subEl) subEl.textContent = `Tier: ${data.report.performanceTier} · Verified strictly 1 page with zero formatting violations.`;
        }

        // Render audit report directly underneath
        renderResumeAuditReport(data.report, data.historyMeta, data.history);
      } catch (err) {
        alert('Autonomous Resume Builder Error: ' + err.message);
      } finally {
        if (loadingState) loadingState.classList.add('hidden');
        runBuildBtn.disabled = false;
      }
    });
  }

  // Handle PDF Download
  if (downloadPdfBtn) {
    downloadPdfBtn.addEventListener('click', () => {
      if (!currentGeneratedPdfBase64) {
        alert('No generated PDF available yet. Tap "Generate & Verify" first.');
        return;
      }
      const link = document.createElement('a');
      link.href = 'data:application/pdf;base64,' + currentGeneratedPdfBase64;
      link.download = currentGeneratedFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    });
  }

  // View Deep Audit Report smooth scroll
  if (viewAuditBtn) {
    viewAuditBtn.addEventListener('click', () => {
      const rep = document.getElementById('resume-report-container');
      if (rep) {
        rep.classList.remove('hidden');
        rep.scrollIntoView({ behavior: 'smooth' });
      }
    });
  }

  if (uploadBtn && fileInput) {
    uploadBtn.addEventListener('click', () => fileInput.click());
  }
  if (heroBtn && fileInput) {
    heroBtn.addEventListener('click', () => fileInput.click());
  }

  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleResumeUpload(file);
    });
  }

  if (dropzone) {
    ['dragenter', 'dragover'].forEach(evt => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(evt => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleResumeUpload(file);
    });
  }
}

async function handleResumeUpload(file) {
  const loadingEl = document.getElementById('resume-loading-state');
  const heroContent = document.querySelector('.resume-hero-content');
  const reportContainer = document.getElementById('resume-report-container');

  if (loadingEl) loadingEl.classList.remove('hidden');
  if (heroContent) heroContent.classList.add('hidden');
  if (reportContainer) reportContainer.classList.add('hidden');

  try {
    const formData = new FormData();
    formData.append('resume', file);
    const auditJobGoal = (document.getElementById('resume-audit-job-goal-input')?.value || '').trim();
    if (auditJobGoal) formData.append('jobGoal', auditJobGoal);

    let token = idToken;
    if (!token && currentUser) {
      try { token = await currentUser.getIdToken(); } catch (e) {}
    }
    const headers = {};
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch('/api/resume/audit', {
      method: 'POST',
      headers,
      body: formData
    });

    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to analyze resume');
    }

    renderResumeAuditReport(data.report, data.historyMeta, data.history);
  } catch (err) {
    alert('Resume Audit Error: ' + err.message);
  } finally {
    if (loadingEl) loadingEl.classList.add('hidden');
    if (heroContent) heroContent.classList.remove('hidden');
  }
}

async function loadResumeAuditHistory() {
  try {
    let token = idToken;
    if (!token && currentUser) {
      try { token = await currentUser.getIdToken(); } catch (e) {}
    }
    const headers = {};
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const res = await fetch('/api/resume/history', { headers });
    const data = await res.json();
    if (data.success && data.history) {
      renderAuditHistoryTimeline(data.history);
    }
  } catch (err) {
    console.warn('Could not load audit history:', err.message);
  }
}

function renderAuditHistoryTimeline(historyList, currentDelta = null) {
  const container = document.getElementById('resume-history-timeline');
  const summaryText = document.getElementById('resume-history-summary-text');
  if (!container) return;

  if (!historyList || historyList.length === 0) {
    container.innerHTML = '<div class="empty-msg">No previous audits recorded yet. Upload a resume to start tracking your revision progress!</div>';
    if (summaryText) summaryText.textContent = 'First audit scan ready';
    return;
  }

  if (summaryText) {
    const latest = historyList[0];
    const first = historyList[historyList.length - 1];
    const totalProg = latest.overallAtsScore - first.overallAtsScore;
    summaryText.innerHTML = `Total Audits: <strong>${historyList.length}</strong> · Overall Progress: <strong style="color:${totalProg >= 0 ? '#10b981' : '#f59e0b'}">${totalProg >= 0 ? '+' + totalProg : totalProg} pts</strong>`;
  }

  container.innerHTML = historyList.map((item, idx) => {
    const dateStr = item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Earlier';
    const delta = item.scoreDelta || 0;
    const deltaBadge = idx === 0 && delta !== 0 ? `<span class="timeline-delta ${delta > 0 ? 'delta-up' : 'delta-down'}">${delta > 0 ? '▲ +' + delta : '▼ ' + delta} pts</span>` : '';
    const isTargetMet = item.overallAtsScore >= (item.targetScore || 75);

    return `
      <div class="timeline-item ${idx === 0 ? 'timeline-item--latest' : ''}">
        <div class="timeline-dot" style="background:${item.overallAtsScore >= 85 ? '#10b981' : (isTargetMet ? '#3b82f6' : '#f59e0b')}"></div>
        <div class="timeline-content">
          <div class="timeline-top">
            <span class="timeline-score">${item.overallAtsScore} <small>/ 100</small></span>
            ${deltaBadge}
            <span class="timeline-tier ${item.overallAtsScore >= 85 ? 'tier-elite' : (isTargetMet ? 'tier-ready' : 'tier-warn')}">${escHtml(item.performanceTier || 'ATS Scan')}</span>
            <span class="timeline-date">${escHtml(dateStr)}</span>
          </div>
          <div class="timeline-file">${escHtml(item.filename || 'resume.pdf')}</div>
          ${(item.executiveSummary && item.executiveSummary.oneLineVerdict) ? `<p class="timeline-verdict">${escHtml(item.executiveSummary.oneLineVerdict)}</p>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function renderResumeAuditReport(report, historyMeta = null, pastHistory = null) {
  const reportContainer = document.getElementById('resume-report-container');
  if (!reportContainer) return;
  reportContainer.classList.remove('hidden');

  // 1. Overall Score & Tier
  const scoreVal = document.getElementById('resume-score-value');
  const tierBadge = document.getElementById('resume-tier-badge');
  const verdictEl = document.getElementById('resume-summary-verdict');
  const descEl = document.getElementById('resume-summary-desc');
  const circleEl = document.getElementById('resume-score-circle');
  const deltaBadge = document.getElementById('resume-score-delta-badge');
  if (deltaBadge) {
    if (historyMeta && typeof historyMeta.scoreDelta === 'number' && historyMeta.scoreDelta !== 0) {
      const isUp = historyMeta.scoreDelta > 0;
      deltaBadge.textContent = (isUp ? '▲ +' : '▼ ') + historyMeta.scoreDelta + ' pts since last audit';
      deltaBadge.className = 'score-delta-badge ' + (isUp ? 'delta-up' : 'delta-down');
      deltaBadge.classList.remove('hidden');
    } else {
      deltaBadge.classList.add('hidden');
    }
  }

  if (pastHistory && pastHistory.length) {
    renderAuditHistoryTimeline(pastHistory);
  } else {
    loadResumeAuditHistory();
  }

  const score = report.overallAtsScore || 0;
  if (scoreVal) scoreVal.textContent = score;

  const isCompliant = score >= (report.targetScore || 75);
  if (tierBadge) {
    tierBadge.textContent = report.performanceTier || (isCompliant ? 'ATS Ready' : 'Needs Improvement');
    tierBadge.className = 'score-tier-badge ' + (score >= 85 ? 'tier-elite' : (isCompliant ? 'tier-ready' : 'tier-warn'));
  }

  if (circleEl) {
    const circleColor = score >= 85 ? '#10b981' : (isCompliant ? '#3b82f6' : '#f59e0b');
    circleEl.style.borderColor = circleColor;
  }

  const exec = report.executiveSummary || {};
  if (verdictEl) verdictEl.textContent = exec.oneLineVerdict || 'Comprehensive Institutional ATS Evaluation Complete';
  if (descEl) descEl.textContent = 'Tested against ABES 1-page institutional template & Hiration ATS scoring rules.';

  const prioritiesEl = document.getElementById('resume-top-priorities');
  if (prioritiesEl && exec.top3PrioritiesToReach75Plus) {
    prioritiesEl.innerHTML = '<strong>Top 3 Priorities for Shortlisting:</strong><ul>' +
      exec.top3PrioritiesToReach75Plus.map(p => '<li>' + escHtml(p) + '</li>').join('') +
      '</ul>';
  }

  // 2. Category Breakdown
  const breakdownGrid = document.getElementById('resume-breakdown-grid');
  if (breakdownGrid && report.scoreBreakdown) {
    const b = report.scoreBreakdown;
    const cats = [
      { key: 'atsFormatAndParseability', label: 'ATS Format & Geometry', max: 25 },
      { key: 'headerAndOnlinePresence', label: 'Header & Contact Footprint', max: 10 },
      { key: 'educationAndCredentials', label: 'Education & Credentials', max: 15 },
      { key: 'hardSkillsAndCategoryGroups', label: 'Hard Skills & Category Groups', max: 15 },
      { key: 'projectsAndExperienceQuality', label: 'Projects & Quantified Outcomes', max: 15 },
      { key: 'contentImpactAndActionVerbs', label: 'Action Verbs & Google X-Y-Z', max: 20 },
    ];

    breakdownGrid.innerHTML = cats.map(c => {
      const item = b[c.key] || { score: Math.round(score * (c.max / 100)), verdict: '', deductions: [] };
      const pct = Math.min(100, Math.round((item.score / c.max) * 100));
      const hasDeductions = Array.isArray(item.deductions) && item.deductions.length > 0;

      const deductionsHtml = hasDeductions
        ? `<div class="breakdown-deductions-list">
            ${item.deductions.map(d => `
              <div class="deduction-tag">
                <span class="deduction-badge">${d.points} pts</span>
                <span class="deduction-text">${escHtml(d.reason)}</span>
              </div>
            `).join('')}
          </div>`
        : '';

      return `
        <div class="breakdown-item">
          <div class="breakdown-header">
            <span class="breakdown-label">${escHtml(c.label)}</span>
            <span class="breakdown-num">${item.score} / ${c.max} (${pct}%)</span>
          </div>
          <div class="breakdown-track">
            <div class="breakdown-fill" style="width:${pct}%; background:${pct >= 75 ? '#10b981' : (pct >= 50 ? '#f59e0b' : '#ef4444')};"></div>
          </div>
          ${deductionsHtml}
          ${!hasDeductions && item.verdict ? `<small class="breakdown-verdict">${escHtml(item.verdict)}</small>` : ''}
        </div>
      `;
    }).join('');
  }

  // 3. Flags: Positives vs Issues
  const positiveList = document.getElementById('resume-positive-list');
  if (positiveList) {
    const pts = (report.positivePoints || []);
    positiveList.innerHTML = pts.length ? pts.map(p => '<li>' + escHtml(p.detail || p) + '</li>').join('') : '<li>Basic template structure parsed</li>';
  }

  const issuesList = document.getElementById('resume-issues-list');
  if (issuesList) {
    const issues = (report.deterministicIssues || []);
    issuesList.innerHTML = issues.length ? issues.map(iss => {
      return `
        <li class="issue-item issue-item--${(iss.severity || 'medium').toLowerCase()}">
          <strong>[${escHtml(iss.section || 'General')}]</strong> ${escHtml(iss.detail || iss)}
        </li>
      `;
    }).join('') : '<li class="no-issues">Zero structural violations detected. Single-column format verified.</li>';
  }

  // 4. Section by Section Diagnostics
  const sectionsList = document.getElementById('resume-sections-list');
  if (sectionsList && report.sectionsAudited) {
    sectionsList.innerHTML = report.sectionsAudited.map(s => `
      <div class="section-audit-card section-status--${(s.status || 'good').toLowerCase()}">
        <div class="section-audit-header">
          <strong>${escHtml(s.sectionName)}</strong>
          <span class="section-badge">${escHtml(s.status || 'Audited')}</span>
        </div>
        <div class="section-audit-body">
          ${(s.plusPoints && s.plusPoints.length) ? '<div class="audit-sub"><strong>Strengths:</strong> ' + s.plusPoints.map(p => escHtml(p)).join(' · ') + '</div>' : ''}
          ${(s.mistakesAndGaps && s.mistakesAndGaps.length) ? '<div class="audit-sub text-danger"><strong>Gaps/Flaws:</strong> ' + s.mistakesAndGaps.map(g => escHtml(g)).join(' · ') + '</div>' : ''}
          ${s.actionableAdvice ? '<div class="audit-advice"><strong>Action:</strong> ' + escHtml(s.actionableAdvice) + '</div>' : ''}
        </div>
      </div>
    `).join('');
  }

  // 5. Bullet Point Rewrites
  const rewritesList = document.getElementById('resume-rewrites-list');
  if (rewritesList) {
    const rewrites = report.bulletPointAudits || [];
    if (rewrites.length) {
      rewritesList.innerHTML = rewrites.map(rw => `
        <div class="rewrite-card">
          <div class="rewrite-row rewrite-original">
            <span class="rewrite-tag tag-weak">Original (Weak)</span>
            <p>${escHtml(rw.originalBullet)}</p>
          </div>
          <div class="rewrite-critique">${escHtml(rw.critique || 'Missing action verb and measurable metric')}</div>
          <div class="rewrite-row rewrite-optimized">
            <span class="rewrite-tag tag-strong">ATS Rewrite (Google X-Y-Z)</span>
            <p><strong>${escHtml(rw.optimizedRewrite)}</strong></p>
          </div>
        </div>
      `).join('');
    } else {
      rewritesList.innerHTML = '<div class="empty-msg">Project bullet points already follow strong action verb patterns.</div>';
    }
  }

  // 6. Keywords
  const kwContainer = document.getElementById('resume-keywords-content');
  if (kwContainer && report.missingKeywordsAnalysis) {
    const kw = report.missingKeywordsAnalysis;
    kwContainer.innerHTML = `
      <div class="keywords-wrap">
        <div><strong>Detected Role/Domain:</strong> <span class="badge-domain">${escHtml(kw.detectedDomain || 'Engineering')}</span></div>
        <div class="kw-tags-group">
          <strong>Present Keywords:</strong>
          <div class="kw-tags">${(kw.presentKeywords || []).map(k => '<span class="kw-tag kw-tag--present">' + escHtml(k) + '</span>').join('') || 'None'}</div>
        </div>
        <div class="kw-tags-group">
          <strong>Recommended Keywords to Inject:</strong>
          <div class="kw-tags">${(kw.recommendedKeywordsToInject || []).map(k => '<span class="kw-tag kw-tag--recommended">+ ' + escHtml(k) + '</span>').join('') || 'Fully aligned'}</div>
        </div>
      </div>
    `;
  }

  // Smooth scroll down to results
  reportContainer.scrollIntoView({ behavior: 'smooth' });
}

// ═════════════════════════════════════════════════════════════════════════════
// AUTONOMOUS AI WEBSITE TESTER WORKSPACE
// ═════════════════════════════════════════════════════════════════════════════

let testerPollTimer = null;
let currentTesterTestId = null;
let currentTesterTestRecord = null;
let testerFindingsCache = [];
let testerActiveFilter = 'all';
let testerSelectedAuthMode = 'auto_signup';

function initWebsiteTesterWorkspace() {
  const runBtn = document.getElementById('tester-run-btn');
  const urlInput = document.getElementById('tester-url-input');
  const refreshBtn = document.getElementById('tester-refresh-btn');
  const rerunBtn = document.getElementById('tester-rerun-btn');
  const deleteBtn = document.getElementById('tester-delete-btn');
  const filterPills = document.querySelectorAll('#tester-findings-filters .pill');
  const authToggleBtn = document.getElementById('tester-auth-toggle-btn');
  const authCollapse = document.getElementById('tester-auth-collapse');
  const authArrow = document.getElementById('tester-auth-toggle-arrow');
  const authPill = document.getElementById('tester-auth-active-pill');
  const authTabBtns = document.querySelectorAll('.tester-auth-tabs .tester-tab-btn');

  // Auth collapsible toggle
  if (authToggleBtn && !authToggleBtn.dataset.bound) {
    authToggleBtn.dataset.bound = 'true';
    authToggleBtn.addEventListener('click', () => {
      if (authCollapse) {
        const isHidden = authCollapse.classList.toggle('hidden');
        if (authArrow) authArrow.textContent = isHidden ? '▼' : '▲';
      }
    });
  }

  // Auth tabs switching
  authTabBtns.forEach(btn => {
    if (!btn.dataset.bound) {
      btn.dataset.bound = 'true';
      btn.addEventListener('click', () => {
        authTabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.authMode || 'guest';
        testerSelectedAuthMode = mode;

        document.querySelectorAll('.tester-auth-pane').forEach(p => p.classList.add('hidden'));
        const activePane = document.getElementById(`tester-pane-${mode}`);
        if (activePane) activePane.classList.remove('hidden');

        if (authPill) {
          const pillLabels = {
            guest: 'Guest (Public)',
            credentials: 'Credentials',
            session: 'Session / Token',
            auto_signup: 'Auto-Signup'
          };
          authPill.textContent = pillLabels[mode] || mode;
          authPill.className = `tester-badge-pill ${mode === 'guest' ? 'grey' : 'amber'}`;
        }
      });
    }
  });

  if (runBtn && !runBtn.dataset.bound) {
    runBtn.dataset.bound = 'true';
    runBtn.addEventListener('click', handleStartWebsiteTest);
  }

  if (urlInput && !urlInput.dataset.bound) {
    urlInput.dataset.bound = 'true';
    urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleStartWebsiteTest();
    });
  }

  if (refreshBtn && !refreshBtn.dataset.bound) {
    refreshBtn.dataset.bound = 'true';
    refreshBtn.addEventListener('click', loadWebsiteTestsList);
  }

  if (rerunBtn && !rerunBtn.dataset.bound) {
    rerunBtn.dataset.bound = 'true';
    rerunBtn.addEventListener('click', () => {
      if (currentTesterTestId) rerunWebsiteTest(currentTesterTestId);
    });
  }

  if (deleteBtn && !deleteBtn.dataset.bound) {
    deleteBtn.dataset.bound = 'true';
    deleteBtn.addEventListener('click', () => {
      if (currentTesterTestId) deleteWebsiteTest(currentTesterTestId);
    });
  }

  filterPills.forEach((pill) => {
    if (!pill.dataset.bound) {
      pill.dataset.bound = 'true';
      pill.addEventListener('click', () => {
        filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        testerActiveFilter = pill.dataset.filter || 'all';
        renderTesterFindings();
      });
    }
  });

  loadWebsiteTestsList();
}

function getTesterAuthConfig() {
  const mode = testerSelectedAuthMode || 'guest';
  if (mode === 'guest') return { mode: 'guest' };

  if (mode === 'credentials') {
    const loginUrl = (document.getElementById('tester-cred-login-url')?.value || '').trim();
    const identifier = (document.getElementById('tester-cred-identifier')?.value || '').trim();
    const password = (document.getElementById('tester-cred-password')?.value || '').trim();
    const otpOrPin = (document.getElementById('tester-cred-otp')?.value || '').trim();

    if (!identifier || !password) {
      throw new Error('Please enter both Email/Username and Password for credential login.');
    }
    return { mode: 'credentials', loginUrl, identifier, password, otpOrPin };
  }

  if (mode === 'session') {
    const cookiesInput = (document.getElementById('tester-session-cookies')?.value || '').trim();
    const localStorageInput = (document.getElementById('tester-session-localstorage')?.value || '').trim();
    const bearerToken = (document.getElementById('tester-session-bearer')?.value || '').trim();

    if (!cookiesInput && !localStorageInput && !bearerToken) {
      throw new Error('Please provide at least one session token, cookie, or localStorage entry.');
    }
    return { mode: 'session', cookiesInput, localStorageInput, bearerToken };
  }

  if (mode === 'auto_signup') {
    const signupUrl = (document.getElementById('tester-signup-url')?.value || '').trim();
    return { mode: 'auto_signup', signupUrl };
  }

  return { mode: 'guest' };
}

async function handleStartWebsiteTest() {
  const urlInput = document.getElementById('tester-url-input');
  const runBtn = document.getElementById('tester-run-btn');
  const rawUrl = (urlInput ? urlInput.value : '').trim();

  if (!rawUrl) {
    alert('Please enter a target website URL to test.');
    return;
  }

  let authConfig = null;
  try {
    authConfig = getTesterAuthConfig();
  } catch (authErr) {
    alert(authErr.message);
    return;
  }

  try {
    if (runBtn) {
      runBtn.disabled = true;
      runBtn.innerHTML = '<span>Dispatching...</span>';
    }

    const res = await apiFetch('/api/website-tester', {
      method: 'POST',
      body: JSON.stringify({ url: rawUrl, authConfig })
    });

    if (res && res.testId) {
      currentTesterTestId = res.testId;
      if (urlInput) urlInput.value = '';
      loadWebsiteTestsList();
      selectWebsiteTest(res.testId);
    }
  } catch (err) {
    alert('Failed to start website test: ' + err.message);
  } finally {
    if (runBtn) {
      runBtn.disabled = false;
      runBtn.innerHTML = '<span>Run Real-Browser Audit</span>';
    }
  }
}

async function loadWebsiteTestsList() {
  const listEl = document.getElementById('tester-history-list');
  if (!listEl) return;

  try {
    const res = await apiFetch('/api/website-tester');
    const tests = res?.tests || [];

    if (!tests.length) {
      listEl.innerHTML = '<div class="empty-msg">No audits yet. Run your first real-browser test above.</div>';
      return;
    }

    listEl.innerHTML = tests.map(t => {
      const isSelected = t.testId === currentTesterTestId;
      const statusBadge = t.status === 'done'
        ? '<span class="tester-badge-pill green">Done</span>'
        : (t.status === 'failed' ? '<span class="tester-badge-pill red">Failed</span>' : '<span class="tester-badge-pill amber animate-pulse">Running</span>');
      
      const findingsCount = Array.isArray(t.findings) ? t.findings.length : 0;

      return `
        <div class="tester-history-item ${isSelected ? 'active' : ''}" data-testid="${escHtml(t.testId)}">
          <div class="tester-item-top">
            <span class="tester-item-url" title="${escHtml(t.url)}">${escHtml(t.url)}</span>
            ${statusBadge}
          </div>
          <div class="tester-item-sub">
            <span>${fmtDate(t.startedAt)}</span>
            <span>• ${findingsCount} findings</span>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('.tester-history-item').forEach(item => {
      item.addEventListener('click', () => {
        selectWebsiteTest(item.dataset.testid);
      });
    });

    if (!currentTesterTestId && tests.length > 0) {
      selectWebsiteTest(tests[0].testId);
    }
  } catch (err) {
    listEl.innerHTML = `<div class="empty-msg">Error loading history: ${escHtml(err.message)}</div>`;
  }
}

async function selectWebsiteTest(testId) {
  currentTesterTestId = testId;

  // Highlight in list
  document.querySelectorAll('.tester-history-item').forEach(el => {
    el.classList.toggle('active', el.dataset.testid === testId);
  });

  if (testerPollTimer) {
    clearInterval(testerPollTimer);
    testerPollTimer = null;
  }

  await pollWebsiteTestStatus(testId);
}

async function pollWebsiteTestStatus(testId) {
  try {
    const data = await apiFetch(`/api/website-tester/${encodeURIComponent(testId)}`);
    renderWebsiteTestDetail(data);

    // If still in progress, continue polling every 5s (only while view & tab are visible)
    if (data.status === 'waking_worker' || data.status === 'running') {
      if (!testerPollTimer) {
        testerPollTimer = setInterval(() => {
          const view = document.getElementById('view-website-tester');
          if (currentTesterTestId === testId && view?.classList.contains('active')) {
            if (document.visibilityState !== 'hidden') pollWebsiteTestStatus(testId);
          } else {
            clearInterval(testerPollTimer);
            testerPollTimer = null;
          }
        }, 5000);
      }
    } else {
      if (testerPollTimer) {
        clearInterval(testerPollTimer);
        testerPollTimer = null;
      }
      loadWebsiteTestsList(); // Refresh badge state
    }
  } catch (err) {
    console.warn('[websiteTester] Polling error:', err.message);
  }
}

function renderWebsiteTestDetail(test) {
  currentTesterTestRecord = test;
  const emptyEl = document.getElementById('tester-detail-empty');
  const contentEl = document.getElementById('tester-detail-content');
  const coldNoticeEl = document.getElementById('tester-cold-notice');
  const progressContainerEl = document.getElementById('tester-progress-container');
  const progressLabelEl = document.getElementById('tester-progress-phase-label');
  const progressPctEl = document.getElementById('tester-progress-percentage');
  const progressFillEl = document.getElementById('tester-progress-fill');

  if (!test) {
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (contentEl) contentEl.classList.add('hidden');
    return;
  }

  if (emptyEl) emptyEl.classList.add('hidden');
  if (contentEl) contentEl.classList.remove('hidden');

  // Cold Start Banner
  if (test.status === 'waking_worker') {
    if (coldNoticeEl) coldNoticeEl.classList.remove('hidden');
  } else {
    if (coldNoticeEl) coldNoticeEl.classList.add('hidden');
  }

  // Progress Bar
  const isRunning = test.status === 'waking_worker' || test.status === 'running';
  if (isRunning && test.progress) {
    if (progressContainerEl) progressContainerEl.classList.remove('hidden');
    const done = Number(test.progress.done) || 0;
    const total = Number(test.progress.total) || 6;
    const pct = Math.min(100, Math.max(5, Math.round((done / total) * 100)));

    if (progressLabelEl) progressLabelEl.textContent = test.progress.label || 'Auditing website...';
    if (progressPctEl) progressPctEl.textContent = `${pct}%`;
    if (progressFillEl) progressFillEl.style.width = `${pct}%`;
  } else {
    if (progressContainerEl) progressContainerEl.classList.add('hidden');
  }

  // Header Details
  const titleEl = document.getElementById('tester-detail-title');
  const metaEl = document.getElementById('tester-detail-meta');
  const pdfBtn = document.getElementById('tester-download-pdf-btn');

  const authSum = test.authSummary || {};
  let authPillHtml = '';
  if (authSum.authenticated) {
    authPillHtml = `<span class="tester-badge-pill green" title="Post-login dashboard explored">Authenticated Dashboard Audit (${escHtml(authSum.dashboardViewsFound || 0)} views)</span>`;
  } else if (authSum.mode && authSum.mode !== 'guest') {
    authPillHtml = `<span class="tester-badge-pill amber" title="${escHtml(authSum.authError || 'Could not authenticate')}">Auth Incomplete — Fell Back to Public Crawl</span>`;
  } else {
    authPillHtml = `<span class="tester-badge-pill grey">Public Audit</span>`;
  }

  // Page coverage summary & audited URLs list
  const totalDiscovered = test.site?.pageCount || 1;
  const auditedPagesList = (test.evidence?.domAudits || []).map(d => d.pageUrl).filter(Boolean);
  const auditedUniquePages = Array.from(new Set(auditedPagesList));
  const auditedCount = auditedUniquePages.length || (test.evidence?.screenshots ? Math.max(1, Math.round(test.evidence.screenshots.length / 2)) : 1);

  // Check Axe and Visual AI presence in evidence / findings
  const hasAxe = (test.evidence?.domAudits || []).some(d => d.audit?.axe && d.audit.axe.violationsCount > 0);
  const axeViolationsTotal = (test.evidence?.domAudits || []).reduce((acc, d) => acc + (d.audit?.axe?.violationsCount || 0), 0);
  const hasVisionFindings = (test.findings || []).some(f => f.category === 'visual-defect');

  let axeBadgeHtml = '';
  if (hasAxe || axeViolationsTotal > 0) {
    axeBadgeHtml = ` • <span class="tester-badge-pill amber" title="WCAG 2.1 AA Violations detected by Axe-Core">Axe-Core WCAG (${axeViolationsTotal} issues)</span>`;
  } else if (test.status === 'done') {
    axeBadgeHtml = ` • <span class="tester-badge-pill green" title="WCAG 2.1 AA Compliant">WCAG 2.1 Audited</span>`;
  }

  let visionBadgeHtml = '';
  if (hasVisionFindings || (test.evidence?.screenshots && test.evidence.screenshots.length > 0)) {
    visionBadgeHtml = ` • <span class="tester-badge-pill accent" title="Multimodal Vision AI evaluated visual presentation">Vision AI Triaged</span>`;
  }

  let auditedListHtml = '';
  if (auditedUniquePages.length > 0) {
    auditedListHtml = `
      <details class="tester-coverage-details" style="margin-top: 6px; font-size: 12px; color: var(--text-dim, #888);">
        <summary style="cursor: pointer; text-decoration: underline;">View all ${auditedUniquePages.length} audited URLs (Tier 1 Deep + Tier 2 Sweep)</summary>
        <ul style="margin: 6px 0 0 16px; padding: 0; max-height: 140px; overflow-y: auto;">
          ${auditedUniquePages.map(u => `<li><a href="${escHtml(sanitizeHref(u))}" target="_blank" rel="noopener noreferrer" style="color: var(--accent, #6366f1); word-break: break-all;">${escHtml(u)}</a></li>`).join('')}
        </ul>
      </details>
    `;
  }

  if (titleEl) titleEl.textContent = test.site?.title || test.url;
  if (metaEl) {
    metaEl.innerHTML = `
      <div>
        <span><a href="${escHtml(sanitizeHref(test.url))}" target="_blank" rel="noopener noreferrer">${escHtml(test.url)}</a></span> • 
        <span>Started: ${fmtDate(test.startedAt)}</span> • 
        <span>Status: <strong>${escHtml(test.status)}</strong></span> • 
        <span><strong>${escHtml(totalDiscovered)}</strong> Discovered Pages (<strong>${escHtml(auditedCount)}</strong> Audited Deep + Sweep)</span> • 
        ${authPillHtml}
        ${axeBadgeHtml}
        ${visionBadgeHtml}
      </div>
      ${auditedListHtml}
    `;
  }

  if (pdfBtn) {
    pdfBtn.classList.remove('hidden');
    pdfBtn.href = `/api/website-tester/${encodeURIComponent(test.testId)}/pdf`;
    if (!pdfBtn.dataset.boundFetch) {
      pdfBtn.dataset.boundFetch = 'true';
      pdfBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        const activeTest = currentTesterTestRecord || test;
        const activeTestId = activeTest?.testId || currentTesterTestId;
        if (!activeTestId) return;

        const originalText = pdfBtn.innerHTML;
        pdfBtn.innerHTML = '<span>Generating PDF...</span>';
        pdfBtn.style.pointerEvents = 'none';
        try {
          const user = auth.currentUser;
          const token = user ? await user.getIdToken() : '';
          const urlWithFallback = token 
            ? `/api/website-tester/${encodeURIComponent(activeTestId)}/pdf?token=${encodeURIComponent(token)}`
            : `/api/website-tester/${encodeURIComponent(activeTestId)}/pdf`;

          const res = await fetch(urlWithFallback, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });

          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(errJson.error || `HTTP ${res.status}`);
          }

          const blob = await res.blob();
          const blobUrl = URL.createObjectURL(blob);
          const safeName = (activeTest?.site?.title || activeTest?.url || 'Website_Audit_Report').replace(/[^a-zA-Z0-9_-]/g, '_');
          triggerDownload(blobUrl, `Bob_Website_Audit_${safeName}.pdf`, 3000);

          pdfBtn.innerHTML = '<span>Downloaded!</span>';
          setTimeout(() => { pdfBtn.innerHTML = originalText; }, 2000);
        } catch (downloadErr) {
          console.error('[websiteTester] PDF download error:', downloadErr);
          alert('Failed to download PDF report: ' + downloadErr.message);
          pdfBtn.innerHTML = originalText;
        } finally {
          pdfBtn.style.pointerEvents = 'auto';
        }
      });
    }
  }

  // Executive Summary & Purpose
  const summaryEl = document.getElementById('tester-summary-text');
  const journeysBox = document.getElementById('tester-journeys-box');

  if (summaryEl) {
    summaryEl.textContent = test.summary || (isRunning ? 'Real-browser audit is actively in progress...' : (test.error ? `Failed: ${test.error}` : 'No summary generated.'));
  }

  if (journeysBox) {
    const journeys = test.purpose?.primaryUserJourneys || [];
    journeysBox.innerHTML = journeys.map(j => `<span class="tester-tag-pill">${escHtml(j)}</span>`).join('');
  }

  // Claim vs Reality Matrix
  const matrixBox = document.getElementById('tester-claim-matrix');
  if (matrixBox) {
    const matrix = test.claimMatrix || [];
    if (matrix.length) {
      matrixBox.innerHTML = matrix.map(m => {
        const vClass = m.verdict === 'VERIFIED' ? 'green' : (m.verdict === 'DISPROVEN' ? 'red' : 'amber');
        return `
          <div class="tester-matrix-card">
            <div class="tester-matrix-head">
              <span class="tester-matrix-claim">"${escHtml(m.claim)}"</span>
              <span class="tester-badge-pill ${vClass}">${escHtml(m.verdict)}</span>
            </div>
            <p class="tester-matrix-reason">${escHtml(m.reasoning)}</p>
            ${m.businessImpact ? `<div class="tester-matrix-impact"><strong>Impact:</strong> ${escHtml(m.businessImpact)}</div>` : ''}
          </div>
        `;
      }).join('');
    } else {
      matrixBox.innerHTML = `<div class="empty-msg">${isRunning ? 'Analyzing marketing claims vs network evidence...' : 'No explicit marketing claims verified.'}</div>`;
    }
  }

  // Findings
  testerFindingsCache = Array.isArray(test.findings) ? test.findings : [];
  renderTesterFindings();

  // Evidence Gallery (Cloudinary Screenshots)
  const galleryEl = document.getElementById('tester-evidence-gallery');
  if (galleryEl) {
    const shots = test.evidence?.screenshots || [];
    if (shots.length) {
      galleryEl.innerHTML = shots.map(s => `
        <div class="tester-gallery-item">
          <a href="${escHtml(sanitizeHref(s.url))}" target="_blank" rel="noopener noreferrer">
            <img src="${escHtml(s.url)}" alt="${escHtml(s.label || 'Screenshot')}" loading="lazy" />
          </a>
          <div class="tester-gallery-caption">
            <strong>${escHtml(s.label || 'Screenshot')}</strong>
            <span>${escHtml(s.viewport || '')}</span>
          </div>
        </div>
      `).join('');
    } else {
      galleryEl.innerHTML = `<div class="empty-msg">${isRunning ? 'Capturing WebP screenshots in Playwright...' : 'No screenshots captured.'}</div>`;
    }
  }
}

function renderTesterFindings() {
  const listEl = document.getElementById('tester-findings-list');
  if (!listEl) return;

  let items = testerFindingsCache || [];
  if (testerActiveFilter !== 'all') {
    items = items.filter(f => (f.category || '').toLowerCase() === testerActiveFilter.toLowerCase());
  }

  if (!items.length) {
    listEl.innerHTML = '<div class="empty-msg">No findings in this category.</div>';
    return;
  }

  listEl.innerHTML = items.map((f, i) => {
    const sevColor = f.severity === 'critical' || f.severity === 'high' ? 'red' : (f.severity === 'medium' ? 'amber' : 'green');
    return `
      <div class="tester-finding-card">
        <div class="tester-finding-head">
          <div>
            <span class="tester-badge-pill ${sevColor}">${escHtml(f.severity ? f.severity.toUpperCase() : 'MEDIUM')}</span>
            <span class="tester-badge-pill grey">${escHtml(f.category ? f.category.toUpperCase() : 'DEFECT')}</span>
            <strong class="tester-finding-title">${escHtml(f.title)}</strong>
          </div>
          <span class="tester-finding-url">${escHtml(f.url || '')}</span>
        </div>
        <div class="tester-finding-body">
          <div class="tester-finding-row">
            <span class="tester-lbl">Expected:</span>
            <span>${escHtml(f.expected || 'N/A')}</span>
          </div>
          <div class="tester-finding-row">
            <span class="tester-lbl">Actual:</span>
            <span>${escHtml(f.actual || 'N/A')}</span>
          </div>
          ${f.evidence ? `<div class="tester-finding-row"><span class="tester-lbl">Evidence:</span><code class="tester-code">${escHtml(f.evidence)}</code></div>` : ''}
          ${f.rootCause ? `<div class="tester-finding-row"><span class="tester-lbl">Root Cause:</span><span>${escHtml(f.rootCause)}</span></div>` : ''}
          ${f.fixRecommendation ? `<div class="tester-finding-row tester-fix-box"><span class="tester-lbl">Fix Guidance:</span><span>${escHtml(f.fixRecommendation)}</span></div>` : ''}
        </div>
        ${f.screenshotUrl ? `
          <div class="tester-finding-shot">
            <a href="${escHtml(sanitizeHref(f.screenshotUrl))}" target="_blank" rel="noopener noreferrer">
              <img src="${escHtml(f.screenshotUrl)}" alt="Bug evidence" />
            </a>
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

async function rerunWebsiteTest(testId) {
  if (!confirm('Re-run this website test from scratch?')) return;
  try {
    const res = await apiFetch(`/api/website-tester/${encodeURIComponent(testId)}/rerun`, { method: 'POST' });
    if (res && res.testId) {
      loadWebsiteTestsList();
      selectWebsiteTest(res.testId);
    }
  } catch (err) {
    alert('Failed to re-run test: ' + err.message);
  }
}

async function deleteWebsiteTest(testId) {
  if (!confirm('Are you sure you want to delete this test audit?')) return;
  try {
    await apiFetch(`/api/website-tester/${encodeURIComponent(testId)}`, { method: 'DELETE' });
    currentTesterTestId = null;
    currentTesterTestRecord = null;
    loadWebsiteTestsList();
    renderWebsiteTestDetail(null);
  } catch (err) {
    alert('Failed to delete test: ' + err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// REEL KNOWLEDGE WEB — OBSIDIAN MIND MAP WORKSPACE
// ═══════════════════════════════════════════════════════════════════════════

const RW_DYNAMIC_PALETTE = [
  '#4f7df3', '#22c55e', '#6b93f8', '#f59e0b',
  '#93b4fa', '#ef4444', '#14b8a6', '#84cc16',
  '#f97316', '#6366f1', '#60a5fa', '#34d399',
];

const RW_DOMAIN_COLORS = {
  'frontend': '#4f7df3',
  'backend': '#22c55e',
  'ai-ml': '#6b93f8',
  'ai-agents': '#93b4fa',
  'devops': '#f59e0b',
  'mobile': '#60a5fa',
  'design-ui': '#34d399',
  'security': '#ef4444',
  'tools': '#14b8a6',
  'resume': '#f59e0b',
  'books': '#84cc16',
};

function rwDomainColor(domain) {
  const key = String(domain || 'general').toLowerCase();
  if (RW_DOMAIN_COLORS[key]) return RW_DOMAIN_COLORS[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = ((hash << 5) - hash) + key.charCodeAt(i);
  return RW_DYNAMIC_PALETTE[Math.abs(hash) % RW_DYNAMIC_PALETTE.length];
}

function renderReelDomainPills(nodes = []) {
  const wrap = document.getElementById('rw-domain-pills');
  if (!wrap) return;

  const counts = new Map();
  for (const n of nodes) {
    const dom = String(n.domain || 'general').toLowerCase();
    counts.set(dom, (counts.get(dom) || 0) + 1);
  }
  const domains = Array.from(counts.keys()).sort();
  if (rwFilterDomain !== 'all' && !counts.has(rwFilterDomain)) {
    rwFilterDomain = 'all';
  }

  const pillsHtml = [
    `<button type="button" class="rw-domain-pill ${rwFilterDomain === 'all' ? 'active' : ''}" data-domain="all">All (${nodes.length})</button>`,
    ...domains.map((dom) => {
      const label = dom.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      const active = rwFilterDomain === dom ? 'active' : '';
      return `<button type="button" class="rw-domain-pill ${active}" data-domain="${escHtml(dom)}">${escHtml(label)} (${counts.get(dom)})</button>`;
    }),
  ].join('');

  wrap.innerHTML = pillsHtml;
  wrap.querySelectorAll('.rw-domain-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      rwFilterDomain = btn.dataset.domain || 'all';
      wrap.querySelectorAll('.rw-domain-pill').forEach((b) => b.classList.toggle('active', b === btn));
      if (!rwActiveHubId) renderReelHubGrid();
    });
  });
}

let rwInitialized = false;
let rwGraphData = { nodes: [], edges: [], sources: [], jobs: [], stats: {} };
let rwActiveHubId = null;
let rwSimNodes = [];
let rwSimEdges = [];
let rwSelectedNodeId = null;
let rwHoveredNodeId = null;
let rwFilterDomain = 'all';
let rwSearchTerm = '';
let rwPollTimer = null;
let rwPendingFallbackJob = null;
let rwNeedsHqRefresh = false;
let rwLastFittedCount = -1;

// Camera & Physics state
const rwCam = { x: 0, y: 0, scale: 1 };
let rwAnimId = null;
let rwDragNode = null;
let rwIsPanning = false;
let rwPanStart = { x: 0, y: 0 };
let rwDidDrag = false;
let rwPhysicsEnergy = 1;

function initReelWebWorkspace() {
  if (!rwInitialized) {
    rwInitialized = true;
    setupReelWebBindings();
    setupReelCanvasInteraction();
  }
  loadReelWebGraph();
}

function setupReelWebBindings() {
  const ingestBtn = document.getElementById('rw-ingest-btn');
  const urlInput = document.getElementById('rw-url-input');
  const refreshBtn = document.getElementById('rw-refresh-btn');
  const mp4Input = document.getElementById('rw-mp4-fallback-input');
  const searchInput = document.getElementById('rw-graph-search');
  const domainPills = document.getElementById('rw-domain-pills');

  ingestBtn?.addEventListener('click', submitReelUrls);
  urlInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitReelUrls();
    }
  });
  refreshBtn?.addEventListener('click', () => loadReelWebGraph());
  document.getElementById('rw-rebuild-btn')?.addEventListener('click', rebuildReelMindMap);

  mp4Input?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadMp4FallbackFile(file, rwPendingFallbackJob);
    rwPendingFallbackJob = null;
    e.target.value = '';
  });

  searchInput?.addEventListener('input', (e) => {
    rwSearchTerm = String(e.target.value || '').trim().toLowerCase();
    if (!rwActiveHubId) renderReelHubGrid();
  });

  document.getElementById('rw-hub-back-btn')?.addEventListener('click', exitReelMainBox);
  document.getElementById('rw-hub-inspect-btn')?.addEventListener('click', () => {
    if (rwActiveHubId) openReelNodeInspector(rwActiveHubId);
  });

  domainPills?.querySelectorAll('.rw-domain-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      rwFilterDomain = btn.dataset.domain || 'all';
      domainPills.querySelectorAll('.rw-domain-pill').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  document.getElementById('rw-zoom-in')?.addEventListener('click', () => { rwCam.scale = Math.min(3.5, rwCam.scale * 1.22); });
  document.getElementById('rw-zoom-out')?.addEventListener('click', () => { rwCam.scale = Math.max(0.25, rwCam.scale / 1.22); });
  document.getElementById('rw-zoom-fit')?.addEventListener('click', fitReelGraphToScreen);
  document.getElementById('rw-reheat')?.addEventListener('click', () => { rwPhysicsEnergy = 1; });

  document.getElementById('rw-insp-expand')?.addEventListener('click', () => {
    const grid = document.querySelector('#view-reel-web .rw-workspace-grid');
    const btn = document.getElementById('rw-insp-expand');
    if (!grid || !btn) return;
    const expanded = grid.classList.toggle('is-reader-expanded');
    btn.classList.toggle('active', expanded);
    btn.setAttribute('aria-pressed', expanded ? 'true' : 'false');
    grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!expanded) setTimeout(() => fitReelGraphToScreen(), 150);
  });

  document.getElementById('rw-insp-close')?.addEventListener('click', () => {
    rwSelectedNodeId = null;
    document.getElementById('rw-inspector')?.classList.add('hidden');
    const grid = document.querySelector('#view-reel-web .rw-workspace-grid');
    const btn = document.getElementById('rw-insp-expand');
    if (grid) grid.classList.remove('is-reader-expanded');
    if (btn) {
      btn.classList.remove('active');
      btn.setAttribute('aria-pressed', 'false');
    }
  });

  document.getElementById('rw-insp-delete')?.addEventListener('click', async () => {
    if (!rwSelectedNodeId) return;
    if (!confirm('Delete this Mind Map node and its links?')) return;
    try {
      await apiFetch(`/api/reel-web/nodes/${encodeURIComponent(rwSelectedNodeId)}`, { method: 'DELETE' });
      rwSelectedNodeId = null;
      document.getElementById('rw-inspector')?.classList.add('hidden');
      await loadReelWebGraph();
    } catch (err) {
      alert('Failed to delete node: ' + err.message);
    }
  });

  document.getElementById('rw-insp-status-pills')?.querySelectorAll('.rw-status-pill').forEach((pill) => {
    pill.addEventListener('click', async () => {
      if (!rwSelectedNodeId) return;
      const status = pill.dataset.status;
      try {
        await apiFetch(`/api/reel-web/nodes/${encodeURIComponent(rwSelectedNodeId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ studyStatus: status }),
        });
        document.querySelectorAll('#rw-insp-status-pills .rw-status-pill').forEach((p) =>
          p.classList.toggle('active', p.dataset.status === status)
        );
        const simNode = rwSimNodes.find((n) => n.id === rwSelectedNodeId);
        if (simNode) simNode.studyStatus = status;
      } catch (err) {
        alert('Status update failed: ' + err.message);
      }
    });
  });

  setupGrandChatBindings();
  setupReelResourcesModalBindings();
}

let rwResModalTab = 'links';
let rwResSearchTerm = '';

function rwNormalizeResourceKey(urlStr) {
  const raw = String(urlStr || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const cleanPath = u.pathname.replace(/\/+$/, '');
    if (host === 'github.com') {
      const m = cleanPath.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/i);
      if (m) return `github:${m[1].toLowerCase()}/${m[2].toLowerCase()}`;
    }
    const params = new URLSearchParams(u.search);
    for (const key of Array.from(params.keys())) {
      if (/^(utm_|ref$|fbclid$|igshid$|source$)/i.test(key)) params.delete(key);
    }
    const qs = params.toString();
    return `${host}${cleanPath.toLowerCase()}${qs ? `?${qs}` : ''}`;
  } catch {
    return raw.toLowerCase().replace(/\/+$/, '');
  }
}

function rwIsGithubResource(r) {
  if (!r) return false;
  if (r.type === 'github') return true;
  return /^https?:\/\/(?:www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/i.test(String(r.url || ''));
}

function getReelResourcesCatalog() {
  const serverCat = rwGraphData?.resourcesCatalog;
  const rawList = [];
  if (serverCat && (Array.isArray(serverCat.links) || Array.isArray(serverCat.repos))) {
    for (const item of [...(serverCat.links || []), ...(serverCat.repos || [])]) {
      rawList.push(item);
    }
  } else {
    const nodes = rwGraphData?.nodes || [];
    const ordered = [...nodes.filter((n) => !n.isDomainHub), ...nodes.filter((n) => n.isDomainHub)];
    for (const n of ordered) {
      for (const r of (n.resources || [])) {
        rawList.push({ ...r, nodeId: n.id, nodeLabel: n.label, domain: n.domain || 'general' });
      }
    }
    for (const s of (rwGraphData?.sources || [])) {
      for (const r of (s.externalResources || [])) {
        rawList.push({ ...r, nodeId: (s.linkedNodeIds || [])[0] || null, nodeLabel: s.title || s.shortcode || 'Saved Reel', domain: 'general' });
      }
    }
  }

  // Strictly deduplicate by canonical URL/repo key
  const deduped = new Map();
  for (const r of rawList) {
    const k = rwNormalizeResourceKey(r?.url);
    if (!k) continue;
    const prev = deduped.get(k);
    if (!prev) {
      deduped.set(k, { ...r, type: rwIsGithubResource(r) ? 'github' : 'website' });
    } else {
      const betterSummary = String(r.summary || '').trim().length > String(prev.summary || '').trim().length
        ? r.summary
        : prev.summary;
      deduped.set(k, {
        ...prev,
        ...r,
        type: rwIsGithubResource(r) || rwIsGithubResource(prev) ? 'github' : 'website',
        summary: betterSummary,
        nodeId: prev.nodeId || r.nodeId || null,
        nodeLabel: prev.nodeLabel || r.nodeLabel || '',
      });
    }
  }

  const all = Array.from(deduped.values());
  return {
    links: all.filter((r) => !rwIsGithubResource(r)),
    repos: all.filter((r) => rwIsGithubResource(r)),
  };
}

function setupReelResourcesModalBindings() {
  const modal = document.getElementById('rw-resources-modal');
  const closeBtn = document.getElementById('rw-res-modal-close');
  const linksBtn = document.getElementById('rw-stat-links');
  const reposBtn = document.getElementById('rw-stat-repos');
  const searchInput = document.getElementById('rw-res-search');

  linksBtn?.addEventListener('click', () => openReelResourcesModal('links'));
  reposBtn?.addEventListener('click', () => openReelResourcesModal('repos'));
  closeBtn?.addEventListener('click', () => modal?.classList.add('hidden'));
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.add('hidden');
  });

  document.getElementById('rw-res-tabs')?.querySelectorAll('.rw-res-tab').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      rwResModalTab = tabBtn.dataset.tab || 'links';
      renderReelResourcesModal();
    });
  });

  searchInput?.addEventListener('input', (e) => {
    rwResSearchTerm = String(e.target.value || '').trim().toLowerCase();
    renderReelResourcesModal();
  });
}

function openReelResourcesModal(initialTab = 'links') {
  const modal = document.getElementById('rw-resources-modal');
  if (!modal) return;
  rwResModalTab = initialTab;
  rwResSearchTerm = '';
  const searchInput = document.getElementById('rw-res-search');
  if (searchInput) searchInput.value = '';
  modal.classList.remove('hidden');
  renderReelResourcesModal();
}

function renderReelResourcesModal() {
  const { links, repos } = getReelResourcesCatalog();
  const allCount = links.length + repos.length;

  const linksN = document.getElementById('rw-res-tab-links-n');
  const reposN = document.getElementById('rw-res-tab-repos-n');
  const allN = document.getElementById('rw-res-tab-all-n');
  if (linksN) linksN.textContent = String(links.length);
  if (reposN) reposN.textContent = String(repos.length);
  if (allN) allN.textContent = String(allCount);

  document.getElementById('rw-res-tabs')?.querySelectorAll('.rw-res-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === rwResModalTab);
  });

  const pool = rwResModalTab === 'repos'
    ? repos
    : (rwResModalTab === 'all' ? [...repos, ...links] : links);

  const filtered = rwResSearchTerm
    ? pool.filter((r) => {
        const hay = `${r.title || ''} ${r.url || ''} ${r.summary || ''} ${r.nodeLabel || ''} ${r.language || ''}`.toLowerCase();
        return hay.includes(rwResSearchTerm);
      })
    : pool;

  const listEl = document.getElementById('rw-res-modal-list');
  if (!listEl) return;

  if (!filtered.length) {
    listEl.innerHTML = `<div class="empty-msg">No ${rwResModalTab === 'repos' ? 'GitHub repositories' : (rwResModalTab === 'links' ? 'web links' : 'resources')} found${rwResSearchTerm ? ' matching your search' : ''}.</div>`;
    return;
  }

  listEl.innerHTML = filtered.map((r) => {
    const isGh = rwIsGithubResource(r);
    const shortDesc = String(r.summary || r.setupHint || (r.nodeLabel ? `Discussed in ${r.nodeLabel}.` : '')).trim();
    const metaBadges = [];
    if (isGh) {
      metaBadges.push(`<span class="rw-res-type-badge">GitHub${r.stars ? ` · ★ ${Number(r.stars).toLocaleString()}` : ''}${r.language ? ` · ${escHtml(r.language)}` : ''}</span>`);
    } else {
      metaBadges.push('<span class="rw-res-type-badge">Web Link</span>');
    }
    if (r.nodeId && r.nodeLabel) {
      metaBadges.push(`<button type="button" class="rw-res-node-jump" data-jump-node="${escHtml(r.nodeId)}" title="Open node in Mind Map">${escHtml(r.nodeLabel)}</button>`);
    }
    return `
      <div class="rw-res-row">
        <div class="rw-res-row-top">
          <a class="rw-res-row-link" href="${escHtml(sanitizeHref(r.url))}" target="_blank" rel="noopener noreferrer">
            <span>${escHtml(r.title || r.url)}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>
          <div class="rw-res-row-badges">${metaBadges.join('')}</div>
        </div>
        <div class="rw-res-row-url">${escHtml(r.url)}</div>
        ${shortDesc ? `<div class="rw-res-row-desc">${escHtml(shortDesc)}</div>` : ''}
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-jump-node]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nid = btn.dataset.jumpNode;
      document.getElementById('rw-resources-modal')?.classList.add('hidden');
      if (nid) openReelNodeInspector(nid);
    });
  });
}

let rwGrandHistory = [];

function setupGrandChatBindings() {
  const modal = document.getElementById('rw-grand-chat');
  const openBtn = document.getElementById('rw-grand-chat-open');
  const closeBtn = document.getElementById('rw-grand-close');
  const clearBtn = document.getElementById('rw-grand-clear');
  const sendBtn = document.getElementById('rw-grand-send');
  const input = document.getElementById('rw-grand-input');
  const msgs = document.getElementById('rw-grand-messages');

  openBtn?.addEventListener('click', () => {
    modal?.classList.remove('hidden');
    setTimeout(() => input?.focus(), 80);
  });

  closeBtn?.addEventListener('click', () => {
    modal?.classList.add('hidden');
  });

  clearBtn?.addEventListener('click', () => {
    rwGrandHistory = [];
    const emptyEl = document.getElementById('rw-grand-empty');
    if (msgs) {
      Array.from(msgs.querySelectorAll('.rw-grand-msg')).forEach((el) => el.remove());
      if (emptyEl) emptyEl.classList.remove('hidden');
    }
  });

  document.querySelectorAll('.rw-grand-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (input) input.value = chip.dataset.q || chip.textContent;
      sendGrandChatMessage();
    });
  });

  sendBtn?.addEventListener('click', sendGrandChatMessage);
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendGrandChatMessage();
    }
  });
}

async function sendGrandChatMessage() {
  const input = document.getElementById('rw-grand-input');
  const sendBtn = document.getElementById('rw-grand-send');
  const msgs = document.getElementById('rw-grand-messages');
  const emptyEl = document.getElementById('rw-grand-empty');
  const modal = document.getElementById('rw-grand-chat');
  const q = String(input?.value || '').trim();
  if (!q || !msgs) return;

  if (emptyEl) emptyEl.classList.add('hidden');
  input.value = '';
  if (sendBtn) sendBtn.disabled = true;

  const userBubble = document.createElement('div');
  userBubble.className = 'rw-grand-msg is-user';
  userBubble.textContent = q;
  msgs.appendChild(userBubble);

  const botBubble = document.createElement('div');
  botBubble.className = 'rw-grand-msg is-assistant';
  botBubble.innerHTML = '<span style="color:var(--text3);">Scanning all Mind Map nodes &amp; resources...</span>';
  msgs.appendChild(botBubble);
  msgs.scrollTop = msgs.scrollHeight;

  try {
    const res = await apiFetch('/api/reel-web/ask-all', {
      method: 'POST',
      body: JSON.stringify({ question: q, history: rwGrandHistory }),
    });

    rwGrandHistory.push({ role: 'user', content: q });
    rwGrandHistory.push({ role: 'assistant', content: res.answer || '' });

    const refs = Array.isArray(res.usedNodes) ? res.usedNodes : [];
    const refsHtml = refs.length ? `
      <div class="rw-grand-refs">
        <span class="rw-grand-ref-lbl">Matched Planets (${refs.length}):</span>
        ${refs.map((n) => `
          <button type="button" class="rw-neighbor-pill rw-grand-jump" data-node="${escHtml(n.id)}">
            ${escHtml(n.label)} <span style="color:var(--text3);">(${escHtml(n.domain)})</span>
          </button>
        `).join('')}
      </div>
    ` : '';

    botBubble.innerHTML = `<div class="rw-study-md">${renderTextContent(res.answer || 'No response.')}</div>${refsHtml}`;

    botBubble.querySelectorAll('.rw-grand-jump').forEach((btn) => {
      btn.addEventListener('click', () => {
        modal?.classList.add('hidden');
        openReelNodeInspector(btn.dataset.node);
        const targetSim = rwSimNodes.find((n) => n.id === btn.dataset.node);
        if (targetSim) {
          rwCam.x = -targetSim.x;
          rwCam.y = -targetSim.y;
          rwCam.scale = Math.max(rwCam.scale, 1.0);
        }
      });
    });
  } catch (err) {
    botBubble.innerHTML = `<span style="color:var(--red);">Error: ${escHtml(err.message)}</span>`;
  } finally {
    if (sendBtn) sendBtn.disabled = false;
    msgs.scrollTop = msgs.scrollHeight;
  }
}

async function rebuildReelMindMap() {
  const btn = document.getElementById('rw-rebuild-btn');
  if (!confirm('Rebuild your Mind Map cleanly from your already-saved reels? (Distributes work across all active API keys without re-downloading Instagram reels.)')) {
    return;
  }
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) btn.disabled = true;

  try {
    if (btn) btn.textContent = 'Resetting...';
    const reset = await apiFetch('/api/reel-web/reset-graph', { method: 'POST' });
    const sourceIds = Array.isArray(reset?.sourceIds) ? reset.sourceIds : [];
    const BATCH_SIZE = 4;
    let processed = 0;
    const failedIds = [];

    for (let i = 0; i < sourceIds.length; i += BATCH_SIZE) {
      const chunk = sourceIds.slice(i, i + BATCH_SIZE);
      if (btn) btn.textContent = `Rebuilding ${Math.min(i + chunk.length, sourceIds.length)}/${sourceIds.length} (distributed)...`;
      try {
        const batchRes = await apiFetch('/api/reel-web/sources/reprocess-batch', {
          method: 'POST',
          body: JSON.stringify({ sourceIds: chunk }),
        });
        processed += Number(batchRes?.processedCount) || 0;
        for (const f of batchRes?.failures || []) {
          if (f?.sourceId) failedIds.push(f.sourceId);
        }
      } catch (batchErr) {
        // Fallback: process chunk items individually with per-reel isolation so one error never halts the rest
        console.warn('[ReelWeb] Batch chunk failed, falling back per-reel:', batchErr.message);
        for (const sid of chunk) {
          try {
            await apiFetch(`/api/reel-web/sources/${encodeURIComponent(sid)}/reprocess`, { method: 'POST' });
            processed++;
          } catch (singleErr) {
            console.warn(`[ReelWeb] Failed ${sid}:`, singleErr.message);
            failedIds.push(sid);
          }
        }
      }
    }

    rwSelectedNodeId = null;
    document.getElementById('rw-inspector')?.classList.add('hidden');
    rwNeedsHqRefresh = true;
    await loadReelWebGraph();
    if (failedIds.length > 0) {
      alert(`Rebuild finished: ${processed}/${sourceIds.length} reels rebuilt. ${failedIds.length} failed (${failedIds.slice(0, 4).join(', ')}).`);
    }
  } catch (err) {
    alert('Rebuild failed: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

async function submitReelUrls() {
  const input = document.getElementById('rw-url-input');
  const btn = document.getElementById('rw-ingest-btn');
  const force = Boolean(document.getElementById('rw-force-check')?.checked);
  const raw = String(input?.value || '').trim();
  if (!raw) return;

  btn.disabled = true;
  try {
    const res = await apiFetch('/api/reel-web/ingest', {
      method: 'POST',
      body: JSON.stringify({ urls: raw, force }),
    });
    if (input) input.value = '';
    const jobs = res.jobs || [];
    const repoResults = res.repoResults || [];
    const websiteResults = res.websiteResults || [];

    const skippedReels = jobs.filter((j) => j.skippedDuplicate);
    if (skippedReels.length && skippedReels.length === jobs.length && repoResults.length === 0 && websiteResults.length === 0) {
      const inQueue = skippedReels.filter((s) => s.reason === 'already_in_queue');
      if (inQueue.length === skippedReels.length) {
        alert(`Already queued in stock: ${inQueue.map((s) => s.shortcode).join(', ')}`);
      } else {
        alert(`Already in Mind Map: ${skippedReels.map((s) => s.title).join(', ')}. Check "Reprocess" to re-run.`);
      }
    }

    const directResults = [...repoResults, ...websiteResults];
    if (directResults.length > 0) {
      const added = directResults.filter((r) => r.status === 'added');
      const dupes = directResults.filter((r) => r.status === 'duplicate');
      const errs = directResults.filter((r) => r.status === 'error');
      const msgs = [];
      if (added.length) {
        msgs.push(added.map((r) => `Added ${r.repo || r.title || r.url} -> "${r.primaryNodeLabel || 'Mind Map'}"`).join('\n'));
      }
      if (dupes.length) {
        msgs.push(dupes.map((r) => `${r.repo || r.title || r.url}: ${r.message} (Check "Reprocess" to re-analyze)`).join('\n'));
      }
      if (errs.length) {
        msgs.push(errs.map((r) => `${r.repo || r.url} failed: ${r.error}`).join('\n'));
      }
      if (msgs.length) alert(msgs.join('\n\n'));
    }

    await loadReelWebGraph();
    if (jobs.some((j) => !j.skippedDuplicate)) {
      startReelJobsPolling();
    }
    const firstAdded = directResults.find((r) => r.status === 'added' && r.primaryNodeId);
    if (firstAdded && typeof openReelNodeInspector === 'function') {
      openReelNodeInspector(firstAdded.primaryNodeId);
    } else {
      const firstDup = directResults.find((r) => r.status === 'duplicate' && r.matchedNodeId);
      if (firstDup && typeof openReelNodeInspector === 'function') {
        openReelNodeInspector(firstDup.matchedNodeId);
      }
    }
  } catch (err) {
    alert('Could not process URL(s): ' + err.message);
  } finally {
    btn.disabled = false;
  }
}

async function uploadMp4FallbackFile(file, pendingJob = null) {
  const ingestBtn = document.getElementById('rw-ingest-btn');
  if (file.size > 4.5 * 1024 * 1024) {
    alert('MP4 must be <= 4.5 MB for direct upload fallback.');
    return;
  }

  const form = new FormData();
  form.append('video', file);
  if (pendingJob?.url) form.append('url', pendingJob.url);
  if (pendingJob?.jobId) form.append('jobId', pendingJob.jobId);

  if (ingestBtn) ingestBtn.disabled = true;
  try {
    const data = await apiFetch('/api/reel-web/upload-fallback', {
      method: 'POST',
      body: form,
    });
    rwNeedsHqRefresh = true;
    await loadReelWebGraph();
    if (data.linkedNodeIds && data.linkedNodeIds[0]) {
      openReelNodeInspector(data.linkedNodeIds[0]);
    }
  } catch (err) {
    alert('MP4 upload fallback failed: ' + err.message);
  } finally {
    if (ingestBtn) ingestBtn.disabled = false;
  }
}

async function loadReelWebGraph() {
  try {
    const data = await apiFetch('/api/reel-web/graph');
    rwGraphData = data || { nodes: [], edges: [], sources: [], jobs: [], stats: {} };

    document.getElementById('rw-stat-nodes').textContent = `${rwGraphData.stats?.nodesCount ?? rwGraphData.nodes.length} nodes`;
    document.getElementById('rw-stat-edges').textContent = `${rwGraphData.stats?.edgesCount ?? rwGraphData.edges.length} edges`;
    const resCat = getReelResourcesCatalog();
    const linksEl = document.getElementById('rw-stat-links-count');
    const reposEl = document.getElementById('rw-stat-repos-count');
    if (linksEl) linksEl.textContent = `${rwGraphData.stats?.linksCount ?? resCat.links.length} links`;
    if (reposEl) reposEl.textContent = `${rwGraphData.stats?.reposCount ?? resCat.repos.length} repos`;
    const activeReels = rwGraphData.stats?.reelsCount ?? rwGraphData.sources.length;
    const usedReels = rwGraphData.stats?.usedReelsCount ?? 0;
    const totalReels = rwGraphData.stats?.totalReelsProcessed ?? (activeReels + usedReels);
    document.getElementById('rw-stat-reels').textContent = usedReels > 0
      ? `${activeReels} active · ${usedReels} used · ${totalReels} total`
      : `${activeReels} reels`;
    if (!document.getElementById('rw-resources-modal')?.classList.contains('hidden')) {
      renderReelResourcesModal();
    }

    renderReelDomainPills(rwGraphData.nodes || []);
    renderReelJobsStrip(rwGraphData.jobs || []);
    if (rwActiveHubId && (rwGraphData.nodes || []).some((n) => n.id === rwActiveHubId)) {
      enterReelMainBox(rwActiveHubId);
    } else {
      rwActiveHubId = null;
      renderReelHubGrid();
    }

    const hasActive = (rwGraphData.jobs || []).some((j) =>
      ['queued', 'booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging'].includes(j.status)
    );
    if (hasActive) {
      startReelJobsPolling();
    } else if (rwPollTimer) {
      clearInterval(rwPollTimer);
      rwPollTimer = null;
    }
  } catch (err) {
    console.error('[ReelWeb] Load error:', err);
  }
}

function startReelJobsPolling() {
  if (rwPollTimer) return;
  rwPollTimer = setInterval(async () => {
    const view = document.getElementById('view-reel-web');
    if (!view || !view.classList.contains('active')) {
      clearInterval(rwPollTimer);
      rwPollTimer = null;
      return;
    }
    if (document.visibilityState === 'hidden') return;
    try {
      const res = await apiFetch('/api/reel-web/jobs');
      const jobs = res?.jobs || [];
      if (rwGraphData) rwGraphData.jobs = jobs;
      renderReelJobsStrip(jobs);
      const stillActive = jobs.some((j) =>
        ['queued', 'booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging'].includes(j.status)
      );
      if (!stillActive) {
        clearInterval(rwPollTimer);
        rwPollTimer = null;
        await loadReelWebGraph();
      }
    } catch (err) {
      console.warn('[ReelWeb] Jobs poll warn:', err.message);
    }
  }, 5000);
}

const RW_JOB_STAGES = [
  { key: 'queued', label: 'Queue', statuses: ['queued', 'booting'] },
  { key: 'downloading', label: 'Download', statuses: ['downloading'] },
  { key: 'transcribing', label: 'Voice', statuses: ['transcribing'] },
  { key: 'reading_frames', label: 'Frames', statuses: ['reading_frames', 'cleaning_media'] },
  { key: 'enriching', label: 'Research', statuses: ['enriching'] },
  { key: 'merging', label: 'Mind Map', statuses: ['merging', 'done'] },
];

function rwStageIndexForStatus(status) {
  if (status === 'done') return 6;
  for (let i = 0; i < RW_JOB_STAGES.length; i++) {
    if (RW_JOB_STAGES[i].statuses.includes(status)) return i;
  }
  return 0;
}

function rwElapsedLabel(createdAt, updatedAt, isDone) {
  if (!createdAt) return '';
  const start = new Date(createdAt).getTime();
  const end = isDone && updatedAt ? new Date(updatedAt).getTime() : Date.now();
  const sec = Math.max(0, Math.round((end - start) / 1000));
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

function renderReelJobsStrip(jobs) {
  const strip = document.getElementById('rw-jobs-strip');
  if (!strip) return;
  const allJobs = jobs || [];
  const activeCount = allJobs.filter((j) =>
    ['booting', 'downloading', 'transcribing', 'reading_frames', 'cleaning_media', 'enriching', 'merging'].includes(j.status)
  ).length;
  const queuedCount = allJobs.filter((j) => j.status === 'queued').length;
  const visible = allJobs.slice(0, 20);
  if (visible.length === 0) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }
  strip.classList.remove('hidden');
  strip.innerHTML = visible.map((j) => {
    const cls = j.status === 'done'
      ? 'is-done'
      : (j.status === 'needs_mp4_fallback' ? 'is-blocked' : (j.status === 'error' ? 'is-error' : ''));
    const label = j.title || j.shortcode || j.url;
    const isBlocked = j.status === 'needs_mp4_fallback';
    const isError = j.status === 'error';
    const isDone = j.status === 'done';
    const isQueuedOnly = j.status === 'queued';
    const activeIdx = rwStageIndexForStatus(j.status);
    const elapsed = rwElapsedLabel(j.createdAt, j.updatedAt, isDone || isError || isBlocked);

    const stepperHtml = (!isBlocked && !isError) ? `
      <div class="rw-stepper" aria-label="Pipeline stage">
        ${RW_JOB_STAGES.map((st, idx) => {
          const stateCls = isDone || idx < activeIdx
            ? 'is-done'
            : (idx === activeIdx ? 'is-active' : '');
          return `
            <div class="rw-step ${stateCls}">
              <div class="rw-step-bar"></div>
              <span class="rw-step-lbl">${st.label}</span>
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    return `
      <div class="rw-job-chip ${cls}" data-job-id="${escHtml(j.id || j.jobId)}">
        <div class="rw-job-top">
          <span class="rw-job-code" title="${escHtml(j.url)}">${escHtml(label)}</span>
          <span class="rw-job-badge">${escHtml(j.status)}${elapsed ? ' · ' + elapsed : ''}</span>
        </div>
        ${stepperHtml}
        <div class="rw-job-msg">${escHtml(j.stepMessage || '')}${isQueuedOnly && queuedCount > 1 ? ` (${queuedCount} in stock)` : ''}</div>
        <div class="rw-job-actions">
          ${isQueuedOnly && activeCount === 0 ? `<button type="button" class="rw-job-btn rw-act-pump">Start Next Now</button>` : ''}
          ${isBlocked ? `<button type="button" class="rw-job-btn rw-act-mp4" data-job="${escHtml(j.id || j.jobId)}" data-url="${escHtml(j.url)}">Drop .mp4</button>` : ''}
          ${isBlocked ? `<button type="button" class="rw-job-btn rw-act-meta" data-job="${escHtml(j.id || j.jobId)}">Use Caption Only</button>` : ''}
          ${isDone && j.linkedNodeIds?.[0] ? `<button type="button" class="rw-job-btn rw-act-open-node" data-node="${escHtml(j.linkedNodeIds[0])}">Open Node</button>` : ''}
          <button type="button" class="rw-job-btn rw-act-del-job" data-job="${escHtml(j.id || j.jobId)}" title="Dismiss job">✕</button>
        </div>
      </div>
    `;
  }).join('');

  strip.querySelectorAll('.rw-act-pump').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Starting...';
      await apiFetch('/api/reel-web/pump', { method: 'POST' }).catch(() => {});
      await loadReelWebGraph();
    });
  });

  strip.querySelectorAll('.rw-act-mp4').forEach((btn) => {
    btn.addEventListener('click', () => {
      rwPendingFallbackJob = { jobId: btn.dataset.job, url: btn.dataset.url };
      document.getElementById('rw-mp4-fallback-input')?.click();
    });
  });

  strip.querySelectorAll('.rw-act-meta').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Analyzing...';
      try {
        await apiFetch(`/api/reel-web/jobs/${encodeURIComponent(btn.dataset.job)}/metadata-fallback`, { method: 'POST' });
        await loadReelWebGraph();
      } catch (err) {
        alert('Metadata fallback failed: ' + err.message);
      }
    });
  });

  strip.querySelectorAll('.rw-act-open-node').forEach((btn) => {
    btn.addEventListener('click', () => openReelNodeInspector(btn.dataset.node));
  });

  strip.querySelectorAll('.rw-act-del-job').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await apiFetch(`/api/reel-web/jobs/${encodeURIComponent(btn.dataset.job)}`, { method: 'DELETE' }).catch(() => {});
      await apiFetch('/api/reel-web/pump', { method: 'POST' }).catch(() => {});
      await loadReelWebGraph();
    });
  });
}

// ── 2-Level Main Box -> Sub-Box Map Helpers ────────────────────────────────
function buildReelHubHierarchy(nodes = [], edges = []) {
  const hubs = nodes.filter((n) => n.isDomainHub);
  const nonHubs = nodes.filter((n) => !n.isDomainHub);
  const hubIds = new Set(hubs.map((h) => h.id));

  const childToHub = new Map();
  for (const e of (edges || [])) {
    if (hubIds.has(e.toNodeId) && !hubIds.has(e.fromNodeId)) {
      if (!childToHub.has(e.fromNodeId)) childToHub.set(e.fromNodeId, e.toNodeId);
    } else if (hubIds.has(e.fromNodeId) && !hubIds.has(e.toNodeId)) {
      if (!childToHub.has(e.toNodeId)) childToHub.set(e.toNodeId, e.fromNodeId);
    }
  }

  const assigned = new Set();
  const groups = hubs.map((hub) => {
    const dom = String(hub.domain || 'general').toLowerCase();
    const children = nonHubs.filter((n) => {
      if (assigned.has(n.id)) return false;
      const mapped = childToHub.get(n.id);
      if (mapped === hub.id) return true;
      if (!mapped && String(n.domain || 'general').toLowerCase() === dom) return true;
      return false;
    });
    children.forEach((c) => assigned.add(c.id));
    children.sort((a, b) => (b.reelCount || 0) - (a.reelCount || 0));
    return { hub, children, domain: dom };
  });

  // Any remaining standalone nodes become their own Main Box
  for (const n of nonHubs) {
    if (assigned.has(n.id)) continue;
    groups.push({ hub: n, children: [], domain: String(n.domain || 'general').toLowerCase() });
  }

  groups.sort((a, b) => (b.children.length - a.children.length) || ((b.hub.reelCount || 0) - (a.hub.reelCount || 0)));
  return groups;
}

function enterReelMainBox(hubId) {
  const nodes = rwGraphData.nodes || [];
  const edges = rwGraphData.edges || [];
  const groups = buildReelHubHierarchy(nodes, edges);
  const group = groups.find((g) => g.hub.id === hubId);
  if (!group) {
    exitReelMainBox();
    return;
  }

  rwActiveHubId = hubId;
  rwLastFittedCount = -1;

  const gridEl = document.getElementById('rw-hub-grid');
  const canvasEl = document.getElementById('rw-graph-canvas');
  const ctrlsEl = document.querySelector('#rw-graph-stage .rw-graph-controls');
  const crumbEl = document.getElementById('rw-hub-breadcrumb');
  const crumbTitleEl = document.getElementById('rw-hub-crumb-title');

  if (gridEl) gridEl.classList.add('hidden');
  if (canvasEl) canvasEl.classList.remove('hidden');
  if (ctrlsEl) ctrlsEl.classList.remove('hidden');
  if (crumbEl) crumbEl.classList.remove('hidden');
  if (crumbTitleEl) {
    crumbTitleEl.textContent = `${group.hub.label} · ${group.children.length} sub-box${group.children.length === 1 ? '' : 'es'}`;
  }

  const subNodes = [group.hub, ...group.children];
  const subSet = new Set(subNodes.map((n) => n.id));
  const subEdges = edges.filter((e) => subSet.has(e.fromNodeId) && subSet.has(e.toNodeId));
  syncSimGraph(subNodes, subEdges);
}

function exitReelMainBox() {
  rwActiveHubId = null;
  renderReelHubGrid();
}

function renderReelHubGrid() {
  const nodes = rwGraphData.nodes || [];
  const edges = rwGraphData.edges || [];
  const emptyEl = document.getElementById('rw-graph-empty');
  const gridEl = document.getElementById('rw-hub-grid');
  const canvasEl = document.getElementById('rw-graph-canvas');
  const ctrlsEl = document.querySelector('#rw-graph-stage .rw-graph-controls');
  const crumbEl = document.getElementById('rw-hub-breadcrumb');

  if (crumbEl) crumbEl.classList.add('hidden');
  if (canvasEl) canvasEl.classList.add('hidden');
  if (ctrlsEl) ctrlsEl.classList.add('hidden');

  if (emptyEl) emptyEl.classList.toggle('hidden', nodes.length > 0);
  if (!gridEl) return;
  if (nodes.length === 0) {
    gridEl.classList.add('hidden');
    gridEl.innerHTML = '';
    return;
  }

  gridEl.classList.remove('hidden');
  const groups = buildReelHubHierarchy(nodes, edges);

  const visibleGroups = groups.filter((g) => {
    if (rwFilterDomain !== 'all' && g.domain !== rwFilterDomain) return false;
    if (!rwSearchTerm) return true;
    if (nodeMatchesFilter(g.hub)) return true;
    return g.children.some((c) => nodeMatchesFilter(c));
  });

  const matchingSubNodes = rwSearchTerm
    ? nodes.filter((n) => !n.isDomainHub && nodeMatchesFilter(n))
    : [];

  const cardsHtml = visibleGroups.map((g) => {
    const h = g.hub;
    const color = rwDomainColor(g.domain);
    const totalSources = new Set([
      ...(h.sourceIds || []),
      ...g.children.flatMap((c) => c.sourceIds || []),
    ]).size || h.reelCount || 0;
    const totalRes = (h.resources || []).length + g.children.reduce((s, c) => s + (c.resources || []).length, 0);
    const preview = String(h.summary || '').replace(/[#*_`>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);

    return `
      <div class="rw-hub-card" data-hub-id="${escHtml(h.id)}" style="border-left: 3px solid ${color};">
        <div class="rw-hub-card-top">
          <span class="rw-hub-card-badge">${escHtml(g.domain)}</span>
          <span class="rw-hub-card-count">${g.children.length} sub-box${g.children.length === 1 ? '' : 'es'}</span>
        </div>
        <h3 class="rw-hub-card-title">${escHtml(h.label)}</h3>
        <p class="rw-hub-card-desc">${escHtml(preview || 'Click to open sub-boxes map and study notes.')}</p>
        <div class="rw-hub-card-foot">
          <span>${totalSources} source${totalSources === 1 ? '' : 's'} · ${totalRes} link${totalRes === 1 ? '' : 's'}</span>
          <span class="rw-hub-card-cta">${g.children.length > 0 ? 'Open Map →' : 'Inspect →'}</span>
        </div>
      </div>
    `;
  }).join('');

  const subCardsHtml = matchingSubNodes.map((n) => {
    const color = rwDomainColor(n.domain);
    const preview = String(n.summary || '').replace(/[#*_`>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
    return `
      <div class="rw-hub-card rw-sub-match-card" data-node-id="${escHtml(n.id)}" style="border-left: 3px solid ${color};">
        <div class="rw-hub-card-top">
          <span class="rw-hub-card-badge">sub-box · ${escHtml(n.domain || 'general')}</span>
          <span class="rw-hub-card-count">${n.reelCount || 0} src</span>
        </div>
        <h3 class="rw-hub-card-title">${escHtml(n.label)}</h3>
        <p class="rw-hub-card-desc">${escHtml(preview || 'Click to inspect notes & resources.')}</p>
      </div>
    `;
  }).join('');

  gridEl.innerHTML = cardsHtml + subCardsHtml || '<div style="color:#94a3b8;padding:12px;">No matching boxes found.</div>';

  gridEl.querySelectorAll('.rw-hub-card[data-hub-id]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.dataset.hubId;
      const g = groups.find((x) => x.hub.id === id);
      if (g && g.children.length > 0) {
        enterReelMainBox(id);
      } else if (id) {
        openReelNodeInspector(id);
      }
    });
  });

  gridEl.querySelectorAll('.rw-sub-match-card[data-node-id]').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.dataset.nodeId) openReelNodeInspector(card.dataset.nodeId);
    });
  });
}

// ── Obsidian Force-Directed Physics Canvas ─────────────────────────────────
function syncSimGraph(nodes, edges) {
  const emptyEl = document.getElementById('rw-graph-empty');
  if (emptyEl) emptyEl.classList.toggle('hidden', nodes.length > 0);

  const prevPos = new Map(rwSimNodes.map((n) => [n.id, { x: n.x, y: n.y, vx: n.vx, vy: n.vy }]));
  const count = Math.max(1, nodes.length);

  rwSimNodes = nodes.map((n, idx) => {
    const old = prevPos.get(n.id);
    const angle = (idx / count) * Math.PI * 2;
    const spread = count <= 3 ? 145 : (150 + (idx % 5) * 55);
    return {
      ...n,
      x: old ? old.x : Math.cos(angle) * spread,
      y: old ? old.y : Math.sin(angle) * spread,
      vx: old ? old.vx : 0,
      vy: old ? old.vy : 0,
      radius: Math.min(30, Math.max(13, (n.isDomainHub ? 19 : 13) + Math.sqrt(n.reelCount || 1) * 3.5)),
    };
  });

  const nodeSet = new Set(rwSimNodes.map((n) => n.id));
  // Deduplicate parallel edges on canvas too (handles legacy duplicate pairs cleanly)
  const seenCanvasPairs = new Set();
  rwSimEdges = (edges || []).filter((e) => {
    if (!nodeSet.has(e.fromNodeId) || !nodeSet.has(e.toNodeId)) return false;
    const pk = [e.fromNodeId, e.toNodeId].sort().join('::');
    if (seenCanvasPairs.has(pk)) return false;
    seenCanvasPairs.add(pk);
    return true;
  });
  rwPhysicsEnergy = 0.9;

  if (!rwAnimId) {
    startReelGraphLoop();
  }
  if (rwSimNodes.length > 0 && rwLastFittedCount !== rwSimNodes.length) {
    rwLastFittedCount = rwSimNodes.length;
    setTimeout(() => fitReelGraphToScreen(), 220);
  }
}

function fitReelGraphToScreen() {
  if (!rwSimNodes.length) {
    rwCam.x = 0; rwCam.y = 0; rwCam.scale = 1;
    return;
  }
  const canvas = document.getElementById('rw-graph-canvas');
  if (!canvas) return;
  const w = canvas.clientWidth || 800;
  const h = canvas.clientHeight || 500;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const n of rwSimNodes) {
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
  }
  const gw = Math.max(220, maxX - minX + 180);
  const gh = Math.max(200, maxY - minY + 210);
  rwCam.scale = Math.min(1.35, Math.max(0.5, Math.min(w / gw, h / gh) * 0.8));
  rwCam.x = -(minX + maxX) / 2;
  rwCam.y = -(minY + maxY) / 2 - 26 / rwCam.scale;
}

function stepReelPhysics() {
  if (rwSimNodes.length === 0 || rwPhysicsEnergy < 0.01) return;
  const nodeMap = new Map(rwSimNodes.map((n) => [n.id, n]));

  // Repulsion
  for (let i = 0; i < rwSimNodes.length; i++) {
    const a = rwSimNodes[i];
    for (let j = i + 1; j < rwSimNodes.length; j++) {
      const b = rwSimNodes[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distSq = dx * dx + dy * dy + 0.01;
      if (distSq > 850000) continue;
      const dist = Math.sqrt(distSq);
      const repulse = (15000 / distSq) * rwPhysicsEnergy;
      const fx = (dx / dist) * repulse;
      const fy = (dy / dist) * repulse;
      if (rwDragNode !== a) { a.vx -= fx; a.vy -= fy; }
      if (rwDragNode !== b) { b.vx += fx; b.vy += fy; }
    }
  }

  // Spring attraction along edges
  for (const e of rwSimEdges) {
    const a = nodeMap.get(e.fromNodeId);
    const b = nodeMap.get(e.toNodeId);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const targetLen = e.relation === 'part_of' ? 245 : 285;
    const force = (dist - targetLen) * 0.025 * rwPhysicsEnergy;
    const fx = (dx / dist) * force;
    const fy = (dy / dist) * force;
    if (rwDragNode !== a) { a.vx += fx; a.vy += fy; }
    if (rwDragNode !== b) { b.vx -= fx; b.vy -= fy; }
  }

  // Gentle center pull + velocity damping (keeps clusters apart cleanly)
  for (const n of rwSimNodes) {
    if (rwDragNode === n) continue;
    n.vx += (-n.x * 0.0038) * rwPhysicsEnergy;
    n.vy += (-n.y * 0.0038) * rwPhysicsEnergy;
    n.vx *= 0.84;
    n.vy *= 0.84;
    n.x += n.vx;
    n.y += n.vy;
  }

  rwPhysicsEnergy = Math.max(0.015, rwPhysicsEnergy * 0.992);
}

function nodeMatchesFilter(n) {
  if (rwFilterDomain !== 'all' && n.domain !== rwFilterDomain) return false;
  if (rwSearchTerm) {
    const hay = `${n.label} ${n.domain} ${(n.aliases || []).join(' ')} ${(n.keyConcepts || []).join(' ')}`.toLowerCase();
    if (!hay.includes(rwSearchTerm)) return false;
  }
  return true;
}

let rwStarfield = null;

function ensureRwStarfield() {
  if (rwStarfield) return rwStarfield;
  const stars = [];
  for (let i = 0; i < 230; i++) {
    const isBright = i < 14;
    stars.push({
      rx: Math.random(),
      ry: Math.random(),
      size: isBright ? (1.35 + Math.random() * 0.85) : (0.45 + Math.random() * 1.05),
      depth: 0.08 + Math.random() * 0.25, // parallax factor
      baseAlpha: isBright ? (0.65 + Math.random() * 0.35) : (0.2 + Math.random() * 0.55),
      twinkleSpeed: 0.7 + Math.random() * 2.2,
      phase: Math.random() * Math.PI * 2,
      tint: i % 5 === 0 ? '200, 235, 255' : '255, 255, 255',
      sparkle: isBright,
    });
  }
  rwStarfield = stars;
  return rwStarfield;
}

function drawOuterSpaceBackdrop(ctx, cw, ch) {
  // Deep pitch-black void base
  ctx.fillStyle = '#010206';
  ctx.fillRect(0, 0, cw, ch);

  // Subtle deep cosmic nebula wisps (Obsidian Slate & Steel Indigo)
  const neb1 = ctx.createRadialGradient(cw * 0.24, ch * 0.28, 10, cw * 0.24, ch * 0.28, Math.max(cw, ch) * 0.55);
  neb1.addColorStop(0, 'rgba(79, 125, 243, 0.055)');
  neb1.addColorStop(0.5, 'rgba(15, 18, 23, 0.03)');
  neb1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = neb1;
  ctx.fillRect(0, 0, cw, ch);

  const neb2 = ctx.createRadialGradient(cw * 0.78, ch * 0.72, 10, cw * 0.78, ch * 0.72, Math.max(cw, ch) * 0.5);
  neb2.addColorStop(0, 'rgba(107, 147, 248, 0.045)');
  neb2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = neb2;
  ctx.fillRect(0, 0, cw, ch);

  // Twinkling white starfield with camera parallax
  const stars = ensureRwStarfield();
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nowSec = reducedMotion ? 0 : performance.now() / 1000;

  for (const s of stars) {
    let sx = ((s.rx * cw + rwCam.x * s.depth * rwCam.scale) % cw + cw) % cw;
    let sy = ((s.ry * ch + rwCam.y * s.depth * rwCam.scale) % ch + ch) % ch;
    const twinkle = reducedMotion ? 1 : (0.68 + 0.32 * Math.sin(nowSec * s.twinkleSpeed + s.phase));
    const alpha = Math.min(1, s.baseAlpha * twinkle);

    ctx.fillStyle = `rgba(${s.tint}, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
    ctx.fill();

    if (s.sparkle && alpha > 0.55) {
      const arm = s.size * 3.1;
      ctx.strokeStyle = `rgba(${s.tint}, ${(alpha * 0.45).toFixed(3)})`;
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(sx - arm, sy);
      ctx.lineTo(sx + arm, sy);
      ctx.moveTo(sx, sy - arm);
      ctx.lineTo(sx, sy + arm);
      ctx.stroke();
    }
  }
}

function drawReelGraph() {
  const canvas = document.getElementById('rw-graph-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return;

  if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
    canvas.width = Math.floor(cw * dpr);
    canvas.height = Math.floor(ch * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cw, ch);

  // Render deep outer-space backdrop & twinkling stars in screen coordinates
  drawOuterSpaceBackdrop(ctx, cw, ch);

  ctx.translate(cw / 2, ch / 2);
  ctx.scale(rwCam.scale, rwCam.scale);
  ctx.translate(rwCam.x, rwCam.y);

  const focusId = rwHoveredNodeId || rwSelectedNodeId;
  const connectedIds = new Set();
  if (focusId) {
    connectedIds.add(focusId);
    for (const e of rwSimEdges) {
      if (e.fromNodeId === focusId) connectedIds.add(e.toNodeId);
      if (e.toNodeId === focusId) connectedIds.add(e.fromNodeId);
    }
  }

  const nodeMap = new Map(rwSimNodes.map((n) => [n.id, n]));

  // Draw constellation filaments (edges)
  for (const e of rwSimEdges) {
    const a = nodeMap.get(e.fromNodeId);
    const b = nodeMap.get(e.toNodeId);
    if (!a || !b) continue;
    const matchA = nodeMatchesFilter(a);
    const matchB = nodeMatchesFilter(b);
    const isFocused = focusId && (e.fromNodeId === focusId || e.toNodeId === focusId);

    ctx.save();
    if (isFocused) {
      const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      grad.addColorStop(0, rwDomainColor(a.domain));
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(1, rwDomainColor(b.domain));
      ctx.shadowColor = '#4f7df3';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.min(3.2, 1.5 + (e.weight || 1) * 0.3) / rwCam.scale;
    } else if (!matchA || !matchB || focusId) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1 / rwCam.scale;
    } else {
      const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      grad.addColorStop(0, `${rwDomainColor(a.domain)}66`);
      grad.addColorStop(1, `${rwDomainColor(b.domain)}66`);
      ctx.strokeStyle = grad;
      ctx.lineWidth = Math.min(2.2, 1.15 + (e.weight || 1) * 0.2) / rwCam.scale;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();

    if (isFocused && e.relation) {
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const lbl = e.relation.replace(/_/g, ' ');
      ctx.font = `500 ${Math.max(9.5, 11 / Math.max(0.8, rwCam.scale))}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(2, 4, 10, 0.85)';
      const tw = ctx.measureText(lbl).width + 10;
      ctx.fillRect(mx - tw / 2, my - 15 / rwCam.scale, tw, 14 / rwCam.scale);
      ctx.fillStyle = '#bae6fd';
      ctx.fillText(lbl, mx, my - 5 / rwCam.scale);
    }
  }

  // Draw realistic 3D glowing planetary orb nodes
  for (const n of rwSimNodes) {
    const color = rwDomainColor(n.domain);
    const matches = nodeMatchesFilter(n);
    const isFocus = n.id === focusId;
    const isNeighbor = !focusId || connectedIds.has(n.id);
    const alpha = (!matches || !isNeighbor) ? 0.2 : 1;

    ctx.save();
    ctx.globalAlpha = alpha;

    // 1. Atmospheric cosmic aura halo
    const auraR = n.radius * (isFocus ? 2.6 : (n.isDomainHub ? 2.2 : 1.85));
    const aura = ctx.createRadialGradient(n.x, n.y, n.radius * 0.5, n.x, n.y, auraR);
    aura.addColorStop(0, `${color}${isFocus ? '66' : '44'}`);
    aura.addColorStop(0.55, `${color}18`);
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(n.x, n.y, auraR, 0, Math.PI * 2);
    ctx.fill();

    // 2. Tilted planetary ring on Domain Hub planets
    if (n.isDomainHub) {
      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(-0.32);
      ctx.beginPath();
      ctx.ellipse(0, 0, n.radius * 1.58, n.radius * 0.46, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `${color}88`;
      ctx.lineWidth = (isFocus ? 2.0 : 1.3) / rwCam.scale;
      ctx.stroke();
      ctx.restore();
    }

    // 3. 3D spherical lighting gradient (specular highlight -> planet hue -> shadowed limb)
    const hx = n.x - n.radius * 0.34;
    const hy = n.y - n.radius * 0.34;
    const sphereGrad = ctx.createRadialGradient(hx, hy, n.radius * 0.08, n.x, n.y, n.radius);
    sphereGrad.addColorStop(0, '#ffffff');
    sphereGrad.addColorStop(0.28, color);
    sphereGrad.addColorStop(0.82, color);
    sphereGrad.addColorStop(1, '#04060c');

    ctx.beginPath();
    ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // Rim highlight / selection ring
    ctx.lineWidth = (isFocus ? 2.2 : 0.9) / rwCam.scale;
    ctx.strokeStyle = isFocus ? '#ffffff' : `${color}aa`;
    ctx.stroke();

    // 4. Multi-line wrapped label with dark cosmic halo for crisp contrast over stars
    if (rwCam.scale > 0.45 || n.isDomainHub || isFocus || (isNeighbor && focusId)) {
      const fontSize = Math.max(11, (n.isDomainHub ? 13.5 : 12) / Math.max(0.8, Math.min(1.35, rwCam.scale)));
      ctx.font = `${n.isDomainHub || isFocus ? '600' : '500'} ${fontSize}px Inter, sans-serif`;
      ctx.textAlign = 'center';

      const words = String(n.label || '').split(/\s+/);
      const lines = [];
      let cur = '';
      for (const w of words) {
        if ((cur + ' ' + w).trim().length > 20 && cur) {
          lines.push(cur);
          cur = w;
        } else {
          cur = (cur + ' ' + w).trim();
        }
      }
      if (cur) lines.push(cur);
      const startY = n.y + n.radius + 17 / Math.max(0.85, rwCam.scale);
      const lineStep = fontSize * 1.25;
      lines.slice(0, 2).forEach((ln, idx) => {
        const text = idx === 1 && lines.length > 2 ? ln.slice(0, 17) + '…' : ln;
        ctx.lineWidth = 3.5 / Math.max(0.8, rwCam.scale);
        ctx.strokeStyle = 'rgba(1, 2, 6, 0.92)';
        ctx.strokeText(text, n.x, startY + idx * lineStep);
        ctx.fillStyle = isFocus ? '#ffffff' : '#e2e8f0';
        ctx.fillText(text, n.x, startY + idx * lineStep);
      });
    }

    ctx.restore();
  }

  ctx.restore();
}

function startReelGraphLoop() {
  const tick = () => {
    const view = document.getElementById('view-reel-web');
    if (!view || !view.classList.contains('active')) {
      rwAnimId = null;
      return;
    }
    stepReelPhysics();
    drawReelGraph();
    rwAnimId = requestAnimationFrame(tick);
  };
  if (!rwAnimId) rwAnimId = requestAnimationFrame(tick);
}

function screenToWorld(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const sx = clientX - rect.left - rect.width / 2;
  const sy = clientY - rect.top - rect.height / 2;
  return {
    x: sx / rwCam.scale - rwCam.x,
    y: sy / rwCam.scale - rwCam.y,
    localX: clientX - rect.left,
    localY: clientY - rect.top,
  };
}

function findNodeAt(wx, wy) {
  for (let i = rwSimNodes.length - 1; i >= 0; i--) {
    const n = rwSimNodes[i];
    const dx = wx - n.x;
    const dy = wy - n.y;
    const hitR = n.radius + 6 / rwCam.scale;
    if (dx * dx + dy * dy <= hitR * hitR) return n;
  }
  return null;
}

function setupReelCanvasInteraction() {
  const canvas = document.getElementById('rw-graph-canvas');
  const tooltip = document.getElementById('rw-graph-tooltip');
  if (!canvas) return;

  canvas.addEventListener('mousedown', (e) => {
    const pt = screenToWorld(canvas, e.clientX, e.clientY);
    const hit = findNodeAt(pt.x, pt.y);
    rwDidDrag = false;
    if (hit) {
      rwDragNode = hit;
      rwPhysicsEnergy = Math.max(rwPhysicsEnergy, 0.35);
    } else {
      rwIsPanning = true;
      rwPanStart = { x: e.clientX, y: e.clientY, camX: rwCam.x, camY: rwCam.y };
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (rwDragNode) {
      const pt = screenToWorld(canvas, e.clientX, e.clientY);
      rwDragNode.x = pt.x;
      rwDragNode.y = pt.y;
      rwDragNode.vx = 0;
      rwDragNode.vy = 0;
      rwDidDrag = true;
      return;
    }
    if (rwIsPanning) {
      const dx = (e.clientX - rwPanStart.x) / rwCam.scale;
      const dy = (e.clientY - rwPanStart.y) / rwCam.scale;
      if (Math.abs(e.clientX - rwPanStart.x) > 3 || Math.abs(e.clientY - rwPanStart.y) > 3) {
        rwDidDrag = true;
      }
      rwCam.x = rwPanStart.camX + dx;
      rwCam.y = rwPanStart.camY + dy;
      return;
    }

    const view = document.getElementById('view-reel-web');
    if (!view || !view.classList.contains('active')) return;
    const pt = screenToWorld(canvas, e.clientX, e.clientY);
    const hit = findNodeAt(pt.x, pt.y);
    rwHoveredNodeId = hit ? hit.id : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';

    if (tooltip) {
      if (hit) {
        tooltip.classList.remove('hidden');
        tooltip.style.left = `${Math.min(canvas.clientWidth - 220, Math.max(10, pt.localX + 14))}px`;
        tooltip.style.top = `${Math.min(canvas.clientHeight - 80, Math.max(10, pt.localY + 14))}px`;
        tooltip.innerHTML = `<strong>${escHtml(hit.label)}</strong><div style="color:var(--text3);margin-top:2px;">${escHtml(hit.domain)} · ${hit.reelCount || 1} reel(s) · ${escHtml(hit.studyStatus || 'new')}</div>`;
      } else {
        tooltip.classList.add('hidden');
      }
    }
  });

  window.addEventListener('mouseup', (e) => {
    if (rwDragNode && !rwDidDrag) {
      openReelNodeInspector(rwDragNode.id);
    }
    rwDragNode = null;
    rwIsPanning = false;
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextScale = Math.min(3.5, Math.max(0.25, rwCam.scale * factor));
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left - rect.width / 2;
    const my = e.clientY - rect.top - rect.height / 2;
    const wx = mx / rwCam.scale - rwCam.x;
    const wy = my / rwCam.scale - rwCam.y;
    rwCam.scale = nextScale;
    rwCam.x = mx / rwCam.scale - wx;
    rwCam.y = my / rwCam.scale - wy;
  }, { passive: false });

  // Touch drag / tap support for mobile & tablets
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const pt = screenToWorld(canvas, t.clientX, t.clientY);
    const hit = findNodeAt(pt.x, pt.y);
    rwDidDrag = false;
    if (hit) {
      rwDragNode = hit;
      rwPhysicsEnergy = Math.max(rwPhysicsEnergy, 0.35);
    } else {
      rwIsPanning = true;
      rwPanStart = { x: t.clientX, y: t.clientY, camX: rwCam.x, camY: rwCam.y };
    }
  }, { passive: true });

  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    if (rwDragNode) {
      e.preventDefault();
      const pt = screenToWorld(canvas, t.clientX, t.clientY);
      rwDragNode.x = pt.x;
      rwDragNode.y = pt.y;
      rwDragNode.vx = 0;
      rwDragNode.vy = 0;
      rwDidDrag = true;
    } else if (rwIsPanning) {
      e.preventDefault();
      const dx = (t.clientX - rwPanStart.x) / rwCam.scale;
      const dy = (t.clientY - rwPanStart.y) / rwCam.scale;
      if (Math.abs(t.clientX - rwPanStart.x) > 4 || Math.abs(t.clientY - rwPanStart.y) > 4) rwDidDrag = true;
      rwCam.x = rwPanStart.camX + dx;
      rwCam.y = rwPanStart.camY + dy;
    }
  }, { passive: false });

  canvas.addEventListener('touchend', () => {
    if (rwDragNode && !rwDidDrag) {
      openReelNodeInspector(rwDragNode.id);
    }
    rwDragNode = null;
    rwIsPanning = false;
  });
}

// ── Node Study Inspector Drawer ─────────────────────────────────────────────
async function openReelNodeInspector(nodeId) {
  rwSelectedNodeId = nodeId;
  const drawer = document.getElementById('rw-inspector');
  const body = document.getElementById('rw-insp-body');
  if (!drawer || !body) return;

  drawer.classList.remove('hidden');
  body.innerHTML = '<div class="empty-msg">Loading study guide...</div>';

  try {
    const detail = await apiFetch(`/api/reel-web/nodes/${encodeURIComponent(nodeId)}`);
    renderReelNodeInspector(detail);
  } catch (err) {
    body.innerHTML = `<div class="empty-msg">Failed to load node: ${escHtml(err.message)}</div>`;
  }
}

function renderReelNodeInspector({ node, neighbors = [], sources = [] }) {
  document.getElementById('rw-insp-title').textContent = node.label || 'Node';
  const badge = document.getElementById('rw-insp-domain-badge');
  badge.textContent = node.domain || 'general';
  const color = rwDomainColor(node.domain);
  badge.style.color = color;
  badge.style.background = `${color}22`;

  // Deduplicate neighbors by id in UI too
  const uniqueNeighbors = [];
  const seenNb = new Set();
  for (const nb of neighbors) {
    if (!nb?.id || seenNb.has(nb.id)) continue;
    seenNb.add(nb.id);
    uniqueNeighbors.push(nb);
  }

  document.getElementById('rw-insp-meta').textContent =
    `${sources.length || node.reelCount || 0} reel(s) · ${(node.resources || []).length} repo/site(s) · ${uniqueNeighbors.length} link(s)`;

  document.querySelectorAll('#rw-insp-status-pills .rw-status-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.status === (node.studyStatus || 'new'));
  });

  const body = document.getElementById('rw-insp-body');
  const sections = [];

  // Respect node's curated keyConcepts (do not force source bullets back onto hub/prose nodes)
  const mergedPoints = Array.isArray(node.keyConcepts)
    ? node.keyConcepts
    : Array.from(new Set(sources.flatMap((s) => s.keyTakeaways || [])));

  // 1. Master Study Guide
  sections.push(`
    <div class="rw-section">
      <div class="rw-section-title">Master Study Guide</div>
      <div class="rw-study-md">${renderTextContent(node.summary || 'No summary yet.')}</div>
    </div>
  `);

  // 2. Main Points & Checklist (directly below Master Study Guide)
  if (mergedPoints.length > 0) {
    sections.push(`
      <div class="rw-section">
        <div class="rw-section-title">Main Points &amp; Checklist (${mergedPoints.length})</div>
        <ol class="rw-points-list">
          ${mergedPoints.map((k, idx) => `<li><span class="rw-point-num">${idx + 1}</span><span>${escHtml(k)}</span></li>`).join('')}
        </ol>
      </div>
    `);
  }

  if ((node.actionableSteps || []).length > 0) {
    sections.push(`
      <div class="rw-section">
        <div class="rw-section-title">Actionable Steps</div>
        <ul class="rw-bullet-list">${node.actionableSteps.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ul>
      </div>
    `);
  }

  // 3. Code & CLI Snippets
  if ((node.codeSnippets || []).length > 0) {
    sections.push(`
      <div class="rw-section">
        <div class="rw-section-title">Code &amp; Commands</div>
        ${node.codeSnippets.map((sn, idx) => `
          <div class="rw-code-card">
            <div class="rw-code-head">
              <span>${escHtml(sn.label || 'Snippet')} (${escHtml(sn.language || 'text')})</span>
              <button type="button" class="rw-job-btn rw-copy-code" data-idx="${idx}">Copy</button>
            </div>
            <pre>${escHtml(sn.code)}</pre>
          </div>
        `).join('')}
      </div>
    `);
  }

  // 4. Discovered GitHub Repos & Websites
  if ((node.resources || []).length > 0) {
    sections.push(`
      <div class="rw-section">
        <div class="rw-section-title">Discovered GitHub Repos &amp; Websites</div>
        ${node.resources.map((r) => `
          <a class="rw-res-card" href="${escHtml(sanitizeHref(r.url))}" target="_blank" rel="noopener noreferrer">
            <div class="rw-res-title">${r.type === 'github' ? 'GitHub: ' : ''}${escHtml(r.title || r.url)}</div>
            <div class="rw-res-meta">${escHtml(r.url)}${r.stars ? ` · ★ ${r.stars}` : ''}${r.language ? ` · ${escHtml(r.language)}` : ''}</div>
            <div class="rw-res-sum">${escHtml(r.summary || '')}</div>
          </a>
        `).join('')}
      </div>
    `);
  }

  // 5. Connected Graph Neighbors
  if (uniqueNeighbors.length > 0) {
    sections.push(`
      <div class="rw-section">
        <div class="rw-section-title">Connected Topics (${uniqueNeighbors.length})</div>
        <div class="rw-neighbor-pills">
          ${uniqueNeighbors.map((nb) => `
            <button type="button" class="rw-neighbor-pill" data-jump="${escHtml(nb.id)}" title="${escHtml(nb.reason || nb.relation)}">
              ${escHtml(nb.label)} <span style="color:var(--text3);">(${escHtml(nb.relation.replace(/_/g, ' '))})</span>
            </button>
          `).join('')}
        </div>
      </div>
    `);
  }

  // 6. Source Reels
  if (sources.length > 0) {
    sections.push(`
      <div class="rw-section">
        <div class="rw-section-title">Source Reels (${sources.length})</div>
        ${sources.map((s) => `
          <div class="rw-source-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <strong style="font-size:13px;color:var(--text);">${escHtml(s.title || s.shortcode)}</strong>
              <a href="${escHtml(sanitizeHref(s.url))}" target="_blank" rel="noopener noreferrer" style="font-size:11.5px;color:var(--accent2);">Open Reel ↗</a>
            </div>
            <div style="font-size:11.5px;color:var(--text3);margin:2px 0 6px;">${s.author ? '@' + escHtml(s.author) + ' · ' : ''}${escHtml(s.extractMethod || 'worker')} · media wiped</div>
            <div style="font-size:12.5px;color:var(--text2);line-height:1.45;">${escHtml(s.summary || '')}</div>
            ${(s.transcript || s.frameNotes || s.caption) ? `
              <details style="margin-top:6px;">
                <summary style="font-size:11.5px;color:var(--accent);cursor:pointer;">View Caption, Voice &amp; Frame OCR</summary>
                <div class="rw-source-ocr">
                  ${s.caption ? `<div style="margin-bottom:6px;color:var(--text2);"><strong>Caption:</strong> ${escHtml(s.caption)}</div>` : ''}
                  ${s.transcript ? `<div style="margin-bottom:6px;color:var(--text2);"><strong>Voice:</strong> ${escHtml(s.transcript)}</div>` : ''}
                  ${s.frameNotes ? `<div class="rw-study-md"><strong>Frames OCR:</strong>${renderTextContent(s.frameNotes)}</div>` : ''}
                </div>
              </details>
            ` : ''}
          </div>
        `).join('')}
      </div>
    `);
  }

  // 7. Personal Notes & Ask Bob Mentor
  sections.push(`
    <div class="rw-section">
      <div class="rw-section-title">Personal Notes</div>
      <textarea id="rw-insp-notes" class="rw-notes-input" placeholder="Write your implementation notes or reminders...">${escHtml(node.userNotes || '')}</textarea>
      <button type="button" id="rw-insp-save-notes" class="rw-job-btn" style="align-self:flex-start;">Save Notes</button>
    </div>
    <div class="rw-section">
      <div class="rw-section-title">Ask Bob / Quiz Me on ${escHtml(node.label)}</div>
      <div class="rw-ask-row">
        <input type="text" id="rw-ask-input" placeholder="e.g. Give me a mini project or quiz me..." />
        <button type="button" id="rw-ask-btn" class="rw-job-btn">Ask</button>
      </div>
      <div id="rw-ask-answer" class="rw-ask-answer hidden"></div>
    </div>
  `);

  body.innerHTML = sections.join('');

  body.querySelectorAll('.rw-copy-code').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = node.codeSnippets?.[Number(btn.dataset.idx)]?.code || '';
      await navigator.clipboard?.writeText(code).catch(() => {});
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
    });
  });

  body.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => openReelNodeInspector(btn.dataset.jump));
  });

  document.getElementById('rw-insp-save-notes')?.addEventListener('click', async (e) => {
    const saveBtn = e.currentTarget;
    const userNotes = document.getElementById('rw-insp-notes')?.value || '';
    saveBtn.textContent = 'Saving...';
    try {
      await apiFetch(`/api/reel-web/nodes/${encodeURIComponent(node.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ userNotes }),
      });
      saveBtn.textContent = 'Saved';
      setTimeout(() => { saveBtn.textContent = 'Save Notes'; }, 1500);
    } catch (err) {
      saveBtn.textContent = 'Error';
      alert(err.message);
    }
  });

  const askRun = async () => {
    const qInput = document.getElementById('rw-ask-input');
    const ansBox = document.getElementById('rw-ask-answer');
    const q = String(qInput?.value || '').trim();
    if (!q || !ansBox) return;
    ansBox.classList.remove('hidden');
    ansBox.innerHTML = 'Thinking...';
    try {
      const out = await apiFetch(`/api/reel-web/nodes/${encodeURIComponent(node.id)}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      ansBox.innerHTML = renderTextContent(out.answer || '');
    } catch (err) {
      ansBox.textContent = 'Error: ' + err.message;
    }
  };

  document.getElementById('rw-ask-btn')?.addEventListener('click', askRun);
  document.getElementById('rw-ask-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      askRun();
    }
  });
}



// ═════════════════════════════════════════════════════════════════════════════
// LAUNCH VIDEO STUDIO (/brag) — BUILDER HQ WORKSPACE
// ═════════════════════════════════════════════════════════════════════════════
let bragWorkspaceBound = false;
let bragCurrentJobId = null;
let bragPollTimer = null;
let bragJobsCache = [];

function initBragWorkspace() {
  if (!bragWorkspaceBound) {
    bragWorkspaceBound = true;
    document.getElementById('brag-run-btn')?.addEventListener('click', startBragGeneration);
    document.getElementById('brag-refresh-btn')?.addEventListener('click', () => loadBragJobs(true));
    document.getElementById('brag-url-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        startBragGeneration();
      }
    });
    document.getElementById('brag-copy-share-btn')?.addEventListener('click', async () => {
      const shareText = document.getElementById('brag-share-copy')?.textContent || '';
      const credits = document.getElementById('brag-credits-line')?.textContent || '';
      const combined = credits ? `${shareText}\n\n${credits}` : shareText;
      await navigator.clipboard?.writeText(combined.trim()).catch(() => {});
      const btn = document.getElementById('brag-copy-share-btn');
      if (btn) {
        btn.textContent = '✓ Copied';
        setTimeout(() => { btn.textContent = 'Copy Share Copy + Credit'; }, 1600);
      }
    });
    document.getElementById('brag-rerun-btn')?.addEventListener('click', rerunCurrentBragJob);
    document.getElementById('brag-delete-btn')?.addEventListener('click', deleteCurrentBragJob);
    document.getElementById('brag-enhance-brief-btn')?.addEventListener('click', enhanceBragBrief);
  }
  loadBragJobs(false);
}

async function enhanceBragBrief() {
  const btn = document.getElementById('brag-enhance-brief-btn');
  const promptEl = document.getElementById('brag-custom-prompt');
  const url = String(document.getElementById('brag-url-input')?.value || '').trim();
  const tone = document.getElementById('brag-tone-select')?.value || 'cinematic';
  const format = document.getElementById('brag-format-select')?.value || 'landscape';
  const durationSec = Number(document.getElementById('brag-duration-input')?.value || 20);
  const customTone = String(document.getElementById('brag-custom-tone')?.value || '').trim();
  const rawPrompt = String(promptEl?.value || '').trim();
  if (!url && !rawPrompt) {
    alert('Enter a URL or short notes first to enhance the brief.');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = 'Enhancing...'; }
  try {
    const res = await apiFetch('/api/brag/master-prompt', {
      method: 'POST',
      body: JSON.stringify({ url, tone, format, durationSec, customTone, description: rawPrompt }),
    });
    if (promptEl && (res?.brief || res?.prompt)) {
      promptEl.value = res.brief || res.prompt;
    }
  } catch (err) {
    alert('Could not enhance brief: ' + err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Enhance Brief'; }
  }
}

async function startBragGeneration() {
  const urlInput = document.getElementById('brag-url-input');
  const runBtn = document.getElementById('brag-run-btn');
  const url = String(urlInput?.value || '').trim();
  if (!url) {
    alert('Please enter a website URL or public GitHub repo URL.');
    return;
  }

  const tone = document.getElementById('brag-tone-select')?.value || 'cinematic';
  const format = document.getElementById('brag-format-select')?.value || 'landscape';
  const duration = Number(document.getElementById('brag-duration-input')?.value || 20);
  const customTone = String(document.getElementById('brag-custom-tone')?.value || '').trim();
  const customPrompt = String(document.getElementById('brag-custom-prompt')?.value || '').trim();
  const noMusic = Boolean(document.getElementById('brag-no-music')?.checked);
  const noSfx = Boolean(document.getElementById('brag-no-sfx')?.checked);

  if (runBtn) {
    runBtn.disabled = true;
    runBtn.textContent = 'Starting...';
  }

  try {
    const job = await apiFetch('/api/brag', {
      method: 'POST',
      body: JSON.stringify({ url, tone, customTone, customPrompt, format, duration, noMusic, noSfx }),
    });
    bragCurrentJobId = job.jobId;
    renderBragProgress(job);
    await loadBragJobs(false);
    startBragPolling(job.jobId);
  } catch (err) {
    alert('Failed to start launch video: ' + err.message);
  } finally {
    if (runBtn) {
      runBtn.disabled = false;
      runBtn.innerHTML = '<span>Generate Launch Video</span>';
    }
  }
}

async function loadBragJobs(keepSelection = true) {
  const listEl = document.getElementById('brag-history-list');
  if (!listEl) return;

  try {
    const data = await apiFetch('/api/brag?limit=20');
    bragJobsCache = Array.isArray(data?.jobs) ? data.jobs : [];

    if (bragJobsCache.length === 0) {
      listEl.innerHTML = '<div class="empty-msg">No launch videos yet.</div>';
      document.getElementById('brag-detail-empty')?.classList.remove('hidden');
      document.getElementById('brag-detail-content')?.classList.add('hidden');
      return;
    }

    listEl.innerHTML = bragJobsCache.map((j) => {
      const active = j.jobId === bragCurrentJobId ? ' active' : '';
      const dotClass = j.status === 'done' ? 'green' : (j.status === 'failed' ? 'red' : 'amber');
      return `
        <button type="button" class="brag-history-item${active}" data-brag-id="${escHtml(j.jobId)}">
          <div class="brag-history-top">
            <span class="dot ${dotClass}"></span>
            <span class="brag-history-url">${escHtml(j.url)}</span>
          </div>
          <div class="brag-history-meta">${escHtml(j.tone || 'cinematic')} · ${escHtml(j.format || 'landscape')} · ${escHtml(j.status)}</div>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('[data-brag-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectBragJob(btn.dataset.bragId));
    });

    const targetId = (keepSelection && bragCurrentJobId && bragJobsCache.some((j) => j.jobId === bragCurrentJobId))
      ? bragCurrentJobId
      : (bragCurrentJobId || bragJobsCache[0].jobId);

    const targetJob = bragJobsCache.find((j) => j.jobId === targetId) || bragJobsCache[0];
    if (targetJob) {
      renderBragDetail(targetJob);
      if (targetJob.status === 'running' || targetJob.status === 'queued') {
        startBragPolling(targetJob.jobId);
      }
    }
  } catch (err) {
    listEl.innerHTML = `<div class="empty-msg">Error: ${escHtml(err.message)}</div>`;
  }
}

async function selectBragJob(jobId) {
  bragCurrentJobId = jobId;
  document.querySelectorAll('.brag-history-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.bragId === jobId);
  });
  try {
    const job = await apiFetch(`/api/brag/${encodeURIComponent(jobId)}`);
    renderBragDetail(job);
    if (job.status === 'running' || job.status === 'queued') {
      startBragPolling(jobId);
    } else {
      stopBragPolling();
    }
  } catch (err) {
    alert(err.message);
  }
}

function renderBragProgress(job) {
  const box = document.getElementById('brag-progress-box');
  const label = document.getElementById('brag-progress-label');
  const pctEl = document.getElementById('brag-progress-pct');
  const fill = document.getElementById('brag-progress-fill');
  if (!box) return;

  if (!job || (job.status !== 'running' && job.status !== 'queued')) {
    box.classList.add('hidden');
    return;
  }

  box.classList.remove('hidden');
  const done = Number(job.progress?.done || 0);
  const total = Math.max(1, Number(job.progress?.total || 5));
  const pct = Math.min(95, Math.round((done / total) * 100));
  if (label) label.textContent = job.progress?.label || 'Processing...';
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (fill) fill.style.width = `${pct}%`;
}

function renderBragDetail(job) {
  if (!job) return;
  bragCurrentJobId = job.jobId;
  renderBragProgress(job);

  const emptyEl = document.getElementById('brag-detail-empty');
  const contentEl = document.getElementById('brag-detail-content');
  if (emptyEl) emptyEl.classList.add('hidden');
  if (contentEl) contentEl.classList.remove('hidden');

  const titleEl = document.getElementById('brag-detail-title');
  const metaEl = document.getElementById('brag-detail-meta');
  const player = document.getElementById('brag-video-player');
  const dlBtn = document.getElementById('brag-download-btn');
  const shareEl = document.getElementById('brag-share-copy');
  const creditsEl = document.getElementById('brag-credits-line');
  const planEl = document.getElementById('brag-plan-pre');

  if (titleEl) titleEl.textContent = job.url;
  const sizeMb = job.sizeBytes ? `${(job.sizeBytes / (1024 * 1024)).toFixed(2)} MB · ` : '';
  const storeTag = job.storageProvider ? `${job.storageProvider} · ` : '';
  if (metaEl) {
    metaEl.textContent = `${job.tone || 'cinematic'} · ${job.format || 'landscape'} · ${job.durationSec || 20}s · ${sizeMb}${storeTag}Status: ${job.status}${job.error ? ' (' + job.error + ')' : ''}`;
  }

  if (player) {
    if (job.videoUrl) {
      if (player.getAttribute('src') !== job.videoUrl) {
        player.src = job.videoUrl;
      }
      if (job.posterUrl) player.poster = job.posterUrl;
      player.classList.remove('hidden');
    } else {
      player.removeAttribute('src');
      player.classList.add('hidden');
    }
  }

  if (dlBtn) {
    const safeVideoUrl = sanitizeHref(job.videoUrl);
    if (job.videoUrl && safeVideoUrl !== '#') {
      dlBtn.href = safeVideoUrl;
      dlBtn.classList.remove('hidden');
    } else {
      dlBtn.classList.add('hidden');
    }
  }

  if (shareEl) shareEl.textContent = job.shareCopy || (job.status === 'failed' ? `Error: ${job.error || 'Failed'}` : 'Share copy will appear once composed...');
  if (creditsEl) creditsEl.textContent = job.creditsLine || 'Music: Sascha Ende, ende.app (CC BY 4.0) · SFX: Kenney (CC0)';
  if (planEl) planEl.textContent = job.planMd || 'Storyboard will appear once composed...';
}

function startBragPolling(jobId) {
  stopBragPolling();
  bragPollTimer = setInterval(async () => {
    const view = document.getElementById('view-brag-video');
    if (!view || !view.classList.contains('active')) {
      stopBragPolling();
      return;
    }
    if (document.visibilityState === 'hidden') return;
    try {
      const job = await apiFetch(`/api/brag/${encodeURIComponent(jobId)}`);
      if (job.jobId === bragCurrentJobId) {
        renderBragDetail(job);
      }
      if (job.status === 'done' || job.status === 'failed') {
        stopBragPolling();
        loadBragJobs(true);
      }
    } catch (_) {}
  }, 6000);
}

function stopBragPolling() {
  if (bragPollTimer) {
    clearInterval(bragPollTimer);
    bragPollTimer = null;
  }
}

async function rerunCurrentBragJob() {
  if (!bragCurrentJobId) return;
  try {
    const job = await apiFetch(`/api/brag/${encodeURIComponent(bragCurrentJobId)}/rerun`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    bragCurrentJobId = job.jobId;
    renderBragProgress(job);
    await loadBragJobs(true);
    startBragPolling(job.jobId);
  } catch (err) {
    alert('Re-run failed: ' + err.message);
  }
}

async function deleteCurrentBragJob() {
  if (!bragCurrentJobId) return;
  if (!confirm('Delete this launch video job?')) return;
  try {
    await apiFetch(`/api/brag/${encodeURIComponent(bragCurrentJobId)}`, { method: 'DELETE' });
    bragCurrentJobId = null;
    stopBragPolling();
    await loadBragJobs(false);
  } catch (err) {
    alert('Delete failed: ' + err.message);
  }
}

// ═══════════════════════════════════════════════════════
// YOUTUBE AUTOMATE SYSTEM (Automate HQ)
// ═══════════════════════════════════════════════════════

let ytAutoInitialized = false;
let ytAutoJobsCache = [];
let ytAutoCurrentJobId = null;
let ytStudioOverview = null;
let ytStudioPollTimer = null;
let ytStudioWatchTimer = null;
let ytStudioServerOffsetMs = 0;
let ytStudioAutoTickInFlight = false;
let ytStudioLastAutoTickAt = 0;
let ytStudioBusy = false;
let ytAutoSettingsCache = {
  dailyCount: 6,
  publishMode: 'scheduled',
  scheduleStartHourIst: 9,
  scheduleGapHours: 2,
  nicheWeights: {
    podcasts: 50,
    gaming: 50,
  },
};

const YT_NICHE_LABELS = {
  podcasts: 'Podcasts & Interviews',
  gaming: 'Gaming & Facecam',
  podcasts_business: 'Podcasts & Interviews',
  podcasts_tech_ai: 'Podcasts & Interviews',
  podcasts_mindset: 'Podcasts & Interviews',
  gaming_gameplay: 'Gaming & Facecam',
  gaming_challenges: 'Gaming & Facecam',
  tech_ai: 'Podcasts & Interviews',
  finance_money: 'Podcasts & Interviews',
  motivation_mindset: 'Podcasts & Interviews',
  trending_culture: 'Gaming & Facecam',
};

function formatCompactCount(num) {
  const n = Number(num || 0);
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
}

function formatHourSlotLabel(hour24) {
  const h = ((Number(hour24) % 24) + 24) % 24;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:00 ${ampm}`;
}

function initYtAutomateWorkspace() {
  if (!ytAutoInitialized) {
    ytAutoInitialized = true;
    document.getElementById('yt-auto-toggle-settings-btn')?.addEventListener('click', () => {
      document.getElementById('yt-auto-settings-drawer')?.classList.toggle('hidden');
    });
    document.getElementById('yt-auto-save-settings-btn')?.addEventListener('click', saveYtAutoSettings);
    document.getElementById('yt-auto-daily-run-btn')?.addEventListener('click', triggerYtDailyRun);
    document.getElementById('yt-auto-audit-btn')?.addEventListener('click', triggerYtAudit);
    document.getElementById('yt-auto-clip-url-btn')?.addEventListener('click', triggerYtManualClip);
    document.getElementById('yt-auto-refresh-btn')?.addEventListener('click', () => loadYtAutoJobs());
    document.getElementById('studio-collect-btn')?.addEventListener('click', triggerStudioCollect);
    document.getElementById('studio-generate-btn')?.addEventListener('click', triggerStudioGenerate);
    document.getElementById('studio-upload-btn')?.addEventListener('click', triggerStudioUpload);
    document.getElementById('studio-loop-btn')?.addEventListener('click', triggerStudioLoop);
    document.getElementById('studio-pause-btn')?.addEventListener('click', triggerStudioPause);
    document.getElementById('studio-cookies-refreshed-btn')?.addEventListener('click', triggerStudioCookiesRefreshed);
    document.getElementById('studio-refresh-btn')?.addEventListener('click', () => loadStudioOverview());
    document.getElementById('studio-clear-error-videos-btn')?.addEventListener('click', clearStudioErrorVideos);
    document.getElementById('yt-clear-errors-btn')?.addEventListener('click', clearYtErrorClips);
    document.getElementById('yt-clean-storage-btn')?.addEventListener('click', cleanYtUploadedStorage);
    document.getElementById('yt-showcase-filters')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-yt-filter]');
      if (!btn) return;
      ytShowcaseFilter = btn.dataset.ytFilter || 'all';
      document.querySelectorAll('#yt-showcase-filters .yt-filter-pill').forEach((p) => {
        p.classList.toggle('active', p === btn);
      });
      renderYtShowcaseList();
    });
  }
  if (!ytStudioPollTimer) {
    ytStudioPollTimer = setInterval(() => {
      const view = document.getElementById('view-yt-automate');
      if (!view?.classList.contains('active') || document.visibilityState === 'hidden') return;
      const pipe = ytStudioOverview?.pipeline || [];
      const hasRendering = pipe.some((p) => ['queued', 'rendering'].includes(p.key) && Number(p.count || 0) > 0);
      const loop = ytStudioOverview?.loop;
      const loopRunning = Boolean(loop?.enabled) && !['paused', 'completed_today'].includes(loop?.status);
      if (hasRendering || loopRunning) {
        loadStudioOverview({ silent: true });
      }
    }, 60000);
  }
  if (!ytStudioWatchTimer) {
    ytStudioWatchTimer = setInterval(() => {
      const view = document.getElementById('view-yt-automate');
      if (view?.classList.contains('active')) updateStudioLiveWatch();
    }, 1000);
  }
  updateStudioLiveWatch();
  loadYtConnectionStatus();
  loadYtAutoSettings().then(() => {
    loadYtAutoJobs();
    loadStudioOverview();
  });
}

function formatIstLiveClock(ms) {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms)) + ' IST';
  } catch (_) {
    return '--:--:-- IST';
  }
}

function formatStudioCountdown(targetMs, nowMs) {
  if (!targetMs) return '';
  const diffSec = Math.floor((Number(targetMs) - nowMs) / 1000);
  if (diffSec <= 0) return 'due now';
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `in ${hrs}h ${p(mins)}m ${p(secs)}s` : `in ${p(mins)}m ${p(secs)}s`;
}

async function maybeAutoTickStudio(nowMs) {
  const data = ytStudioOverview;
  const loop = data?.loop;
  if (!data || !loop || ytStudioBusy || ytStudioAutoTickInFlight) return;
  const running = Boolean(loop.enabled) && !['paused', 'completed_today'].includes(loop.status);
  if (!running) return;

  const nextActionDue = !loop.nextActionAt || Number(loop.nextActionAt) <= nowMs;
  const nextUploadDue = Boolean(
    data.nextUploadAt
    && Number(data.nextUploadAt) <= nowMs
    && Number(data.readyCount || 0) > 0
    && Number(data.quota?.uploadsToday || 0) < Number(data.quota?.dailyUploadLimit || 6)
  );
  if (!nextActionDue && !nextUploadDue) return;
  if (Date.now() - ytStudioLastAutoTickAt < 20000) return;

  ytStudioAutoTickInFlight = true;
  ytStudioLastAutoTickAt = Date.now();
  try {
    await apiFetch('/api/studio/tick', { method: 'POST', body: '{}' });
    await loadStudioOverview({ silent: true });
  } catch (err) {
    console.warn('[studio] auto-tick warn:', err.message);
  } finally {
    ytStudioAutoTickInFlight = false;
  }
}

function updateStudioLiveWatch() {
  const nowMs = Date.now() + ytStudioServerOffsetMs;
  const clockText = formatIstLiveClock(nowMs);
  const clockEl = document.getElementById('studio-live-clock');
  if (clockEl) clockEl.textContent = clockText;

  const data = ytStudioOverview;
  if (!data) return;
  const loop = data.loop || {};
  const settings = data.settings || {};
  const running = Boolean(loop.enabled) && !['paused', 'completed_today'].includes(loop.status);

  const nextEl = document.getElementById('studio-next-action');
  if (nextEl) {
    const baseLabel = data.nextActionLabel || (running ? 'Running now' : '—');
    if (running && loop.nextActionAt) {
      const cd = formatStudioCountdown(loop.nextActionAt, nowMs);
      nextEl.textContent = `${baseLabel} (${cd})`;
    } else {
      nextEl.textContent = baseLabel;
    }
  }

  const slotsNoteEl = document.getElementById('studio-slots-note');
  if (slotsNoteEl) {
    const gapMinutes = Number(settings.uploadGapMinutes || 120);
    const uploadsToday = Number(data.quota?.uploadsToday || 0);
    const limit = Number(data.quota?.dailyUploadLimit || settings.dailyUploadLimit || 6);
    if (running && uploadsToday < limit && data.nextUploadAt) {
      const upCd = formatStudioCountdown(data.nextUploadAt, nowMs);
      slotsNoteEl.textContent = `${clockText} · ${gapMinutes} min gap · Next upload ${upCd}`;
    } else {
      slotsNoteEl.textContent = `${clockText} · ${gapMinutes} min gap`;
    }
  }

  if (document.visibilityState !== 'hidden') {
    maybeAutoTickStudio(nowMs);
  }
}

function studioWhen(ms) {
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: 'short',
    }).format(new Date(Number(ms))) + ' IST';
  } catch (_) {
    return new Date(Number(ms)).toLocaleString();
  }
}

function setStudioBusy(busy) {
  ytStudioBusy = busy;
  ['studio-collect-btn', 'studio-generate-btn', 'studio-upload-btn', 'studio-loop-btn', 'studio-pause-btn'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = busy;
  });
  if (!busy && ytStudioOverview) renderStudioOverview(ytStudioOverview);
}

async function loadStudioOverview(opts = {}) {
  if (ytStudioBusy) return;
  try {
    const data = await apiFetch('/api/studio/overview');
    const srvMs = data?.serverTimeMs || (data?.serverTime ? Date.parse(data.serverTime) : 0);
    if (Number.isFinite(srvMs) && srvMs > 0) {
      ytStudioServerOffsetMs = srvMs - Date.now();
    }
    ytStudioOverview = data;
    window.ytStudioOverview = data;
    renderStudioOverview(data);
    updateStudioLiveWatch();
    renderYtKpis(ytAutoJobsCache);
    maybeAutoTickStudio(srvMs && Number.isFinite(srvMs) ? srvMs : Date.now() + ytStudioServerOffsetMs);
  } catch (err) {
    if (!opts.silent) console.warn('[studio] overview failed:', err.message);
    const errEl = document.getElementById('studio-last-error');
    if (errEl) {
      errEl.textContent = `Studio data could not load: ${err.message}`;
      errEl.classList.remove('hidden');
    }
    const label = document.getElementById('studio-loop-label');
    if (label) label.textContent = 'Studio is not reachable. Deploy the latest backend and press Refresh Studio.';
  }
}

function renderStudioOverview(data) {
  const loop = data.loop || {};
  const stats = data.stats || {};
  const quota = data.quota || {};
  const settings = data.settings || {};
  const running = Boolean(loop.enabled) && !['paused', 'completed_today'].includes(loop.status);
  const paused = loop.status === 'paused';
  const completed = loop.status === 'completed_today';

  const badge = document.getElementById('studio-loop-badge');
  if (badge) {
    badge.className = 'studio-status-badge' + (running ? ' on' : paused ? ' paused' : completed ? ' done' : '');
    badge.textContent = running ? 'RUNNING' : paused ? 'PAUSED' : completed ? 'DONE TODAY' : 'OFF';
  }

  const label = document.getElementById('studio-loop-label');
  if (label) {
    const tickPart = loop.lastTickAt ? ` · Last tick: ${studioWhen(new Date(loop.lastTickAt).getTime())}` : '';
    const readyCountVal = Number(data.readyCount || 0);
    label.textContent = running
      ? `${loop.stepLabel || 'Loop running'}${loop.nextActionAt ? ` · Next: ${studioWhen(loop.nextActionAt)}` : ''}${tickPart}`
      : paused
        ? `${loop.stepLabel || 'Loop paused'} - resume to continue from this exact point.`
        : completed
          ? (loop.cookiesExpired && readyCountVal > 0
            ? `Today's uploads done · ${readyCountVal} ready clips queued for tomorrow (clip making paused until cookies refreshed).`
            : 'All uploads for today are complete. The next cycle starts at 00:15 IST.')
          : 'Loop is off - start it to collect, render and upload automatically.';
  }

  const limit = Number(quota.dailyUploadLimit || settings.dailyUploadLimit || 6);
  const uploaded = Number(quota.uploadsToday || 0);
  const pct = limit > 0 ? Math.min(100, Math.round((uploaded / limit) * 100)) : 0;
  const fill = document.getElementById('studio-progress-fill');
  if (fill) fill.style.width = `${pct}%`;
  const progressText = document.getElementById('studio-progress-text');
  if (progressText) {
    progressText.textContent = `${uploaded} / ${limit} uploads completed today · ${Number(data.readyCount || 0)} ready · ${Number(stats.videosCollected || 0)} videos collected`;
  }

  const ready = Number(data.readyCount || 0);
  const videosCollected = Number(stats.videosCollected || 0);
  const videoLimit = Number(settings.dailyVideoLimit || 10);
  const gapMinutes = Number(settings.uploadGapMinutes || 120);
  const startHour = String(settings.uploadStartHourIst ?? 8).padStart(2, '0');
  const clipsMade = Number(stats.totalClips ?? stats.clipsPlanned ?? 0);

  const nextEl = document.getElementById('studio-next-action');
  if (nextEl) nextEl.textContent = data.nextActionLabel || (running ? 'Running now' : '—');
  const uploadCount = document.getElementById('studio-upload-count');
  if (uploadCount) uploadCount.textContent = `${uploaded} / ${limit}`;
  const readyCount = document.getElementById('studio-ready-count');
  if (readyCount) readyCount.textContent = String(ready);
  const videoCount = document.getElementById('studio-video-count');
  if (videoCount) videoCount.textContent = `${videosCollected} / ${videoLimit}`;

  const collectState = document.getElementById('studio-collect-state');
  if (collectState) collectState.textContent = `${videosCollected} / ${videoLimit} videos stored`;
  const generateState = document.getElementById('studio-generate-state');
  if (generateState) generateState.textContent = `${clipsMade} clips made · ${Number(stats.clipsReady || 0)} ready`;
  const uploadState = document.getElementById('studio-upload-state');
  if (uploadState) uploadState.textContent = `${ready} ready · ${uploaded} / ${limit} uploaded`;
  const loopState = document.getElementById('studio-loop-state');
  if (loopState) loopState.textContent = `${limit} uploads/day · ${startHour}:00 IST · ${gapMinutes} min gap`;

  const errEl = document.getElementById('studio-last-error');
  if (errEl) {
    if (data.lastError) {
      errEl.textContent = data.lastError;
      errEl.classList.remove('hidden');
    } else {
      errEl.classList.add('hidden');
    }
  }

  const loopBtn = document.getElementById('studio-loop-btn');
  if (loopBtn) {
    const strong = loopBtn.querySelector('strong');
    const small = loopBtn.querySelector('small');
    const cta = loopBtn.querySelector('.studio-loop-cta');
    if (running) {
      if (strong) strong.textContent = 'Loop Running';
      if (small) small.textContent = 'Use Pause Loop to stop at this point';
      if (cta) cta.textContent = 'Running';
      loopBtn.disabled = true;
    } else if (completed) {
      if (strong) strong.textContent = 'Done for Today';
      if (small) small.textContent = 'Next cycle starts at 00:15 IST';
      if (cta) cta.textContent = 'Done';
      loopBtn.disabled = true;
    } else {
      if (strong) strong.textContent = paused ? 'Resume Daily Loop' : 'Start Daily Loop';
      if (small) small.textContent = paused
        ? 'Continue from the exact paused step'
        : `${limit} public uploads from ${startHour}:00 IST every ${gapMinutes} min`;
      if (cta) cta.textContent = paused ? 'Resume' : 'Start';
      loopBtn.disabled = false;
    }
  }
  const pauseBtn = document.getElementById('studio-pause-btn');
  if (pauseBtn) pauseBtn.classList.toggle('hidden', !running);
  const cookiesBtn = document.getElementById('studio-cookies-refreshed-btn');
  if (cookiesBtn) cookiesBtn.classList.toggle('hidden', !loop.cookiesExpired);

  const subEl = document.getElementById('yt-studio-schedule-sub');
  if (subEl) {
    subEl.textContent = `Collect ${Number(settings.dailyVideoLimit || 10)} videos daily · render overnight · ${limit} public uploads from ${String(settings.uploadStartHourIst ?? 8).padStart(2, '0')}:00 IST every ${gapMinutes} min · pause/resume keeps your place`;
  }
  const badgeEl = document.getElementById('yt-schedule-badge');
  if (badgeEl) badgeEl.textContent = `${limit} uploads · ${gapMinutes} min gap`;
  const slotsNoteEl = document.getElementById('studio-slots-note');
  if (slotsNoteEl) slotsNoteEl.textContent = `IST · ${gapMinutes} min gap`;

  renderStudioPipeline(data.pipeline || []);
  renderStudioUploadSlots(data.uploadSlots || []);
  renderStudioVideos(data.recentVideos || [], stats, settings);
  renderStudioClips(data.recentClips || []);
}

function renderStudioPipeline(pipeline) {
  const el = document.getElementById('studio-pipeline');
  if (!el) return;
  if (!pipeline.length) {
    el.innerHTML = '<div class="studio-empty">Pipeline will appear after the first video is collected.</div>';
    return;
  }
  el.innerHTML = pipeline.map((p) => `
    <div class="studio-pipeline-item ${escHtml(p.key)}">
      <strong>${Number(p.count || 0)}</strong>
      <span>${escHtml(p.label)}</span>
    </div>
  `).join('');
}

function renderStudioUploadSlots(slots) {
  const el = document.getElementById('studio-upload-slots');
  if (!el) return;
  if (!slots.length) {
    el.innerHTML = '<div class="studio-empty">Upload times will appear after the first daily collection.</div>';
    return;
  }
  el.innerHTML = slots.map((s) => {
    const labels = {
      uploaded: s.uploadedAt ? `Uploaded ${s.uploadedAt}` : 'Uploaded',
      next: 'Due Now',
      scheduled: 'Scheduled',
      missed: 'Missed',
      open: 'Open',
    };
    return `<div class="studio-slot ${escHtml(s.status)}">
      <div class="studio-slot-time">${escHtml(s.label)}</div>
      <div class="studio-slot-state">${escHtml(labels[s.status] || s.status)}</div>
    </div>`;
  }).join('');
}

function renderStudioVideos(videos, stats, settings) {
  const el = document.getElementById('studio-videos-list');
  const note = document.getElementById('studio-video-note');
  const clearBtn = document.getElementById('studio-clear-error-videos-btn');
  if (note) note.textContent = `${Number(stats.videosCollected || videos.length)} / ${Number(settings.dailyVideoLimit || 10)} collected today`;
  const hasErrors = videos.some((v) => v.status === 'error' || v.status === 'skipped');
  if (clearBtn) clearBtn.style.display = hasErrors ? '' : 'none';
  if (!el) return;
  if (!videos.length) {
    el.innerHTML = '<div class="studio-empty">No videos collected yet. Use “Collect 10 Links” or start the daily loop.</div>';
    return;
  }
  el.innerHTML = videos.map((v, i) => {
    const status = String(v.status || 'collected');
    const clips = Number(v.clipCount || 0);
    const isErr = status === 'error' || status === 'skipped';
    const removeBtn = isErr
      ? `<button type="button" class="btn-small btn-danger-subtle" data-delete-studio-video="${escHtml(v.videoId)}" title="Remove failed video to collect a fresh link">×</button>`
      : '';
    return `<div class="studio-video-row${isErr ? ' has-remove' : ''}" title="${escHtml(v.error || v.title || '')}">
      <div class="studio-video-rank">${i + 1}</div>
      <a class="studio-video-main studio-video-main-link" href="${escHtml(sanitizeHref(v.url || `https://www.youtube.com/watch?v=${v.videoId}`))}" target="_blank" rel="noopener noreferrer">
        <div class="studio-video-title">${escHtml(v.title || v.videoId)}</div>
        <div class="studio-video-meta">${escHtml(v.channelTitle || 'YouTube')} · ${formatCompactCount(v.viewCount || 0)} views${v.durationSec ? ` · ${Math.round(Number(v.durationSec) / 60)} min` : ''}</div>
      </a>
      <span class="studio-pill ${escHtml(status)}">${escHtml(status.replace(/_/g, ' '))}</span>
      <span class="studio-video-count">${clips} ${clips === 1 ? 'clip' : 'clips'}</span>
      ${removeBtn}
    </div>`;
  }).join('');
  el.querySelectorAll('[data-delete-studio-video]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const videoId = btn.dataset.deleteStudioVideo;
      if (!videoId) return;
      btn.disabled = true;
      try {
        await apiFetch(`/api/studio/videos/${encodeURIComponent(videoId)}`, { method: 'DELETE' });
        await loadStudioOverview();
        await loadYtAutoJobs();
      } catch (err) {
        alert('Failed to remove video: ' + err.message);
        btn.disabled = false;
      }
    });
  });
}

function renderStudioClips(clips) {
  const el = document.getElementById('studio-clips-grid');
  const note = document.getElementById('studio-clips-note');
  if (note) note.textContent = `${clips.length} active / today`;
  if (!el) return;
  if (!clips.length) {
    el.innerHTML = '<div class="studio-empty">No active clips in queue. Collect videos, then generate clips.</div>';
    return;
  }
  el.innerHTML = clips.map((j) => {
    const status = String(j.status || 'queued');
    const isSchedFuture = Boolean(j.scheduledPublishAt && new Date(j.scheduledPublishAt).getTime() > Date.now());
    const statusClass = status === 'rendered'
      ? 'clips_ready'
      : isSchedFuture
        ? 'clipping'
        : (status === 'uploaded' || status === 'done')
          ? 'clips_ready'
          : status === 'error' ? 'error' : 'clipping';
    const thumb = j.posterUrl
      ? `<img src="${escHtml(j.posterUrl)}" alt="" loading="lazy" />`
      : j.clipVideoUrl
        ? `<video src="${escHtml(j.clipVideoUrl)}" muted playsinline preload="metadata"></video>`
        : `<div class="studio-clip-placeholder">${status === 'error' ? 'Render failed' : 'Rendering…'}</div>`;
    const views = Number(j.audit?.views || 0);
    const likes = Number(j.audit?.likes || 0);
    const comments = Number(j.audit?.comments || 0);
    const statusLabel = status === 'rendered'
      ? 'ready'
      : isSchedFuture
        ? (j.scheduleSlotLabel ? `YT ${j.scheduleSlotLabel.replace(' IST', '')}` : 'scheduled')
        : (status === 'uploaded' || status === 'done')
          ? 'uploaded'
          : ['running', 'queued', 'rendering'].includes(status) && j.progress?.phase
            ? `phase ${j.progress.phase}/5`
            : status.replace(/_/g, ' ');
    const actionEl = j.youtubeUrl && sanitizeHref(j.youtubeUrl) !== '#'
      ? `<a href="${escHtml(sanitizeHref(j.youtubeUrl))}" target="_blank" rel="noopener noreferrer">YouTube ↗</a>`
      : status === 'rendered'
        ? `<div class="studio-clip-btns"><button type="button" class="btn-small btn-accent" data-upload-clip="${escHtml(j.jobId)}">Upload</button><button type="button" class="btn-small btn-danger-subtle" data-delete-clip="${escHtml(j.jobId)}" title="Delete clip">×</button></div>`
      : status === 'error'
        ? `<div class="studio-clip-btns"><button type="button" class="btn-small" data-retry-clip="${escHtml(j.jobId)}">Retry</button><button type="button" class="btn-small btn-danger-subtle" data-delete-clip="${escHtml(j.jobId)}" title="Delete failed clip">×</button></div>`
        : `<span>${escHtml(statusLabel)}</span>`;
    return `<div class="studio-clip-card" title="${escHtml(j.error || j.title || '')}">
      <div class="studio-clip-thumb">${thumb}</div>
      <div class="studio-clip-body">
        <div class="studio-clip-title">${escHtml(j.title || 'Short')}</div>
        <div class="studio-clip-row">
          <span class="studio-pill ${escHtml(statusClass)}">${escHtml(statusLabel)}</span>
          ${actionEl}
        </div>
        <div class="studio-clip-metrics">
          <span>${formatCompactCount(views)} views</span>
          <span>${formatCompactCount(likes)} likes</span>
          <span>${formatCompactCount(comments)} comments</span>
        </div>
      </div>
    </div>`;
  }).join('');
  el.querySelectorAll('[data-upload-clip]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const jobId = btn.dataset.uploadClip;
      if (!jobId) return;
      btn.disabled = true;
      btn.textContent = 'Uploading...';
      try {
        await apiFetch(`/api/clips/${encodeURIComponent(jobId)}/upload`, { method: 'POST', body: '{}' });
        await loadStudioOverview();
        await loadYtAutoJobs();
      } catch (err) {
        alert('Upload failed: ' + err.message);
        btn.disabled = false;
        btn.textContent = 'Upload';
      }
    });
  });
  el.querySelectorAll('[data-retry-clip]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const jobId = btn.dataset.retryClip;
      if (!jobId) return;
      btn.disabled = true;
      try {
        await apiFetch(`/api/studio/clips/${encodeURIComponent(jobId)}/retry`, { method: 'POST', body: '{}' });
        await loadStudioOverview();
        await loadYtAutoJobs();
      } catch (err) {
        alert('Retry failed: ' + err.message);
        btn.disabled = false;
      }
    });
  });
  el.querySelectorAll('[data-delete-clip]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const jobId = btn.dataset.deleteClip;
      if (!jobId) return;
      btn.disabled = true;
      try {
        await apiFetch(`/api/clips/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
        await loadStudioOverview();
        await loadYtAutoJobs();
      } catch (err) {
        alert('Delete failed: ' + err.message);
        btn.disabled = false;
      }
    });
  });
}

async function runStudioAction(btn, fn) {
  if (ytStudioBusy) return;
  setStudioBusy(true);
  let result = null;
  try {
    result = await fn();
  } catch (err) {
    alert('Studio action failed: ' + err.message);
  } finally {
    setStudioBusy(false);
  }
  if (result) await loadStudioOverview();
  return result;
}

async function triggerStudioCollect() {
  await runStudioAction(document.getElementById('studio-collect-btn'), async () => {
    const res = await apiFetch('/api/studio/collect', { method: 'POST', body: '{}' });
    alert(`Collected ${res.added?.length || 0} new links. Total today: ${res.videos?.length || 0} videos.`);
    return res;
  });
}

async function triggerStudioGenerate() {
  await runStudioAction(document.getElementById('studio-generate-btn'), async () => {
    let processed = 0;
    let created = 0;
    let skipped = 0;
    let pending = 1;
    let rounds = 0;

    // The API processes a small batch per request so it stays inside the
    // serverless timeout. Keep calling until every collected video has jobs.
    while (pending > 0 && rounds < 8) {
      const res = await apiFetch('/api/studio/generate-clips', {
        method: 'POST',
        body: JSON.stringify({ limit: 2 }),
      });
      processed += Number(res.processed || 0);
      created += Number(res.created || 0);
      skipped += Number(res.skipped?.length || 0);
      pending = Number(res.pending || 0);
      rounds += 1;
      if (!res.processed && !res.created) break;
    }

    const skipMsg = skipped ? ` Skipped ${skipped} without captions/suitable segments.` : '';
    alert(`Processed ${processed} videos and created ${created} clip jobs.${skipMsg}`);
    return { processed, created, pending };
  });
}

async function triggerStudioUpload() {
  await runStudioAction(document.getElementById('studio-upload-btn'), async () => {
    const res = await apiFetch('/api/studio/upload-next', { method: 'POST', body: '{}' });
    if (res.skipped) alert(res.reason || 'Nothing to upload yet.');
    else alert(`Uploaded: ${res.job?.clipTitle || res.job?.sourceTitle || 'Short'} (${res.uploadsToday}/${res.limit} today)`);
    return res;
  });
}

async function triggerStudioLoop() {
  const btn = document.getElementById('studio-loop-btn');
  await runStudioAction(btn, async () => {
    const res = await apiFetch('/api/studio/loop/start', { method: 'POST', body: '{}' });
    const tickErr = res.tick?.error ? ` First tick warning: ${res.tick.error}` : '';
    alert(`Daily loop is on. It will continue from the current point.${tickErr}`);
    return res;
  });
}

async function triggerStudioPause() {
  await runStudioAction(document.getElementById('studio-pause-btn'), async () => {
    const res = await apiFetch('/api/studio/loop/pause', { method: 'POST', body: '{}' });
    alert(`Loop paused: ${res.loop?.stepLabel || 'saved current position'}.`);
    return res;
  });
}

async function triggerStudioCookiesRefreshed() {
  await runStudioAction(document.getElementById('studio-cookies-refreshed-btn'), async () => {
    const res = await apiFetch('/api/studio/cookies-refreshed', { method: 'POST', body: '{}' });
    const retried = Number(res.retriedClipsCount || 0);
    alert(`Cookies marked refreshed and loop resumed.${retried > 0 ? ` Retried ${retried} failed clip(s).` : ''}`);
    return res;
  });
}

async function loadYtConnectionStatus() {
  const pillEl = document.getElementById('yt-auto-channel-pill');
  const statusEl = document.getElementById('yt-auto-conn-status');
  const avatarEl = document.getElementById('yt-auto-channel-avatar');
  try {
    const res = await apiFetch('/api/clips/youtube/status');
    if (res.connected) {
      pillEl?.classList.remove('disconnected');
      pillEl?.classList.add('connected');
      if (statusEl) {
        const subs = formatCompactCount(res.subscriberCount || 0);
        statusEl.textContent = `${res.channelTitle || 'YouTube Channel'} · ${subs} subs · Connected`;
      }
      if (avatarEl && res.thumbnailUrl) {
        avatarEl.src = res.thumbnailUrl;
        avatarEl.classList.remove('hidden');
      } else {
        avatarEl?.classList.add('hidden');
      }
    } else {
      pillEl?.classList.remove('connected');
      pillEl?.classList.add('disconnected');
      avatarEl?.classList.add('hidden');
      if (statusEl) {
        statusEl.textContent = res.credentialsConfigured
          ? 'YouTube channel unavailable'
          : 'Add YouTube channel credentials to server environment';
      }
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `Status error: ${err.message}`;
  }
}

async function loadYtAutoSettings() {
  try {
    const res = await apiFetch('/api/clips/settings');
    const s = res.settings || {};
    ytAutoSettingsCache = { ...ytAutoSettingsCache, ...s };

    let studioSettings = null;
    try {
      const studioRes = await apiFetch('/api/studio/settings');
      studioSettings = studioRes.settings || null;
    } catch (_) {}

    const countEl = document.getElementById('yt-auto-count');
    const studioUploadsEl = document.getElementById('studio-auto-uploads');
    const studioGapEl = document.getElementById('studio-auto-gap-min');
    const modeEl = document.getElementById('yt-auto-publish-mode');
    const startEl = document.getElementById('yt-auto-start-hour');
    const regEl = document.getElementById('yt-auto-region');
    const bragEl = document.getElementById('yt-auto-brag-overlay');
    const optEl = document.getElementById('yt-auto-optimize-niches');

    if (countEl) countEl.value = studioSettings?.dailyVideoLimit ?? s.dailyCount ?? 10;
    if (studioUploadsEl) studioUploadsEl.value = studioSettings?.dailyUploadLimit ?? 6;
    if (studioGapEl) studioGapEl.value = studioSettings?.uploadGapMinutes ?? 120;
    if (modeEl) modeEl.value = s.publishMode || 'scheduled';
    if (startEl) startEl.value = String(studioSettings?.uploadStartHourIst ?? s.scheduleStartHourIst ?? 8);
    if (regEl) regEl.value = s.regionCode || 'IN';
    if (bragEl) bragEl.checked = s.useBragOverlay !== false;
    if (optEl) optEl.checked = s.autoOptimizeNiches !== false;

    renderYtNicheBars(s.nicheWeights, s.lastAuditReport?.nicheScores);
    if (s.lastAuditReport?.aiInsight) {
      const insEl = document.getElementById('yt-auto-audit-insight');
      if (insEl) insEl.textContent = s.lastAuditReport.aiInsight;
    }
  } catch (_) {}
}

function normalizeTwoNicheWeights(weights = {}) {
  let pod = Number(weights.podcasts || 0);
  let gam = Number(weights.gaming || 0);
  if (!(pod > 0)) {
    pod = Number(weights.podcasts_business || 0) + Number(weights.podcasts_tech_ai || 0) + Number(weights.podcasts_mindset || 0) + Number(weights.tech_ai || 0) + Number(weights.finance_money || 0) + Number(weights.motivation_mindset || 0);
  }
  if (!(gam > 0)) {
    gam = Number(weights.gaming_gameplay || 0) + Number(weights.gaming_challenges || 0) + Number(weights.trending_culture || 0);
  }
  const total = pod + gam;
  if (total <= 0) return { podcasts: 50, gaming: 50 };
  const pPct = Math.round((pod / total) * 100);
  return { podcasts: pPct, gaming: 100 - pPct };
}

function renderYtNicheBars(weights = {}, nicheScores = null) {
  const container = document.getElementById('yt-niche-bars');
  const lineEl = document.getElementById('yt-auto-weights-line');
  if (!container) return;

  const normalized = normalizeTwoNicheWeights(weights || ytAutoSettingsCache.nicheWeights || {});
  const entries = Object.entries(normalized);
  if (entries.length === 0) return;

  const maxWeight = Math.max(50, ...entries.map(([, w]) => Number(w || 0)));
  if (lineEl) {
    const top = [...entries].sort((a, b) => Number(b[1]) - Number(a[1]))[0];
    lineEl.textContent = top ? `Focus: ${YT_NICHE_LABELS[top[0]] || top[0]} (${top[1]}%)` : 'Podcasts & Gaming';
  }

  container.innerHTML = entries.map(([key, pct]) => {
    const label = YT_NICHE_LABELS[key] || key;
    const views = Number(nicheScores?.[key]?.views || 0)
      + (key === 'podcasts'
        ? Number(nicheScores?.podcasts_business?.views || 0) + Number(nicheScores?.podcasts_tech_ai?.views || 0) + Number(nicheScores?.podcasts_mindset?.views || 0)
        : Number(nicheScores?.gaming_gameplay?.views || 0) + Number(nicheScores?.gaming_challenges?.views || 0));
    const widthPct = Math.min(100, Math.round((Number(pct || 0) / maxWeight) * 100));
    const rightTxt = views > 0 ? `${pct}% · ${formatCompactCount(views)}v` : `${pct}%`;
    return `<div class="yt-niche-row">
      <span class="yt-niche-name">${escHtml(label)}</span>
      <div class="yt-niche-track"><div class="yt-niche-fill" style="width:${widthPct}%"></div></div>
      <span class="yt-niche-val">${escHtml(rightTxt)}</span>
    </div>`;
  }).join('');
}

function renderYtScheduleSlots(jobs = []) {
  const container = document.getElementById('yt-schedule-slots');
  if (!container) return;

  const count = Math.min(8, Math.max(1, Number(ytAutoSettingsCache.dailyCount || 6)));
  const startH = Number(ytAutoSettingsCache.scheduleStartHourIst ?? 9);
  const gapH = Number(ytAutoSettingsCache.scheduleGapHours ?? 2);
  const nowMs = Date.now();

  // Group recent scheduled/today jobs into slots
  const recentJobs = jobs.slice(0, 12);
  const slotsHtml = [];
  for (let i = 0; i < count; i += 1) {
    const slotHour = startH + i * gapH;
    const label = formatHourSlotLabel(slotHour);
    const shortLabel = label.replace(':00 ', '');
    const matched = recentJobs.find((j) => j.scheduleSlotLabel && j.scheduleSlotLabel.startsWith(label.slice(0, 5)))
      || recentJobs[i];

    let stateClass = 'open';
    let stateText = 'Open';
    let titleText = 'Awaiting 02:00 AM batch';
    let jobAttr = '';

    if (matched) {
      jobAttr = ` data-slot-job="${escHtml(matched.jobId)}"`;
      titleText = matched.clipTitle || matched.sourceTitle || matched.videoId || 'Clip';
      if (matched.status === 'running' || matched.status === 'queued') {
        stateClass = 'rendering';
        stateText = 'Rendering';
      } else if (matched.youtubeUrl) {
        const pubMs = matched.scheduledPublishAt ? new Date(matched.scheduledPublishAt).getTime() : 0;
        if (pubMs > nowMs) {
          stateClass = 'scheduled';
          stateText = 'Scheduled';
        } else {
          stateClass = 'live';
          stateText = 'Live';
        }
      } else if (matched.status === 'done') {
        stateClass = 'scheduled';
        stateText = 'Ready';
      }
    }

    slotsHtml.push(`<div class="yt-slot-card"${jobAttr}>
      <div class="yt-slot-top">
        <span class="yt-slot-time">${escHtml(shortLabel)}</span>
        <span class="yt-slot-state ${stateClass}">${escHtml(stateText)}</span>
      </div>
      <div class="yt-slot-title">${escHtml(titleText)}</div>
    </div>`);
  }

  container.innerHTML = slotsHtml.join('');
  container.querySelectorAll('[data-slot-job]').forEach((el) => {
    el.addEventListener('click', () => {
      const found = ytAutoJobsCache.find((x) => x.jobId === el.dataset.slotJob);
      if (found) renderYtAutoDetail(found);
    });
  });
}

function renderYtKpis(jobs = []) {
  if (ytStudioOverview?.stats && ytStudioOverview?.quota) {
    const s = ytStudioOverview.stats;
    const q = ytStudioOverview.quota;
    const kpiShorts = document.getElementById('yt-kpi-shorts');
    const kpiShortsSub = document.getElementById('yt-kpi-shorts-sub');
    const kpiViews = document.getElementById('yt-kpi-views');
    const kpiViewsSub = document.getElementById('yt-kpi-views-sub');
    const kpiEngagement = document.getElementById('yt-kpi-engagement');
    const kpiEngSub = document.getElementById('yt-kpi-engagement-sub');
    const kpiScore = document.getElementById('yt-kpi-score');
    const kpiTopNiche = document.getElementById('yt-kpi-top-niche');
    if (kpiShorts) kpiShorts.textContent = String(Number(s.clipsPlanned || 0));
    if (kpiShortsSub) kpiShortsSub.textContent = `${Number(s.clipsReady || 0)} ready · ${Number(s.clipsUploaded || 0)} uploaded · ${Number(s.clipsFailed || 0)} failed`;
    if (kpiViews) kpiViews.textContent = formatCompactCount(s.views || 0);
    if (kpiViewsSub) kpiViewsSub.textContent = `${formatCompactCount(s.likes || 0)} likes · ${formatCompactCount(s.comments || 0)} comments`;
    if (kpiEngagement) kpiEngagement.textContent = `${Number(s.engagement || 0)}%`;
    if (kpiEngSub) kpiEngSub.textContent = `${formatCompactCount(s.subscriberCount || 0)} subscribers`;
    const weights = normalizeTwoNicheWeights(ytAutoSettingsCache?.nicheWeights || {});
    const topNicheEntry = Object.entries(weights).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
    const topNicheLabel = topNicheEntry ? `${YT_NICHE_LABELS[topNicheEntry[0]] || topNicheEntry[0]} (${topNicheEntry[1]}%)` : 'Podcasts & Gaming';
    if (kpiScore) kpiScore.textContent = s.avgScore !== null && s.avgScore !== undefined ? String(s.avgScore) : '—';
    if (kpiTopNiche) kpiTopNiche.textContent = topNicheLabel;
    return;
  }

  const total = jobs.length;
  const nowMs = Date.now();
  const liveCount = jobs.filter((j) => j.youtubeUrl && (!j.scheduledPublishAt || new Date(j.scheduledPublishAt).getTime() <= nowMs)).length;
  const schedCount = jobs.filter((j) => j.scheduledPublishAt && new Date(j.scheduledPublishAt).getTime() > nowMs).length;
  const totalViews = jobs.reduce((s, j) => s + Number(j.audit?.views || 0), 0);
  const totalLikes = jobs.reduce((s, j) => s + Number(j.audit?.likes || 0), 0);
  const totalComments = jobs.reduce((s, j) => s + Number(j.audit?.comments || 0), 0);
  const scored = jobs.filter((j) => typeof j.audit?.score === 'number');
  const avgScore = scored.length > 0
    ? (scored.reduce((s, j) => s + Number(j.audit.score), 0) / scored.length).toFixed(1)
    : '—';

  const weights = normalizeTwoNicheWeights(ytAutoSettingsCache.nicheWeights || {});
  const topNicheEntry = Object.entries(weights).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  const topNicheLabel = topNicheEntry ? `${YT_NICHE_LABELS[topNicheEntry[0]] || topNicheEntry[0]} (${topNicheEntry[1]}%)` : 'Podcasts & Gaming';

  const kpiShorts = document.getElementById('yt-kpi-shorts');
  const kpiShortsSub = document.getElementById('yt-kpi-shorts-sub');
  const kpiViews = document.getElementById('yt-kpi-views');
  const kpiEngagement = document.getElementById('yt-kpi-engagement');
  const kpiEngSub = document.getElementById('yt-kpi-engagement-sub');
  const kpiScore = document.getElementById('yt-kpi-score');
  const kpiTopNiche = document.getElementById('yt-kpi-top-niche');

  if (kpiShorts) kpiShorts.textContent = String(total);
  if (kpiShortsSub) kpiShortsSub.textContent = `${liveCount} live · ${schedCount} scheduled`;
  if (kpiViews) kpiViews.textContent = formatCompactCount(totalViews);
  if (kpiEngagement) kpiEngagement.textContent = formatCompactCount(totalLikes + totalComments);
  if (kpiEngSub) kpiEngSub.textContent = `${formatCompactCount(totalLikes)} likes · ${formatCompactCount(totalComments)} comments`;
  if (kpiScore) kpiScore.textContent = avgScore;
  if (kpiTopNiche) kpiTopNiche.textContent = topNicheLabel;
}

async function saveYtAutoSettings() {
  try {
    const dailyVideoLimit = Number(document.getElementById('yt-auto-count')?.value || 10);
    const dailyUploadLimit = Number(document.getElementById('studio-auto-uploads')?.value || 6);
    const uploadGapMinutes = Number(document.getElementById('studio-auto-gap-min')?.value || 120);
    const publishMode = document.getElementById('yt-auto-publish-mode')?.value || 'scheduled';
    const uploadStartHourIst = Number(document.getElementById('yt-auto-start-hour')?.value ?? 8);
    const scheduleGapHours = Math.min(6, Math.max(1, Math.round(uploadGapMinutes / 60)));

    const payload = {
      dailyCount: dailyVideoLimit,
      publishMode,
      scheduleStartHourIst: uploadStartHourIst,
      scheduleGapHours,
      regionCode: document.getElementById('yt-auto-region')?.value || 'IN',
      useBragOverlay: Boolean(document.getElementById('yt-auto-brag-overlay')?.checked),
      autoOptimizeNiches: Boolean(document.getElementById('yt-auto-optimize-niches')?.checked),
    };
    await apiFetch('/api/clips/settings', { method: 'POST', body: JSON.stringify(payload) });

    await apiFetch('/api/studio/settings', {
      method: 'POST',
      body: JSON.stringify({
        dailyVideoLimit,
        dailyUploadLimit,
        uploadGapMinutes,
        uploadStartHourIst,
        privacyStatus: publishMode === 'private_draft' ? 'private' : 'public',
      }),
    });

    await loadYtAutoSettings();
    await loadStudioOverview();
    renderYtScheduleSlots(ytAutoJobsCache);
    document.getElementById('yt-auto-settings-drawer')?.classList.add('hidden');
  } catch (err) {
    alert('Save failed: ' + err.message);
  }
}

async function triggerYtDailyRun() {
  const btn = document.getElementById('yt-auto-daily-run-btn');
  if (btn) btn.disabled = true;
  try {
    const count = Number(document.getElementById('yt-auto-count')?.value || 6);
    const res = await apiFetch('/api/clips/daily-run', {
      method: 'POST',
      body: JSON.stringify({ count }),
    });
    alert(`Discovered ${res.discoveredCount || 0} trending videos & queued staggered Shorts!`);
    await loadYtAutoJobs();
  } catch (err) {
    alert('Daily run failed: ' + err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function triggerYtAudit() {
  const btn = document.getElementById('yt-auto-audit-btn');
  const prevText = btn?.textContent || 'Refresh Analytics';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Auditing…';
  }
  try {
    const res = await apiFetch('/api/clips/audit', { method: 'POST', body: '{}' });
    const rep = res.report || {};
    const insEl = document.getElementById('yt-auto-audit-insight');
    if (insEl) insEl.textContent = rep.aiInsight || rep.message || 'Audit complete.';
    await loadYtAutoSettings();
    await loadYtAutoJobs();
    await loadStudioOverview();
  } catch (err) {
    alert('Audit failed: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  }
}

async function triggerYtManualClip() {
  const input = document.getElementById('yt-auto-url-input');
  const url = input?.value?.trim();
  if (!url) return alert('Paste a YouTube video URL first.');
  try {
    const job = await apiFetch('/api/clips', {
      method: 'POST',
      body: JSON.stringify({ sourceUrl: url, scheduleNextSlot: true }),
    });
    if (input) input.value = '';
    ytAutoCurrentJobId = job.jobId;
    await loadYtAutoJobs();
    await loadStudioOverview();
  } catch (err) {
    alert('Clip failed: ' + err.message);
  }
}

let ytShowcaseFilter = 'all';

async function clearStudioErrorVideos() {
  const btn = document.getElementById('studio-clear-error-videos-btn');
  if (btn) btn.disabled = true;
  try {
    const res = await apiFetch('/api/studio/videos/cleanup-errors', { method: 'POST', body: '{}' });
    await loadStudioOverview();
    await loadYtAutoJobs();
    if (res?.deletedVideos === 0) {
      alert('No error or skipped videos to remove.');
    }
  } catch (err) {
    alert('Failed to remove error videos: ' + err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function clearYtErrorClips() {
  const btn = document.getElementById('yt-clear-errors-btn');
  if (btn) btn.disabled = true;
  try {
    const res = await apiFetch('/api/clips/cleanup-errors', { method: 'POST', body: '{}' });
    await loadYtAutoJobs();
    await loadStudioOverview();
    if (res?.deletedCount === 0) {
      alert('No failed clips to clear.');
    }
  } catch (err) {
    alert('Failed to clear error clips: ' + err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function cleanYtUploadedStorage() {
  const btn = document.getElementById('yt-clean-storage-btn');
  if (btn) btn.disabled = true;
  try {
    const res = await apiFetch('/api/clips/cleanup-uploaded', { method: 'POST', body: '{}' });
    await loadYtAutoJobs();
    await loadStudioOverview();
    alert(`Cleaned ${Number(res?.cleanedCount || 0)} uploaded clip file(s) from storage.`);
  } catch (err) {
    alert('Storage cleanup failed: ' + err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderYtShowcaseList() {
  const listEl = document.getElementById('yt-auto-history-list');
  const countEl = document.getElementById('yt-showcase-count');
  const clearErrBtn = document.getElementById('yt-clear-errors-btn');

  const errorCount = ytAutoJobsCache.filter((j) => j.status === 'error').length;
  if (clearErrBtn) {
    clearErrBtn.classList.toggle('hidden', errorCount === 0);
    clearErrBtn.textContent = `Clear Failed (${errorCount})`;
  }

  const filtered = ytAutoJobsCache.filter((j) => {
    if (ytShowcaseFilter === 'ready') return j.status === 'rendered' && !j.youtubeVideoId;
    if (ytShowcaseFilter === 'uploaded') return Boolean(j.youtubeVideoId || j.status === 'uploaded' || j.status === 'done');
    if (ytShowcaseFilter === 'error') return j.status === 'error';
    return true;
  });

  if (countEl) countEl.textContent = `${filtered.length} / ${ytAutoJobsCache.length} clips`;
  if (!listEl) return;
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-msg">No ${ytShowcaseFilter === 'all' ? '' : ytShowcaseFilter + ' '}clips found.</div>`;
    return;
  }

  const nowMs = Date.now();
  listEl.innerHTML = filtered.map((j) => {
    const active = j.jobId === ytAutoCurrentJobId ? ' active' : '';
    const isSchedFuture = j.scheduledPublishAt && new Date(j.scheduledPublishAt).getTime() > nowMs;
    let statusLabel = j.status;
    let statusClass = 'open';
    if (j.status === 'error') {
      statusLabel = 'Error';
      statusClass = 'open';
    } else if (['running', 'queued', 'rendering'].includes(j.status)) {
      statusLabel = `Phase ${j.progress?.phase || 0}/5`;
      statusClass = 'rendering';
    } else if (isSchedFuture) {
      statusLabel = j.scheduleSlotLabel ? `Sched ${j.scheduleSlotLabel.replace(' IST', '')}` : 'Scheduled';
      statusClass = 'scheduled';
    } else if (j.youtubeUrl) {
      statusLabel = 'Live';
      statusClass = 'live';
    } else if (j.status === 'rendered') {
      statusLabel = 'Ready';
      statusClass = 'scheduled';
    } else if (j.status === 'done' || j.status === 'uploaded') {
      statusLabel = 'Uploaded';
      statusClass = 'live';
    }

    const thumbHtml = j.posterUrl
      ? `<img src="${escHtml(j.posterUrl)}" alt="" loading="lazy" />`
      : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>`;

    const views = j.audit?.views ?? null;
    const likes = j.audit?.likes ?? null;
    const statsRow = views !== null
      ? `<div class="yt-reel-stats"><span>${formatCompactCount(views)} views</span><span>${formatCompactCount(likes)} likes</span><span>Score ${j.audit?.score ?? '—'}</span></div>`
      : `<div class="yt-reel-stats"><span>${escHtml(j.progress?.label || j.status)}</span></div>`;

    const delBtn = j.status === 'error'
      ? `<button type="button" class="btn-small btn-danger-subtle yt-reel-del-btn" data-delete-showcase="${escHtml(j.jobId)}" title="Remove failed clip">Remove</button>`
      : '';

    return `<div class="yt-reel-card${active}" data-clip-id="${escHtml(j.jobId)}">
      <div class="yt-reel-thumb">${thumbHtml}</div>
      <div class="yt-reel-info">
        <div class="yt-reel-title">${escHtml(j.clipTitle || j.sourceTitle || j.videoId)}</div>
        <div class="yt-reel-meta">
          <span class="yt-slot-state ${statusClass}">${escHtml(statusLabel)}</span>
          <span>${escHtml(YT_NICHE_LABELS[j.niche] || j.niche || 'general')}</span>
          ${delBtn}
        </div>
        ${statsRow}
      </div>
    </div>`;
  }).join('');

  listEl.querySelectorAll('[data-delete-showcase]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const jobId = btn.dataset.deleteShowcase;
      if (!jobId) return;
      btn.disabled = true;
      try {
        await apiFetch(`/api/clips/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
        if (ytAutoCurrentJobId === jobId) ytAutoCurrentJobId = null;
        await loadYtAutoJobs();
        await loadStudioOverview();
      } catch (err) {
        alert('Delete failed: ' + err.message);
        btn.disabled = false;
      }
    });
  });

  listEl.querySelectorAll('[data-clip-id]').forEach((el) => {
    el.addEventListener('click', () => {
      const found = ytAutoJobsCache.find((x) => x.jobId === el.dataset.clipId);
      if (found) renderYtAutoDetail(found);
    });
  });
}

async function loadYtAutoJobs() {
  const listEl = document.getElementById('yt-auto-history-list');
  try {
    const res = await apiFetch('/api/clips?limit=100');
    ytAutoJobsCache = res.jobs || [];
    renderYtKpis(ytAutoJobsCache);
    renderYtScheduleSlots(ytAutoJobsCache);
    renderYtShowcaseList();

    if (ytAutoCurrentJobId) {
      const sel = ytAutoJobsCache.find((x) => x.jobId === ytAutoCurrentJobId);
      if (sel) renderYtAutoDetail(sel);
    } else if (ytAutoJobsCache[0]) {
      renderYtAutoDetail(ytAutoJobsCache[0]);
    }
  } catch (err) {
    if (listEl) listEl.innerHTML = `<div class="empty-msg">Error: ${escHtml(err.message)}</div>`;
  }
}

function renderYtAutoDetail(job) {
  ytAutoCurrentJobId = job.jobId;
  document.getElementById('yt-auto-detail-empty')?.classList.add('hidden');
  document.getElementById('yt-auto-detail-content')?.classList.remove('hidden');

  const titleEl = document.getElementById('yt-auto-detail-title');
  const metaEl = document.getElementById('yt-auto-detail-meta');
  const retryBtn = document.getElementById('yt-auto-retry-btn');
  const uploadNowBtn = document.getElementById('yt-auto-upload-now-btn');
  const refreshSeoBtn = document.getElementById('yt-auto-refresh-seo-btn');
  const deleteBtn = document.getElementById('yt-auto-delete-btn');
  const ytLink = document.getElementById('yt-auto-yt-link');
  const dlLink = document.getElementById('yt-auto-download-link');
  const player = document.getElementById('yt-auto-video-player');
  const capPre = document.getElementById('yt-auto-caption-pre');
  const audMetrics = document.getElementById('yt-auto-audit-metrics');
  const audPre = document.getElementById('yt-auto-clip-audit-pre');

  if (titleEl) titleEl.textContent = job.clipTitle || job.sourceTitle || 'Clip';
  if (metaEl) {
    const slotPart = job.scheduleSlotLabel ? ` · Slot: ${job.scheduleSlotLabel}` : '';
    metaEl.textContent = `${YT_NICHE_LABELS[job.niche] || job.niche || 'general'} · ${job.clipStartSec ?? '?'}s–${job.clipEndSec ?? '?'}s${slotPart} · Status: ${job.status}${job.error ? ` · ${job.error}` : ''}`;
  }
  if (uploadNowBtn) {
    const canUploadNow = job.status === 'rendered' && Boolean(job.clipVideoUrl) && !job.youtubeVideoId;
    uploadNowBtn.classList.toggle('hidden', !canUploadNow);
    uploadNowBtn.disabled = false;
    uploadNowBtn.textContent = 'Upload Now';
    uploadNowBtn.onclick = async () => {
      uploadNowBtn.disabled = true;
      uploadNowBtn.textContent = 'Uploading…';
      try {
        await apiFetch(`/api/clips/${encodeURIComponent(job.jobId)}/upload`, { method: 'POST', body: '{}' });
        await loadYtAutoJobs();
        await loadStudioOverview();
      } catch (err) {
        alert('Upload failed: ' + err.message);
        uploadNowBtn.disabled = false;
        uploadNowBtn.textContent = 'Upload Now';
      }
    };
  }
  if (refreshSeoBtn) {
    const canRefreshSeo = !job.youtubeVideoId && job.status !== 'error';
    refreshSeoBtn.classList.toggle('hidden', !canRefreshSeo);
    refreshSeoBtn.disabled = false;
    refreshSeoBtn.textContent = 'Refresh SEO & Tags';
    refreshSeoBtn.onclick = async () => {
      refreshSeoBtn.disabled = true;
      refreshSeoBtn.textContent = 'Searching…';
      try {
        const res = await apiFetch(`/api/clips/${encodeURIComponent(job.jobId)}/refresh-seo`, { method: 'POST', body: '{}' });
        await loadYtAutoJobs();
        await loadStudioOverview();
        if (res?.job) renderYtAutoDetail(res.job);
      } catch (err) {
        alert('SEO refresh failed: ' + err.message);
        refreshSeoBtn.disabled = false;
        refreshSeoBtn.textContent = 'Refresh SEO & Tags';
      }
    };
  }
  if (retryBtn) {
    const ageMs = job.startedAt ? Date.now() - new Date(job.startedAt).getTime() : Infinity;
    const canRetry = job.status === 'error' || (['queued', 'running', 'rendering'].includes(job.status) && ageMs > 45 * 60 * 1000);
    retryBtn.classList.toggle('hidden', !canRetry);
    retryBtn.disabled = false;
    retryBtn.onclick = async () => {
      retryBtn.disabled = true;
      try {
        await apiFetch(`/api/clips/${encodeURIComponent(job.jobId)}/retry`, { method: 'POST', body: '{}' });
        await loadYtAutoJobs();
        await loadStudioOverview();
      } catch (err) {
        alert('Retry failed: ' + err.message);
        retryBtn.disabled = false;
      }
    };
  }
  if (deleteBtn) {
    deleteBtn.classList.remove('hidden');
    deleteBtn.disabled = false;
    deleteBtn.onclick = async () => {
      deleteBtn.disabled = true;
      try {
        await apiFetch(`/api/clips/${encodeURIComponent(job.jobId)}`, { method: 'DELETE' });
        if (ytAutoCurrentJobId === job.jobId) ytAutoCurrentJobId = null;
        document.getElementById('yt-auto-detail-content')?.classList.add('hidden');
        document.getElementById('yt-auto-detail-empty')?.classList.remove('hidden');
        await loadYtAutoJobs();
        await loadStudioOverview();
      } catch (err) {
        alert('Delete failed: ' + err.message);
        deleteBtn.disabled = false;
      }
    };
  }
  if (ytLink) {
    const safeYtUrl = sanitizeHref(job.youtubeUrl);
    if (job.youtubeUrl && safeYtUrl !== '#') {
      ytLink.href = safeYtUrl;
      ytLink.classList.remove('hidden');
    } else ytLink.classList.add('hidden');
  }
  if (dlLink) {
    const safeClipUrl = sanitizeHref(job.clipVideoUrl);
    if (job.clipVideoUrl && safeClipUrl !== '#') {
      dlLink.href = safeClipUrl;
      dlLink.classList.remove('hidden');
    } else dlLink.classList.add('hidden');
  }
  if (player) {
    if (job.clipVideoUrl && sanitizeHref(job.clipVideoUrl) !== '#') {
      player.src = sanitizeHref(job.clipVideoUrl);
      if (job.posterUrl) player.poster = job.posterUrl;
      player.classList.remove('hidden');
    } else {
      player.pause();
      player.removeAttribute('src');
      player.load();
      player.classList.add('hidden');
    }
  }
  if (capPre) {
    const tags = Array.isArray(job.hashtags) ? job.hashtags.join(' ') : '';
    const sourcesStr = Array.isArray(job.seoSources) && job.seoSources.length > 0 ? `\n\nSEO Sources: ${job.seoSources.join(', ')}` : '';
    capPre.textContent = `Title: ${job.clipTitle || '(pending)'}\n\nCaption:\n${job.caption || '(pending)'}\n\nHashtags:\n${tags || '(pending)'}\n\nSource: ${job.sourceUrl || ''}${sourcesStr}`;
  }
  const seoQueriesEl = document.getElementById('yt-auto-seo-queries');
  if (seoQueriesEl) {
    const queries = Array.isArray(job.searchQueries) ? job.searchQueries : [];
    seoQueriesEl.innerHTML = queries.length > 0
      ? queries.slice(0, 6).map((q) => `<span class="yt-audit-chip">Search: <strong>${escHtml(q)}</strong></span>`).join('')
      : '';
  }
  if (audMetrics) {
    if (job.audit) {
      audMetrics.innerHTML = [
        `<span class="yt-audit-chip">Views: <strong>${formatCompactCount(job.audit.views)}</strong></span>`,
        `<span class="yt-audit-chip">Likes: <strong>${formatCompactCount(job.audit.likes)}</strong></span>`,
        `<span class="yt-audit-chip">Comments: <strong>${formatCompactCount(job.audit.comments)}</strong></span>`,
        `<span class="yt-audit-chip">Score: <strong>${job.audit.score ?? '—'}</strong></span>`,
      ].join('');
    } else {
      audMetrics.innerHTML = '';
    }
  }
  if (audPre) {
    if (job.audit) {
      const commentsTxt = (job.audit.topComments || []).map((c) => `- ${c}`).join('\n') || '(no comments yet)';
      audPre.textContent = `Audited: ${job.audit.auditedAt}\n\nTop Audience Comments:\n${commentsTxt}`;
    } else {
      audPre.textContent = job.scheduledPublishAt
        ? `Scheduled to publish on YouTube at ${job.scheduleSlotLabel || job.scheduledPublishAt}. Run "Audit Response" after it goes live.`
        : 'Not audited yet. Run "Audit Response" after YouTube collects views.';
    }
  }
}

// ═══════════════════════════════════════════════════════
// YT COOKIES -> BASE64 CONVERTER (BOB HQ & AUTOMATE HQ)
// ═══════════════════════════════════════════════════════

let cookiesB64Initialized = false;

function encodeUtf8ToBase64(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function parseNetscapeCookiesInfo(text) {
  const lines = String(text || '').split(/\r?\n/);
  let cookieCount = 0;
  let ytCount = 0;
  let hasAuthCookie = false;
  let maxExpiry = 0;
  const authNames = new Set(['SID', 'HSID', 'SSID', 'APISID', 'SAPISID', '__Secure-1PSID', '__Secure-3PSID', 'LOGIN_INFO']);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = rawLine.split('\t');
    if (parts.length < 7) continue;
    cookieCount += 1;
    const domain = (parts[0] || '').toLowerCase();
    const expiry = Number(parts[4] || 0);
    const name = (parts[5] || '').trim();
    if (domain.includes('youtube.com') || domain.includes('google.com')) {
      ytCount += 1;
      if (authNames.has(name)) hasAuthCookie = true;
      if (Number.isFinite(expiry) && expiry > maxExpiry) maxExpiry = expiry;
    }
  }

  return {
    totalLines: lines.length,
    cookieCount,
    ytCount,
    hasAuthCookie,
    maxExpiryMs: maxExpiry > 0 ? maxExpiry * 1000 : 0,
  };
}

function showCookiesB64Toast(msg) {
  const toast = document.getElementById('cookies-b64-toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => toast.classList.add('hidden'), 3500);
}

function updateCookiesB64Conversion(rawText, fileName = '') {
  const rawEl = document.getElementById('cookies-b64-raw');
  const outEl = document.getElementById('cookies-b64-output');
  const lenEl = document.getElementById('cookies-b64-len');
  const copyBtn = document.getElementById('cookies-b64-copy-btn');
  const panelCopyBtn = document.getElementById('cookies-b64-panel-copy-btn');
  const statsEl = document.getElementById('cookies-b64-stats');

  if (rawEl && rawEl.value !== rawText) rawEl.value = rawText;

  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    if (outEl) outEl.value = '';
    if (lenEl) lenEl.textContent = '0 chars';
    if (copyBtn) copyBtn.disabled = true;
    if (panelCopyBtn) panelCopyBtn.disabled = true;
    if (statsEl) {
      statsEl.innerHTML = '';
      statsEl.classList.add('hidden');
    }
    return;
  }

  const b64 = encodeUtf8ToBase64(rawText);
  if (outEl) outEl.value = b64;
  if (lenEl) lenEl.textContent = `${b64.length.toLocaleString()} chars`;
  if (copyBtn) copyBtn.disabled = false;
  if (panelCopyBtn) panelCopyBtn.disabled = false;

  if (statsEl) {
    const info = parseNetscapeCookiesInfo(rawText);
    const expiryText = info.maxExpiryMs
      ? new Date(info.maxExpiryMs).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      : 'Session / unknown';
    const items = [];
    if (fileName) items.push(`<span>File: <strong>${escHtml(fileName)}</strong></span>`);
    items.push(`<span>Cookies: <strong>${info.cookieCount}</strong></span>`);
    items.push(`<span>YouTube/Google: <strong>${info.ytCount}</strong></span>`);
    items.push(`<span>Auth tokens: <strong>${info.hasAuthCookie ? 'Found' : 'Not detected'}</strong></span>`);
    items.push(`<span>Max expiry: <strong>${escHtml(expiryText)}</strong></span>`);
    statsEl.innerHTML = items.join('');
    statsEl.classList.remove('hidden');
  }
}

function initCookiesB64Workspace() {
  if (cookiesB64Initialized) return;
  cookiesB64Initialized = true;

  const dropzone = document.getElementById('cookies-b64-dropzone');
  const fileInput = document.getElementById('cookies-b64-file-input');
  const rawEl = document.getElementById('cookies-b64-raw');
  const outEl = document.getElementById('cookies-b64-output');
  const copyBtn = document.getElementById('cookies-b64-copy-btn');
  const panelCopyBtn = document.getElementById('cookies-b64-panel-copy-btn');
  const clearBtn = document.getElementById('cookies-b64-clear-btn');
  const resumeBtn = document.getElementById('cookies-b64-resume-btn');

  const copyCookiesB64ToClipboard = async (btn) => {
    const val = outEl?.value || '';
    if (!val) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(val);
        copied = true;
      }
    } catch (_) {
      copied = false;
    }
    if (!copied && outEl) {
      outEl.focus();
      outEl.select();
      outEl.setSelectionRange(0, val.length);
      try {
        copied = document.execCommand('copy');
      } catch (_) {
        copied = false;
      }
    }
    if (copied && btn) {
      const orig = btn.dataset.origLabel || btn.textContent;
      btn.dataset.origLabel = orig;
      btn.textContent = 'Copied ✓';
      clearTimeout(btn._copyResetTimer);
      btn._copyResetTimer = setTimeout(() => {
        btn.textContent = btn.dataset.origLabel || orig;
      }, 2000);
    }
    showCookiesB64Toast(copied ? 'Copied YT_COOKIES_B64 to clipboard!' : 'Copy failed — select the Base64 box and copy manually');
  };

  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateCookiesB64Conversion(String(reader.result || ''), file.name);
      showCookiesB64Toast('Converted cookies.txt to Base64');
    };
    reader.onerror = () => showCookiesB64Toast('Failed to read file');
    reader.readAsText(file, 'utf-8');
  };

  dropzone?.addEventListener('click', () => fileInput?.click());
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput?.click();
    }
  });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';
  });

  rawEl?.addEventListener('input', () => {
    updateCookiesB64Conversion(rawEl.value, '');
  });

  copyBtn?.addEventListener('click', () => copyCookiesB64ToClipboard(copyBtn));
  panelCopyBtn?.addEventListener('click', () => copyCookiesB64ToClipboard(panelCopyBtn));

  clearBtn?.addEventListener('click', () => {
    updateCookiesB64Conversion('', '');
  });

  resumeBtn?.addEventListener('click', async () => {
    resumeBtn.disabled = true;
    try {
      const res = await apiFetch('/api/studio/cookies-refreshed', { method: 'POST', body: '{}' });
      const retried = Number(res?.retriedClipsCount || 0);
      showCookiesB64Toast(
        retried > 0
          ? `Cookies refreshed — retried ${retried} failed clip${retried === 1 ? '' : 's'} & resumed loop!`
          : 'Cookies marked refreshed — Studio loop resumed!'
      );
    } catch (err) {
      showCookiesB64Toast(`${err.message}`);
    } finally {
      resumeBtn.disabled = false;
    }
  });
}
