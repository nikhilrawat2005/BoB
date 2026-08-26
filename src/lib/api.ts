import { getAuth } from 'firebase/auth';
import { BACKEND_URL } from './constants';

// Every call to Bob's backend needs Authorization: Bearer <firebase-id-token>.
// This helper grabs a fresh token (Firebase auto-refreshes it) and attaches it.
async function authedFetch(path: string, options: RequestInit = {}) {
  const auth = getAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Not logged in');

  const token = await user.getIdToken();

  const res = await fetch(`${BACKEND_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

export type Session = {
  id: string;
  title?: string;
  updatedAt?: number;
  createdAt?: number;
};

export type Message = {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: number;
};

// GET /api/sessions
export async function listSessions(): Promise<Session[]> {
  const data = await authedFetch('/api/sessions');
  return data.sessions || [];
}

// POST /api/sessions
export async function createSession(title?: string): Promise<Session> {
  const data = await authedFetch('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return data.session;
}

// GET /api/sessions/:id/messages
export async function getMessages(sessionId: string): Promise<Message[]> {
  const data = await authedFetch(`/api/sessions/${sessionId}/messages`);
  return data.messages || [];
}

// POST /api/chat  { sessionId, message }
export async function sendMessage(
  sessionId: string,
  message: string
): Promise<{ reply: string; model: string }> {
  return authedFetch('/api/chat', {
    method: 'POST',
    body: JSON.stringify({ sessionId, message }),
  });
}
