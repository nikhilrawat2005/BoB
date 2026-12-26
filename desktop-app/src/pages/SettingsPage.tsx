import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Save, Check, Settings, Server, Terminal, Sliders } from 'lucide-react';
import type { AgyEffort, AgyExecutionMode, DesktopSettings } from '../../electron/types';

interface SettingsPageProps {
  settings: DesktopSettings;
  onSave: (patch: Partial<DesktopSettings>) => Promise<void>;
  onTestAgy: () => Promise<void>;
  agyStatus: { available: boolean; version: string };
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  onSave,
  onTestAgy,
  agyStatus,
}) => {
  const [form, setForm] = useState<DesktopSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await onSave(form);
    await onTestAgy();
    setSaving(false);
    setSavedToast(true);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => setSavedToast(false), 2000);
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <form onSubmit={handleSave} className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--accent)',
            }}
          >
            <Settings size={17} />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Workstation Settings</h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Configure local AGY CLI, Taste-Builder path, and shared Bob Firebase Backend URL.
            </p>
          </div>
        </div>

        {/* Cloud Backend Section */}
        <section className="surface-card p-5 rounded-xl space-y-3">
          <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2 text-xs font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              <Server size={13} style={{ color: 'var(--accent)' }} />
              <span>Cloud &amp; Backend Connection</span>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setForm({ ...form, backendUrl: 'https://bob-jade-tau.vercel.app' })}
                className="px-2 py-0.5 rounded border text-[11px] transition-colors duration-150 hover:border-[var(--border-strong)]"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                Live Vercel
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, backendUrl: 'http://localhost:3000' })}
                className="px-2 py-0.5 rounded border text-[11px] transition-colors duration-150 hover:border-[var(--border-strong)]"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                Local :3000
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="settings-backend-url" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Shared Web Backend URL (for Firebase Config, YouTube Studio &amp; SEO)
            </label>
            <input
              id="settings-backend-url"
              type="url"
              value={form.backendUrl}
              onChange={(e) => setForm({ ...form, backendUrl: e.target.value })}
              placeholder="https://bob-jade-tau.vercel.app"
              className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </section>

        {/* Local Tooling & Paths */}
        <section className="surface-card p-5 rounded-xl space-y-4">
          <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex items-center gap-2 text-xs font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              <Terminal size={13} style={{ color: 'var(--accent)' }} />
              <span>Local Tooling &amp; Paths</span>
            </div>
            <span
              className="text-[11px] font-mono px-2 py-0.5 rounded"
              style={{
                color: agyStatus.available ? 'var(--status-ok)' : 'var(--status-err)',
                backgroundColor: agyStatus.available ? 'var(--status-ok-soft)' : 'var(--status-err-soft)',
              }}
            >
              {agyStatus.available ? `Ready: ${agyStatus.version}` : 'AGY Not Found'}
            </span>
          </div>

          <div>
            <label htmlFor="settings-agy-exe" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              AGY CLI Executable
            </label>
            <input
              id="settings-agy-exe"
              type="text"
              value={form.agyExecutable}
              onChange={(e) => setForm({ ...form, agyExecutable: e.target.value })}
              className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label htmlFor="settings-taste-path" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Taste-Builder CLI Path
            </label>
            <input
              id="settings-taste-path"
              type="text"
              value={form.tasteBuilderPath}
              onChange={(e) => setForm({ ...form, tasteBuilderPath: e.target.value })}
              className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label htmlFor="settings-workspace" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Default Workspace Directory
            </label>
            <div className="flex gap-2">
              <input
                id="settings-workspace"
                type="text"
                value={form.defaultWorkspace}
                onChange={(e) => setForm({ ...form, defaultWorkspace: e.target.value })}
                className="flex-1 px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={async () => {
                  const picked = await window.bobDesktop.pickFolder(form.defaultWorkspace);
                  if (picked) setForm({ ...form, defaultWorkspace: picked });
                }}
                className="studio-btn-secondary"
              >
                <FolderOpen size={13} />
                <span>Browse</span>
              </button>
            </div>
          </div>
        </section>

        {/* Execution Defaults */}
        <section className="surface-card p-5 rounded-xl space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-tight border-b pb-2.5" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
            <Sliders size={13} style={{ color: 'var(--accent)' }} />
            <span>Default AGY Execution</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="settings-agy-mode" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Default AGY Mode
              </label>
              <select
                id="settings-agy-mode"
                value={form.agyMode}
                onChange={(e) => setForm({ ...form, agyMode: e.target.value as AgyExecutionMode })}
                className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="plan">Plan</option>
                <option value="accept-edits">Accept Edits</option>
                <option value="auto">Auto</option>
              </select>
            </div>

            <div>
              <label htmlFor="settings-agy-effort" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Default AGY Effort
              </label>
              <select
                id="settings-agy-effort"
                value={form.agyEffort}
                onChange={(e) => setForm({ ...form, agyEffort: e.target.value as AgyEffort })}
                className="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="xhigh">XHigh</option>
              </select>
            </div>

            <div>
              <label htmlFor="settings-agy-model" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Default AGY Model (optional)
              </label>
              <input
                id="settings-agy-model"
                type="text"
                value={form.agyModel}
                onChange={(e) => setForm({ ...form, agyModel: e.target.value })}
                placeholder="Default CLI model"
                className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
            {savedToast && (
              <span className="text-xs flex items-center gap-1" style={{ color: 'var(--status-ok)' }}>
                <Check size={13} />
                Saved
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="studio-btn-primary disabled:opacity-50"
            >
              <Save size={13} />
              <span>{saving ? 'Saving...' : 'Save Settings'}</span>
            </button>
          </div>
        </section>
      </form>
    </div>
  );
};
