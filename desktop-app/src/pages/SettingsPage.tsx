import React, { useEffect, useRef, useState } from 'react';
import { FolderOpen, Save, Check } from 'lucide-react';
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
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Workstation Settings</h1>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Configure local AGY CLI, Taste-Builder path, and shared Bob Firebase Backend URL.
          </p>
        </div>

        <div
          className="p-5 rounded-lg border space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium">
                Shared Web Backend URL (for Firebase Config, YouTube Studio &amp; SEO)
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, backendUrl: 'https://bob-jade-tau.vercel.app' })}
                  className="px-2 py-0.5 rounded border text-[11px]"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  Live Vercel
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, backendUrl: 'http://localhost:3000' })}
                  className="px-2 py-0.5 rounded border text-[11px]"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  Local :3000
                </button>
              </div>
            </div>
            <input
              type="url"
              value={form.backendUrl}
              onChange={(e) => setForm({ ...form, backendUrl: e.target.value })}
              placeholder="https://bob-jade-tau.vercel.app"
              className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              AGY CLI Executable ({agyStatus.available ? `Ready: ${agyStatus.version}` : 'Not found'})
            </label>
            <input
              type="text"
              value={form.agyExecutable}
              onChange={(e) => setForm({ ...form, agyExecutable: e.target.value })}
              className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Taste-Builder CLI Path</label>
            <input
              type="text"
              value={form.tasteBuilderPath}
              onChange={(e) => setForm({ ...form, tasteBuilderPath: e.target.value })}
              className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">Default Workspace Directory</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={form.defaultWorkspace}
                onChange={(e) => setForm({ ...form, defaultWorkspace: e.target.value })}
                className="flex-1 px-3 py-1.5 rounded border text-xs font-mono outline-none"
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
                className="px-3 py-1.5 rounded border text-xs flex items-center gap-1"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <FolderOpen size={13} />
                <span>Browse</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Default AGY Mode</label>
              <select
                value={form.agyMode}
                onChange={(e) => setForm({ ...form, agyMode: e.target.value as AgyExecutionMode })}
                className="w-full px-2.5 py-1.5 rounded border text-xs outline-none"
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
              <label className="block text-xs font-medium mb-1">Default AGY Effort</label>
              <select
                value={form.agyEffort}
                onChange={(e) => setForm({ ...form, agyEffort: e.target.value as AgyEffort })}
                className="w-full px-2.5 py-1.5 rounded border text-xs outline-none"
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
              <label className="block text-xs font-medium mb-1">Default AGY Model (optional)</label>
              <input
                type="text"
                value={form.agyModel}
                onChange={(e) => setForm({ ...form, agyModel: e.target.value })}
                placeholder="Default CLI model"
                className="w-full px-3 py-1.5 rounded border text-xs font-mono outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            {savedToast && (
              <span className="text-xs flex items-center gap-1" style={{ color: 'var(--status-ok)' }}>
                <Check size={13} />
                Saved
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-medium text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Save size={13} />
              <span>{saving ? 'Saving…' : 'Save Settings'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
