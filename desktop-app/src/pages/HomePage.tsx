import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Hammer,
  Search,
  ShieldCheck,
  Terminal,
  Youtube,
  FolderOpen,
  Cloud,
} from 'lucide-react';
import { apiCall } from '../lib/api';
import type { NavTab } from '../../electron/types';

interface HomePageProps {
  workspaceDir: string;
  agyStatus: { available: boolean; version: string };
  userEmail: string | null;
  onNavigate: (tab: NavTab) => void;
  onOpenAuth: () => void;
}

interface StudioSnapshot {
  loop?: { enabled?: boolean };
  stats?: { clipsReady?: number; views?: number; videosCollected?: number };
  quota?: { uploadsToday?: number; dailyUploadLimit?: number };
}

interface BentoCard {
  tab: NavTab;
  category: string;
  title: string;
  desc: string;
  icon: React.ComponentType<{ size?: number }>;
  meta: string;
  shortcut: string;
  colSpan: string;
  boxClass: string;
  isWhite?: boolean;
  accentColor: string;
}

export const HomePage: React.FC<HomePageProps> = ({
  workspaceDir,
  agyStatus,
  userEmail,
  onNavigate,
  onOpenAuth,
}) => {
  const [studio, setStudio] = useState<StudioSnapshot | null>(null);

  useEffect(() => {
    if (!userEmail) return;
    void apiCall<StudioSnapshot>('/api/studio/overview').then((res) => {
      if (res.ok && res.data) setStudio(res.data);
    });
  }, [userEmail]);

  const folderName = workspaceDir.split(/[\\/]/).filter(Boolean).pop() || workspaceDir;
  const uploadsToday = studio?.quota?.uploadsToday ?? 0;
  const dailyUploadLimit = studio?.quota?.dailyUploadLimit ?? 6;
  const quotaPct = Math.min(100, Math.round((uploadsToday / Math.max(1, dailyUploadLimit)) * 100));

  const cards: BentoCard[] = [
    {
      tab: 'chat',
      category: 'WORKSPACE',
      title: 'AGY CLI Chatbot',
      desc: 'Stream responses directly from your local agy CLI with repository context, tool execution, and reasoning mode controls.',
      icon: Bot,
      meta: agyStatus.available ? 'Engine Ready' : 'Check Settings',
      shortcut: 'Ctrl+2',
      colSpan: 'md:col-span-3',
      boxClass: 'box-white',
      accentColor: '#60a5fa',
    },
    {
      tab: 'builder',
      category: 'ARCHITECTURE',
      title: 'Planner & Builder',
      desc: 'Draft system architectures, scaffold local pack files, and inspect saved project specs synced from Bob Backend.',
      icon: Hammer,
      meta: 'Plan + Build (IG Reels excluded)',
      shortcut: 'Ctrl+3',
      colSpan: 'md:col-span-3',
      boxClass: 'box-cobalt',
      accentColor: '#5b8cff',
    },
    {
      tab: 'taste',
      category: 'SECURITY & QA',
      title: 'Taste-Builder Lab',
      desc: 'Run SAST/AST/DAST security, UI/UX taste, WebGL & multi-device Playwright audits and ship fixes directly via AGY.',
      icon: ShieldCheck,
      meta: 'Multi-Engine Audit',
      shortcut: 'Ctrl+4',
      colSpan: 'md:col-span-2',
      boxClass: 'box-violet',
      accentColor: '#a78bfa',
    },
    {
      tab: 'seo',
      category: 'SEARCH',
      title: 'SEO Diagnostics',
      desc: 'Crawl websites, inspect Screaming-Frog-grade checks, export CSV reports, and turn findings into AGY tasks.',
      icon: Search,
      meta: userEmail ? 'Cloud Synced' : 'Sign in to sync',
      shortcut: 'Ctrl+5',
      colSpan: 'md:col-span-2',
      boxClass: 'box-amber',
      accentColor: '#f59e0b',
    },
    {
      tab: 'youtube',
      category: 'PIPELINE',
      title: 'YouTube & Video Studio',
      desc: 'Collect trending links, generate clips, upload Shorts, track view analytics, and render Brag launch videos.',
      icon: Youtube,
      meta: studio?.loop?.enabled ? 'Loop Running' : '3-Step Studio + Audit',
      shortcut: 'Ctrl+6',
      colSpan: 'md:col-span-2',
      boxClass: 'box-emerald',
      accentColor: '#10b981',
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-6 starfield-canvas">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Executive Header */}
        <section
          className="surface-card rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="space-y-2.5 min-w-0">
            <div className="flex items-center gap-3.5">
              <img
                src="./logo.png"
                alt="Bob Studio"
                className="w-11 h-11 rounded-xl border object-cover shrink-0"
                style={{ borderColor: 'var(--border-strong)' }}
              />
              <div className="min-w-0">
                <h1 className="text-xl font-semibold tracking-tight">Bob Studio</h1>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Local-first workstation unified with AGY CLI, Taste-Builder, Screaming-Frog SEO, and Firebase.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <span className="studio-badge">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: agyStatus.available ? 'var(--status-ok)' : 'var(--status-err)',
                  }}
                />
                <span>AGY CLI {agyStatus.available ? 'Online' : 'Offline'}</span>
              </span>

              <span className="studio-badge font-mono">
                <FolderOpen size={11} style={{ color: 'var(--accent)' }} />
                <span>{folderName}</span>
              </span>

              <span className="studio-badge">
                <Cloud size={11} style={{ color: userEmail ? 'var(--status-ok)' : 'var(--text-muted)' }} />
                <span>{userEmail ? 'Cloud Sync Active' : 'Local Only'}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="studio-btn-primary"
            >
              <Bot size={14} />
              <span>Open AGY Chat</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('taste')}
              className="studio-btn-secondary"
            >
              <ShieldCheck size={14} style={{ color: 'var(--accent)' }} />
              <span>Run Taste Audit</span>
            </button>
            {!userEmail && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="studio-btn-secondary"
              >
                <span>Connect Firebase</span>
              </button>
            )}
          </div>
        </section>

        {/* 3-Card Telemetry Strip */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5" aria-label="System Telemetry">
          <div className="surface-card p-4 rounded-xl">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-medium">AGY Engine</span>
              <Terminal size={14} style={{ color: 'var(--accent)' }} />
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="text-sm font-semibold tabular-nums">
                {agyStatus.available ? `Connected (${agyStatus.version})` : 'Not detected'}
              </div>
              <span
                className="text-[11px] font-mono px-1.5 py-0.5 rounded"
                style={{
                  color: agyStatus.available ? 'var(--status-ok)' : 'var(--status-err)',
                  backgroundColor: agyStatus.available ? 'var(--status-ok-soft)' : 'var(--status-err-soft)',
                }}
              >
                {agyStatus.available ? 'READY' : 'OFFLINE'}
              </span>
            </div>
          </div>

          <div className="surface-card p-4 rounded-xl">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-medium">Active Workspace</span>
              <FolderOpen size={14} style={{ color: 'var(--accent)' }} />
            </div>
            <div className="mt-2.5 text-sm font-semibold truncate">{folderName}</div>
            <div className="mt-0.5 text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }} title={workspaceDir}>
              {workspaceDir}
            </div>
          </div>

          <div className="surface-card p-4 rounded-xl">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-medium">YouTube Studio Quota</span>
              <Youtube size={14} style={{ color: 'var(--accent)' }} />
            </div>
            <div className="mt-2.5 flex items-baseline justify-between gap-2">
              <div className="text-sm font-semibold tabular-nums">
                {studio
                  ? `${studio.stats?.clipsReady ?? 0} ready · ${uploadsToday}/${dailyUploadLimit} uploaded`
                  : userEmail
                    ? 'Loading...'
                    : 'Connect Firebase to view'}
              </div>
              {studio && (
                <span className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {quotaPct}%
                </span>
              )}
            </div>
            <div
              className="mt-2 h-1.5 w-full rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${studio ? quotaPct : 0}%`,
                  backgroundColor: quotaPct >= 90 ? 'var(--status-warn)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        </section>

        {/* Asymmetric Bento Module Grid */}
        <section aria-label="Studio Modules" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-tight" style={{ color: 'var(--text-secondary)' }}>
              Workstation Modules
            </h2>
            <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
              Ctrl+K to jump
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-6 gap-3.5">
            {cards.map((card) => {
              const Icon = card.icon;
              const isWhite = Boolean(card.isWhite);
              return (
                <button
                  key={card.tab}
                  type="button"
                  onClick={() => onNavigate(card.tab)}
                  aria-label={`Open ${card.title} (${card.shortcut})`}
                  className={`group text-left p-5 rounded-xl surface-card-interactive ${card.boxClass} flex flex-col justify-between ${card.colSpan}`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span
                        className="text-[10.5px] font-mono font-bold tracking-wider px-2.5 py-0.5 rounded-full"
                        style={{
                          backgroundColor: isWhite ? '#000000' : 'rgba(255, 255, 255, 0.08)',
                          color: isWhite ? '#ffffff' : card.accentColor,
                        }}
                      >
                        {card.category}
                      </span>
                      <kbd
                        className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                        style={{
                          backgroundColor: isWhite ? '#f1f5f9' : 'rgba(0, 0, 0, 0.45)',
                          borderColor: isWhite ? '#cbd5e1' : 'var(--border-subtle)',
                          color: isWhite ? '#334155' : 'var(--text-muted)',
                        }}
                      >
                        {card.shortcut}
                      </kbd>
                    </div>

                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center border shrink-0"
                          style={{
                            backgroundColor: isWhite ? '#000000' : 'rgba(255, 255, 255, 0.06)',
                            borderColor: isWhite ? '#000000' : card.accentColor,
                            color: isWhite ? '#ffffff' : card.accentColor,
                          }}
                        >
                          <Icon size={17} />
                        </div>
                        <div className="min-w-0">
                          <h3
                            className="text-[15px] font-bold truncate font-display"
                            style={{ color: isWhite ? '#000000' : '#f8fafc' }}
                          >
                            {card.title}
                          </h3>
                          <span
                            className="text-[11px] font-mono block truncate"
                            style={{ color: isWhite ? '#475569' : 'var(--text-secondary)' }}
                          >
                            {card.meta}
                          </span>
                        </div>
                      </div>
                      <ArrowRight
                        size={16}
                        style={{ color: isWhite ? '#000000' : card.accentColor }}
                        className="shrink-0 mt-1 transition-transform duration-150 group-hover:translate-x-0.5"
                      />
                    </div>

                    <p
                      className="mt-3 text-xs leading-relaxed"
                      style={{ color: isWhite ? '#334155' : 'var(--text-secondary)' }}
                    >
                      {card.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
