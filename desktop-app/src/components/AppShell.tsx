import React, { useEffect, useState } from 'react';
import {
  Bot,
  Cpu,
  FolderOpen,
  Hammer,
  Home,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  Moon,
  Youtube,
  PanelLeftClose,
  PanelLeftOpen,
  LogIn,
  LogOut,
  Command,
} from 'lucide-react';
import type { NavTab, ThemeMode } from '../../electron/types';

interface NavItem {
  id: NavTab;
  label: string;
  description: string;
  shortcut: string;
  group: 'Workspace' | 'Studio Labs' | 'System';
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'home',
    label: 'Overview',
    description: 'Studio telemetry, active workspace, and quick launchpad',
    shortcut: '1',
    group: 'Workspace',
    icon: Home,
  },
  {
    id: 'chat',
    label: 'AGY Chat',
    description: 'Direct streaming assistant with local repository context',
    shortcut: '2',
    group: 'Workspace',
    icon: Bot,
  },
  {
    id: 'builder',
    label: 'Frontend Builder',
    description: 'Local Taste & Design Planner, Flow Fixer, and AGY scaffolding',
    shortcut: '3',
    group: 'Workspace',
    icon: Hammer,
  },
  {
    id: 'taste',
    label: 'Website Tester',
    description: 'SAST/AST/DAST security, broken flows, and Playwright QA (local or URL)',
    shortcut: '4',
    group: 'Studio Labs',
    icon: ShieldCheck,
  },
  {
    id: 'seo',
    label: 'SEO Diagnostics',
    description: 'Screaming-Frog-grade crawl diagnostics (live URLs) and AGY fixes',
    shortcut: '5',
    group: 'Studio Labs',
    icon: Search,
  },
  {
    id: 'youtube',
    label: 'YouTube Studio',
    description: '3-step Shorts pipeline, audit metrics, and Brag video studio',
    shortcut: '6',
    group: 'Studio Labs',
    icon: Youtube,
  },
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Offline local LLM coding studio & VS Code bridge (127.0.0.1:11434)',
    shortcut: '7',
    group: 'Studio Labs',
    icon: Cpu,
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'AGY CLI path, Taste-Builder binary, and Firebase backend URL',
    shortcut: '8',
    group: 'System',
    icon: Settings,
  },
];

const NAV_GROUPS: Array<NavItem['group']> = ['Workspace', 'Studio Labs', 'System'];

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
  const activeItem = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const userInitial = userEmail ? userEmail.charAt(0).toUpperCase() : '?';

  return (
    <div
      className="flex h-[100dvh] w-full overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Sidebar Rail */}
      <aside
        className="flex flex-col border-r transition-[width] duration-150 shrink-0"
        style={{
          width: collapsed ? '64px' : '236px',
          backgroundColor: 'var(--bg-rail)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="h-12 flex items-center justify-between px-3 border-b shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="./logo.png"
                alt="Bob Studio"
                className="w-6 h-6 rounded-md border object-cover shrink-0"
                style={{ borderColor: 'var(--border-strong)' }}
              />
              <div className="min-w-0 leading-tight">
                <span className="font-semibold text-[13px] tracking-tight block truncate">
                  Bob Studio
                </span>
                <span className="text-[10px] font-mono block truncate" style={{ color: 'var(--text-muted)' }}>
                  workstation
                </span>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="p-1.5 rounded-md transition-colors duration-150 hover:bg-[var(--bg-elevated)]"
            style={{ color: 'var(--text-secondary)' }}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>

        <nav className="flex-1 p-2 space-y-3 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((item) => item.group === group);
            return (
              <div key={group} className="space-y-0.5">
                {!collapsed && (
                  <div
                    className="px-2.5 pb-1 pt-1 text-[11px] font-semibold tracking-tight"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {group}
                  </div>
                )}
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onTabChange(item.id)}
                      className="relative w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left text-[13px] font-medium transition-colors duration-150 hover:bg-[var(--bg-elevated)]"
                      style={{
                        backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        border: active
                          ? '1px solid var(--border-subtle)'
                          : '1px solid transparent',
                        boxShadow: active ? 'var(--surface-highlight)' : 'none',
                      }}
                      title={`${item.label} (Ctrl+${item.shortcut})`}
                      aria-label={`${item.label} (Ctrl+${item.shortcut})`}
                      aria-current={active ? 'page' : undefined}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full"
                          style={{ backgroundColor: 'var(--accent)' }}
                        />
                      )}
                      <span className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'mx-auto' : ''}`}>
                        <Icon
                          size={15}
                          className="shrink-0"
                        />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </span>
                      {!collapsed && (
                        <span
                          className="text-[10px] font-mono px-1 py-0.5 rounded"
                          style={{
                            color: active ? 'var(--accent-dim)' : 'var(--text-muted)',
                            backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                          }}
                        >
                          ^{item.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Bottom Status Footer */}
        <div
          className="p-2.5 border-t space-y-2 shrink-0"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {!collapsed ? (
            <>
              <div
                className="flex items-center justify-between px-2.5 py-1.5 rounded-md border text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  boxShadow: 'var(--surface-highlight)',
                }}
              >
                <span className="flex items-center gap-2 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: agyStatus.available
                        ? 'var(--status-ok)'
                        : 'var(--status-err)',
                    }}
                  />
                  <span className="truncate font-medium text-[11px]">AGY CLI</span>
                </span>
                <span
                  className="font-mono text-[10px] px-1.5 py-0.5 rounded truncate ml-1 tabular-nums"
                  style={{
                    color: agyStatus.available ? 'var(--status-ok)' : 'var(--status-err)',
                    backgroundColor: agyStatus.available ? 'var(--status-ok-soft)' : 'var(--status-err-soft)',
                  }}
                >
                  {agyStatus.available ? agyStatus.version.split(' ')[0] : 'offline'}
                </span>
              </div>

              {userEmail ? (
                <div
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    boxShadow: 'var(--surface-highlight)',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent-dim)',
                      }}
                    >
                      {userInitial}
                    </span>
                    <span className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {userEmail}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="p-1 rounded transition-colors duration-150 hover:bg-[var(--bg-elevated)] shrink-0"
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
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors duration-150 hover:border-[var(--border-strong)]"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                    boxShadow: 'var(--surface-highlight)',
                  }}
                >
                  <LogIn size={13} style={{ color: 'var(--accent)' }} />
                  <span>Connect Firebase</span>
                </button>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{
                  backgroundColor: agyStatus.available
                    ? 'var(--status-ok)'
                    : 'var(--status-err)',
                }}
                title={agyStatus.available ? `AGY Ready: ${agyStatus.version}` : 'AGY Offline'}
              />
              {userEmail ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="p-1.5 rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                  title={`Signed in as ${userEmail} (click to sign out)`}
                  aria-label="Sign out"
                >
                  <LogOut size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="p-1.5 rounded-md border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--accent)',
                  }}
                  title="Connect Firebase"
                  aria-label="Connect Firebase"
                >
                  <LogIn size={13} />
                </button>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Command Bar */}
        <header
          className="h-12 flex items-center justify-between gap-3 px-4 border-b shrink-0"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-semibold tracking-tight shrink-0">
              {activeItem.label}
            </span>
            <span
              aria-hidden="true"
              className="hidden md:inline-block h-3.5 w-px shrink-0"
              style={{ backgroundColor: 'var(--border-subtle)' }}
            />
            <span
              className="hidden md:inline text-xs truncate"
              style={{ color: 'var(--text-muted)' }}
            >
              {activeItem.description}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onChangeWorkspace}
              className="flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs transition-colors duration-150 hover:border-[var(--border-strong)] max-w-[260px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--surface-highlight)',
              }}
              title={`Workspace: ${workspaceDir}`}
              aria-label={`Change workspace directory (${folderLabel})`}
            >
              <FolderOpen size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span className="font-mono text-[11px] truncate">{folderLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2 px-2.5 py-1 rounded-md border text-xs transition-colors duration-150 hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--surface-highlight)',
              }}
              aria-label="Open command palette (Ctrl+K)"
            >
              <Command size={12} style={{ color: 'var(--text-muted)' }} />
              <span className="hidden sm:inline">Jump</span>
              <kbd
                className="px-1.5 py-0.5 rounded text-[10px] font-mono border"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                }}
              >
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="p-1.5 rounded-md border transition-colors duration-150 hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--surface-highlight)',
              }}
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
              aria-label={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} mode`}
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
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4">
          <button
            type="button"
            aria-label="Close command palette"
            onClick={() => setPaletteOpen(false)}
            className="fixed inset-0 bg-black/55 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Switch Workspace View"
            className="relative z-10 w-full max-w-md rounded-xl border p-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-elevated)',
            }}
          >
            <div
              className="px-3 py-2 text-xs font-semibold tracking-tight border-b mb-1 flex items-center justify-between"
              style={{ color: 'var(--text-muted)', borderColor: 'var(--border-subtle)' }}
            >
              <span>Switch Workspace View</span>
              <span className="font-mono text-[10px]">ESC</span>
            </div>
            <div className="space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isCurrent = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onTabChange(item.id);
                      setPaletteOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs transition-colors duration-150 hover:bg-[var(--bg-elevated)]"
                    style={{
                      backgroundColor: isCurrent ? 'var(--bg-elevated)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon size={15} className="shrink-0" />
                      <span className="font-medium truncate">{item.label}</span>
                    </span>
                    <kbd
                      className="font-mono text-[10px] px-1.5 py-0.5 rounded border shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      Ctrl+{item.shortcut}
                    </kbd>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
