import React, { useState } from 'react';
import { X, Lock } from 'lucide-react';
import { setPasswordAndSignInDesktopUser, signInDesktopUser } from '../lib/firebaseClient';

interface AuthModalProps {
  initialEmail?: string;
  onClose: () => void;
  onSuccess: (email: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  initialEmail = '',
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'signin' | 'set-password'>('signin');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user =
        mode === 'signin'
          ? await signInDesktopUser(email, password)
          : await setPasswordAndSignInDesktopUser(email, password);
      onSuccess(user.email || email);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed';
      if (mode === 'signin' && /invalid-credential|wrong-password|user-not-found/i.test(msg)) {
        setError(
          'Invalid email or password. If you normally sign in with Google on Web/Mobile, click "Set / Link Password" below.',
        );
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        className="w-full max-w-sm rounded-lg border p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock size={15} style={{ color: 'var(--accent)' }} />
            <h2 className="text-sm font-semibold">
              {mode === 'signin' ? 'Connect Bob Firebase Account' : 'Set / Link Account Password'}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded" aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nikhil2005114@gmail.com"
              className="w-full px-3 py-1.5 rounded border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              {mode === 'signin' ? 'Password' : 'New Password (min 6 chars)'}
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-1.5 rounded border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {error && (
            <div className="text-xs leading-relaxed" style={{ color: 'var(--status-err)' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 rounded-md text-xs font-medium text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {busy
              ? mode === 'signin'
                ? 'Signing in…'
                : 'Linking password…'
              : mode === 'signin'
                ? 'Sign In'
                : 'Set Password & Connect'}
          </button>
        </form>

        <div className="pt-2 border-t text-center" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setMode((m) => (m === 'signin' ? 'set-password' : 'signin'));
            }}
            className="text-xs underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            {mode === 'signin'
              ? 'Use Google on Web? Set / Link Password for this Email'
              : 'Back to Sign In'}
          </button>
        </div>
      </div>
    </div>
  );
};
