import React, { useEffect, useState } from 'react';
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/60 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'signin' ? 'Connect Bob Firebase Account' : 'Reset Account Password'}
        className="relative z-10 w-full max-w-sm rounded-xl border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
          boxShadow: 'var(--shadow-elevated)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="w-7 h-7 rounded-md border flex items-center justify-center"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent)',
              }}
            >
              <Lock size={14} />
            </div>
            <h2 className="text-sm font-semibold">
              {mode === 'signin' ? 'Connect Bob Firebase Account' : 'Reset / Link Account Password'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md transition-colors duration-150 hover:bg-[var(--bg-elevated)]"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Close authentication modal"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nikhil2005114@gmail.com"
              className="w-full px-3 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {mode === 'signin' && (
            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          )}

          {error && (
            <div
              className="p-2.5 rounded-md border text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--status-err-soft)',
                borderColor: 'var(--status-err)',
                color: 'var(--status-err)',
              }}
            >
              {error}
            </div>
          )}

          {notice && (
            <div
              className="p-2.5 rounded-md border text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--status-ok-soft)',
                borderColor: 'var(--status-ok)',
                color: 'var(--status-ok)',
              }}
            >
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full studio-btn-primary py-2 disabled:opacity-50"
          >
            {busy
              ? mode === 'signin'
                ? 'Signing in...'
                : 'Sending reset link...'
              : mode === 'signin'
                ? 'Sign In'
                : 'Send Password Reset Email'}
          </button>
        </form>

        <div className="pt-2.5 border-t text-center" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setNotice(null);
              setMode((m) => (m === 'signin' ? 'reset-password' : 'signin'));
            }}
            className="text-xs underline transition-colors duration-150 hover:opacity-80"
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
