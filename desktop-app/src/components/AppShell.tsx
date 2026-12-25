import React, { useEffect, useState } from 'react';
import {
  Bot,
  FolderOpen,
  Hammer,
  Home,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Moon,
  Youtube,
  Command,
  PanelLeftClose,
  PanelLeftOpen,
  LogIn,
  LogOut,
} from 'lucide-react';
import type { NavTab, ThemeMode } from '../../electron/types';

interface NavItem {
  id: NavTab;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Overview', shortcut: '1', icon: Home },
  { id: 'chat', label: 'AGY Chat', shortcut: '2', icon: Bot },
  { id: 'builder', label: 'Builder & Plan', shortcut: '3', icon: Hammer },
  { id: 'taste', label: 'Taste-Builder', shortcut: '4', icon: ShieldCheck },
  { id: 'seo', label: 'SEO Diagnostics', shortcut: '5', icon: Search },
  { id: 'youtube', label: 'YouTube Studio', shortcut: '6', icon: Youtube },
  { id: 'settings', label: 'Settings', shortcut: '7', icon: Settings },
];

interface AppShellProps {
  activeTab: NavTab;
  onTabChange: (tab: NavTab) => void;
  workspaceDir: string;
  onChangeWorkspace: () => void;
  agyStatus: { available: boolean; version: string };
  userEmail: string | null;
  onOpenAuthModal: () => void;
  onSignOut: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeTab,
  onTabChange,
  workspaceDir,
  onChangeWorkspace,
  agyStatus,
  userEmail,
  onOpenAuthModal,
  onSignOut,
  theme,
  onToggleTheme,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && /^[1-7]$/.test(e.key)) {
        e.preventDefault();
        const item = NAV_ITEMS[Number(e.key) - 1];
        if (item) onTabChange(item.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onTabChange]);

  const folderLabel = workspaceDir.split(/[\\/]/).filter(Boolean).pop() || workspaceDir;

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Sidebar Rail */}
      <aside
        className="flex flex-col border-r transition-all duration-150 shrink-0"
        style={{
          width: collapsed ? '64px' : '228px',
          backgroundColor: 'var(--bg-rail)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="h-12 flex items-center justify-between px-3 border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {!collapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
              >
                <Command size={14} />
              </div>
              <span className="font-semibold text-sm tracking-tight truncate">
                Bob Studio
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="p-1.5 rounded-md transition-colors duration-150"
            style={{ color: 'var(--text-secondary)' }}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className="w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left text-[13px] font-medium transition-colors duration-150"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  border: active
                    ? '1px solid var(--border-subtle)'
                    : '1px solid transparent',
                }}
                title={`${item.label} (Ctrl+${item.shortcut})`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    size={16}
                    className="shrink-0"
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && (
                  <span
                    className="text-[11px] font-mono"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    ^{item.shortcut}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Status Block */}
        <div
          className="p-2.5 border-t space-y-2"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {!collapsed ? (
            <>
              <div
                className="flex items-center justify-between px-2 py-1.5 rounded-md border text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: agyStatus.available
                        ? 'var(--status-ok)'
                        : 'var(--status-err)',
                    }}
                  />
                  <span className="truncate font-medium">AGY CLI</span>
                </span>
                <span
                  className="font-mono text-[11px] truncate ml-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {agyStatus.available ? agyStatus.version.split(' ')[0] : 'offline'}
                </span>
              </div>

              {userEmail ? (
                <div
                  className="flex items-center justify-between px-2 py-1.5 rounded-md border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                    {userEmail}
                  </span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="p-1 rounded hover:opacity-80"
                    style={{ color: 'var(--text-muted)' }}
                    title="Sign out"
                    aria-label="Sign out"
                  >
                    <LogOut size={13} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors duration-150"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <LogIn size={13} />
                  <span>Connect Firebase</span>
                </button>
              )}
            </>
          ) : (
            <div className="flex justify-center">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{
                  backgroundColor: agyStatus.available
                    ? 'var(--status-ok)'
                    : 'var(--status-err)',
                }}
                title={agyStatus.available ? `AGY Ready: ${agyStatus.version}` : 'AGY Offline'}
              />
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Command Bar */}
        <header
          className="h-12 flex items-center justify-between px-4 border-b shrink-0"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onChangeWorkspace}
              className="flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs transition-colors duration-150 max-w-[320px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title={workspaceDir}
            >
              <FolderOpen size={14} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span className="font-mono truncate">{folderLabel}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs transition-colors duration-150"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span>Quick Jump</span>
              <kbd
                className="px-1.5 py-0.5 rounded text-[10px] font-mono border"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-1.5 rounded-md border transition-colors duration-150"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </header>

        {/* Active View Content */}
        <main className="flex-1 overflow-hidden">{children}</main>
      </div>

      {/* Command Palette Modal */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-24 bg-black/50"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-lg border p-2 shadow-xl"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="px-3 py-2 text-xs font-medium border-b mb-1"
              style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
            >
              Switch Workspace View
            </div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onTabChange(item.id);
                    setPaletteOpen(false);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm transition-colors duration-150"
                  style={{
                    backgroundColor:
                      activeTab === item.id ? 'var(--bg-elevated)' : 'transparent',
                    color: 'var(--text-primary)',
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={15} />
                    <span>{item.label}</span>
                  </span>
                  <span className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
                    Ctrl+{item.shortcut}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
