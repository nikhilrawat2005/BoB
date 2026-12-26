import React, { useState } from 'react';
import { X, Lock } from 'lucide-react';
import { sendPasswordResetDesktopUser, signInDesktopUser } from '../lib/firebaseClient';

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
  const [mode, setMode] = useState<'signin' | 'reset-password'>('signin');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === 'signin') {
        const user = await signInDesktopUser(email, password);
        onSuccess(user.email || email);
        onClose();
      } else {
        await sendPasswordResetDesktopUser(email);
        setNotice(`Password reset email sent to ${email.trim()}. Set your password via the link and sign in.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed';
      if (mode === 'signin' && /invalid-credential|wrong-password|user-not-found/i.test(msg)) {
        setError(
          'Invalid email or password. If you normally sign in with Google on Web/Mobile, use "Send Password Reset Email" below.',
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
              {mode === 'signin' ? 'Connect Bob Firebase Account' : 'Reset / Link Account Password'}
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

          {mode === 'signin' && (
            <div>
              <label className="block text-xs font-medium mb-1">Password</label>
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
          )}

          {error && (
            <div className="text-xs leading-relaxed" style={{ color: 'var(--status-err)' }}>
              {error}
            </div>
          )}

          {notice && (
            <div className="text-xs leading-relaxed" style={{ color: 'var(--status-ok)' }}>
              {notice}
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
                : 'Sending reset link…'
              : mode === 'signin'
                ? 'Sign In'
                : 'Send Password Reset Email'}
          </button>
        </form>

        <div className="pt-2 border-t text-center" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setNotice(null);
              setMode((m) => (m === 'signin' ? 'reset-password' : 'signin'));
            }}
            className="text-xs underline"
            style={{ color: 'var(--text-secondary)' }}
          >
            {mode === 'signin'
              ? 'Use Google on Web? Send Password Reset Email'
              : 'Back to Sign In'}
          </button>
        </div>
      </div>
    </div>
  );
};
