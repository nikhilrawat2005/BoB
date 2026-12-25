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

  const cards: Array<{
    tab: NavTab;
    title: string;
    desc: string;
    icon: React.ComponentType<{ size?: number }>;
    meta: string;
  }> = [
    {
      tab: 'chat',
      title: 'AGY CLI Chatbot',
      desc: 'Stream responses directly from your local agy CLI with repository context and mode controls.',
      icon: Bot,
      meta: agyStatus.available ? 'Ready' : 'Check Settings',
    },
    {
      tab: 'builder',
      title: 'Planner & Builder',
      desc: 'Plan architectures, write pack files locally, and sync saved project specs from Bob Backend.',
      icon: Hammer,
      meta: 'Plan + Build (IG Reels excluded)',
    },
    {
      tab: 'taste',
      title: 'Taste-Builder Lab',
      desc: 'Run SAST/AST/DAST security, UI/UX taste, WebGL & multi-device Playwright audits and fix via AGY.',
      icon: ShieldCheck,
      meta: 'Replaces Website Tester',
    },
    {
      tab: 'seo',
      title: 'SEO Diagnostics',
      desc: 'Audit websites, inspect keyword performance, and turn findings into AGY remediation tasks.',
      icon: Search,
      meta: userEmail ? 'Cloud Synced' : 'Sign in to sync',
    },
    {
      tab: 'youtube',
      title: 'YouTube Automation & Video Studio',
      desc: 'Collect trending links, generate clips, upload Shorts, track view analytics, and render Brag videos.',
      icon: Youtube,
      meta: studio?.loop?.enabled ? 'Loop Running' : '3-Step Studio + Audit',
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src="./logo.png"
              alt="Bob Studio"
              className="w-11 h-11 rounded-xl border object-cover shrink-0"
              style={{ borderColor: 'var(--border-strong)' }}
            />
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Bob Studio</h1>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Local-first workstation connected to AGY CLI, Taste-Builder, Screaming-Frog SEO, and Firebase.
              </p>
            </div>
          </div>
          {!userEmail && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-white transition-colors duration-150"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Connect Firebase Account
            </button>
          )}
        </div>

        {/* Status Summary Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div
            className="p-4 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span>AGY Engine</span>
              <Terminal size={14} />
            </div>
            <div className="mt-2 text-sm font-semibold tabular-nums">
              {agyStatus.available ? `Connected (${agyStatus.version})` : 'Not detected'}
            </div>
          </div>

          <div
            className="p-4 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span>Active Workspace</span>
              <FolderOpen size={14} />
            </div>
            <div className="mt-2 text-xs font-mono truncate" title={workspaceDir}>
              {workspaceDir}
            </div>
          </div>

          <div
            className="p-4 rounded-lg border"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span>YouTube Studio</span>
              <Youtube size={14} />
            </div>
            <div className="mt-2 text-sm font-semibold tabular-nums">
              {studio
                ? `${studio.stats?.clipsReady ?? 0} ready · ${studio.quota?.uploadsToday ?? 0}/${studio.quota?.dailyUploadLimit ?? 6} uploaded`
                : userEmail
                  ? 'Loading…'
                  : 'Connect Firebase to view'}
            </div>
          </div>
        </div>

        {/* Workspace Modules Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.tab}
                type="button"
                onClick={() => onNavigate(card.tab)}
                className="group text-left p-5 rounded-xl border transition-colors duration-150 hover:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-8 h-8 rounded-md flex items-center justify-center border"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--accent)',
                      }}
                    >
                      <Icon size={16} />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold">{card.title}</h2>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {card.meta}
                      </span>
                    </div>
                  </div>
                  <ArrowRight
                    size={15}
                    style={{ color: 'var(--text-muted)' }}
                    className="shrink-0 mt-1"
                  />
                </div>
                <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {card.desc}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
