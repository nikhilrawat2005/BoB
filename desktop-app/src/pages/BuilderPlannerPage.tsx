import React, { useEffect, useState } from 'react';
import {
  Bot,
  Cloud,
  FolderGit2,
  FolderOpen,
  Layers,
  Palette,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { AgyChatPane } from '../components/AgyChatPane';
import { apiCall } from '../lib/api';
import type { FrontendPlanResult, Motion3DTier } from '../../electron/types';

interface BuilderPlannerPageProps {
  defaultWorkspace: string;
  userEmail: string | null;
  onSendToAgy: (prompt: string, workspaceDir: string) => void;
}

interface CloudBuilderSession {
  id: string;
  title: string;
  updatedAt?: string;
}

interface CloudBuilderProject {
  id: string;
  name: string;
  type?: string;
}

type BuilderMode = 'taste-plan' | 'flow-fix' | 'chat';

const MOTION_TIERS: Array<{ id: Motion3DTier; label: string; hint: string }> = [
  { id: 'auto', label: 'Auto (By Niche)', hint: 'Uses frontend-taste-stack niche detection' },
  { id: 'static', label: 'Static / Clean CSS', hint: 'MOTION_INTENSITY 1-3, zero WebGL' },
  { id: 'react-bits', label: 'React Bits + GSAP/Lenis', hint: 'SplitText, SpotlightCard, MagneticButton + synced scroll' },
  { id: 'vanta', label: 'Vanta.js Ambient WebGL', hint: 'three@0.134.2 pinned, never mixed with R3F' },
  { id: 'r3f', label: 'R3F Interactive 3D', hint: 'React Three Fiber + Drei, dpr=[1,1.5], dynamic ssr:false' },
];

const FLOW_PRESETS = [
  {
    id: 'nav-dead-ends',
    label: 'Navigation & Dead Buttons',
    prompt: 'Audit all routes, nav links, buttons, and modals. Fix dead click handlers, 404 routes, and broken back-navigation without changing visual design tokens.',
  },
  {
    id: 'forms-auth',
    label: 'Forms, Validation & Errors',
    prompt: 'Inspect all forms, auth flows, and API mutations. Add early input validation, loading/disabled states, inline error messages, and clean success transitions.',
  },
  {
    id: 'mobile-overflow',
    label: 'Responsive & 100dvh Overflow',
    prompt: 'Check 375px mobile, 768px tablet, and 1280px desktop breakpoints. Fix horizontal overflow, clipped toolbars, overlapping headers, and replace h-screen with min-h-[100dvh].',
  },
  {
    id: 'taste-polish',
    label: 'Anti-Slop Visual Polish',
    prompt: 'Apply frontend-taste-stack rules: remove AI-purple/neon defaults, unify icon family, enforce 1px hairline borders, prefers-reduced-motion, and clean typography hierarchy.',
  },
  {
    id: 'lootdrop-validate',
    label: 'LootDrop Idea Validation',
    prompt: 'Before building this SaaS/product idea, inspect failed competitors and startup autopsies (loot-drop.io patterns: distribution, retention, pricing, competition moat). List top 5 failure risks and how our MVP architecture avoids them.',
  },
  {
    id: 'test-ready-check',
    label: 'Make Project Test-Ready (Full QA)',
    prompt: 'Run typecheck, build, and API/UI smoke checks across the workspace. Fix any failing tests, broken imports, or runtime errors, and report exact verified pass/fail results.',
  },
];

export const BuilderPlannerPage: React.FC<BuilderPlannerPageProps> = ({
  defaultWorkspace,
  userEmail,
  onSendToAgy,
}) => {
  const [mode, setMode] = useState<BuilderMode>('taste-plan');
  const [targetDir, setTargetDir] = useState(defaultWorkspace);
  const [brief, setBrief] = useState('');
  const [motionTier, setMotionTier] = useState<Motion3DTier>('auto');
  const [planLoading, setPlanLoading] = useState(false);
  const [initLoading, setInitLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [initStatus, setInitStatus] = useState<string | null>(null);
  const [planResult, setPlanResult] = useState<FrontendPlanResult | null>(null);

  const [selectedFlowPreset, setSelectedFlowPreset] = useState<string>(FLOW_PRESETS[0].id);
  const [flowNotes, setFlowNotes] = useState('');

  const [cloudSessions, setCloudSessions] = useState<CloudBuilderSession[]>([]);
  const [cloudProjects, setCloudProjects] = useState<CloudBuilderProject[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);

  useEffect(() => {
    setTargetDir(defaultWorkspace);
  }, [defaultWorkspace]);

  const loadCloudData = async () => {
    if (!userEmail) return;
    setLoadingCloud(true);
    try {
      const [sessRes, projRes] = await Promise.all([
        apiCall<{ sessions: CloudBuilderSession[] }>('/api/builder/sessions'),
        apiCall<{ projects: CloudBuilderProject[] }>('/api/builder/projects'),
      ]);
      if (sessRes.ok && Array.isArray(sessRes.data?.sessions)) {
        setCloudSessions(sessRes.data.sessions);
      }
      if (projRes.ok && Array.isArray(projRes.data?.projects)) {
        setCloudProjects(projRes.data.projects);
      }
    } finally {
      setLoadingCloud(false);
    }
  };

  useEffect(() => {
    void loadCloudData();
  }, [userEmail]);

  const handlePickFolder = async () => {
    const picked = await window.bobDesktop.pickFolder(targetDir);
    if (picked) {
      setTargetDir(picked);
      setPlanError(null);
      setInitStatus(null);
    }
  };

  const handleScaffoldRules = async () => {
    setInitLoading(true);
    setPlanError(null);
    setInitStatus(null);
    try {
      const res = await window.bobDesktop.initTasteStack(targetDir);
      setInitStatus(res.output || 'Taste-Builder rules scaffolded in project.');
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Failed to scaffold Taste rules.');
    } finally {
      setInitLoading(false);
    }
  };

  const handleGeneratePlan = async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      const res = await window.bobDesktop.runFrontendPlan({
        targetDir,
        brief: brief.trim() || undefined,
        motionTier,
      });
      setPlanResult(res);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : 'Frontend plan generation failed.');
    } finally {
      setPlanLoading(false);
    }
  };

  const handleBuildWithAgy = () => {
    const tierInfo = MOTION_TIERS.find((t) => t.id === motionTier);
    const lines = [
      `Build / upgrade the frontend of the local project at: ${targetDir}`,
      'Follow frontend-taste-stack rules strictly so the result NEVER looks AI-generated:',
      '- Use locked color tokens, 1px hairline borders, single icon family, prefers-reduced-motion, and min-h-[100dvh].',
      '- Avoid AI-purple/neon slop gradients, em-dashes in UI copy, and unrequested placeholder cards.',
      brief.trim() ? `Project Brief: ${brief.trim()}` : '',
      `Selected Motion/3D Track: ${tierInfo?.label || motionTier} (${tierInfo?.hint || ''})`,
      planResult?.niche ? `Detected Niche: ${planResult.niche}` : '',
      planResult?.dials ? `Dials: ${JSON.stringify(planResult.dials)}` : '',
      planResult?.designMdPreset ? `Recommended DESIGN.md Preset: ${planResult.designMdPreset}` : '',
      planResult?.tier3d ? `3D/Motion Guidance: ${planResult.tier3d}` : '',
      planResult?.storyboard?.length
        ? `3-Beat Storyboard:\n${planResult.storyboard.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`
        : '',
      planResult?.avoid ? `Avoid Traps: ${planResult.avoid}` : '',
      'Inspect package.json and existing files first, then implement cleanly in modular components and verify with typecheck/build.',
    ].filter(Boolean);
    onSendToAgy(lines.join('\n'), targetDir);
  };

  const handleFixFlowWithAgy = () => {
    const preset = FLOW_PRESETS.find((p) => p.id === selectedFlowPreset);
    const lines = [
      `Run a focused Flow & UX Repair pass on the local project at: ${targetDir}`,
      preset ? `Primary Focus (${preset.label}): ${preset.prompt}` : '',
      flowNotes.trim() ? `Specific Flow / Bug Notes: ${flowNotes.trim()}` : '',
      'Requirements:',
      '- Inspect actual routes, forms, handlers, and CSS layouts before editing.',
      '- Fix broken user journeys, dead buttons, state bugs, and responsive overlaps cleanly.',
      '- Preserve the existing visual design system and run typecheck/build after edits.',
    ].filter(Boolean);
    onSendToAgy(lines.join('\n'), targetDir);
  };

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        {/* Top Local-First Header + Mode Switch */}
        <div
          className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <h1 className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Frontend Builder (Local Laptop Studio)
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Non-AI-slop visual system planning &amp; flow repair powered by frontend-taste-stack + AGY CLI.
            </p>
          </div>

          <div
            className="inline-flex p-0.5 rounded-lg border"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {(
              [
                { id: 'taste-plan', label: 'Taste & Design Plan', icon: Palette },
                { id: 'flow-fix', label: 'Flow & Polish Fixer', icon: Wrench },
                { id: 'chat', label: 'Architecture Chat', icon: Bot },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id)}
                  className="px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent-dim)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon size={13} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {mode === 'chat' ? (
          <div className="flex-1 min-h-0">
            <AgyChatPane
              kind="builder"
              title="Architecture & Codebase Chat"
              subtitle="Direct local repository engineering & scaffolding via AGY CLI."
              defaultWorkspace={targetDir}
              initialMode="plan"
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Local Target Folder + Scaffold Bar */}
            <div
              className="p-4 rounded-xl border space-y-3"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Local Project Folder
                  </div>
                  <div className="text-[11px] font-mono mt-0.5 break-all" style={{ color: 'var(--text-muted)' }}>
                    {targetDir}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handlePickFolder()}
                    className="px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors hover:border-[var(--border-strong)]"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <FolderOpen size={13} />
                    <span>Choose Folder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleScaffoldRules()}
                    disabled={initLoading}
                    className="px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors hover:border-[var(--border-strong)] disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--accent-dim)',
                    }}
                  >
                    <Sparkles size={13} />
                    <span>{initLoading ? 'Scaffolding...' : 'Scaffold Taste Rules'}</span>
                  </button>
                </div>
              </div>

              {initStatus && (
                <div
                  className="p-2.5 rounded-lg border text-xs font-mono"
                  style={{
                    backgroundColor: 'rgba(34, 197, 94, 0.08)',
                    borderColor: 'rgba(34, 197, 94, 0.3)',
                    color: '#86efac',
                  }}
                >
                  {initStatus}
                </div>
              )}

              {planError && (
                <div
                  className="p-2.5 rounded-lg border text-xs flex items-center gap-2"
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.08)',
                    borderColor: 'rgba(239, 68, 68, 0.3)',
                    color: '#fca5a5',
                  }}
                >
                  <ShieldAlert size={14} />
                  <span>{planError}</span>
                </div>
              )}
            </div>

            {mode === 'taste-plan' ? (
              <div className="space-y-4">
                <div
                  className="p-4 rounded-xl border space-y-3"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                      View / Design Brief (What are we building or redesigning?)
                    </label>
                    <textarea
                      rows={3}
                      value={brief}
                      onChange={(e) => setBrief(e.target.value)}
                      placeholder="e.g. Dark editorial 3D developer portfolio with React Bits SplitText hero, SpotlightCard projects, and clean case-study pages..."
                      className="w-full rounded-lg border px-3 py-2 text-xs focus:outline-none focus-visible:ring-2"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                      Motion &amp; 3D Stack Track
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {MOTION_TIERS.map((tier) => {
                        const active = motionTier === tier.id;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            onClick={() => setMotionTier(tier.id)}
                            className="text-left p-2.5 rounded-lg border cursor-pointer transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                              borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                            }}
                          >
                            <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                              {tier.label}
                            </div>
                            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {tier.hint}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleGeneratePlan()}
                      disabled={planLoading}
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--accent)',
                        color: '#ffffff',
                      }}
                    >
                      {planLoading ? 'Analyzing Local Stack...' : 'Generate Taste Plan'}
                    </button>
                    <button
                      type="button"
                      onClick={handleBuildWithAgy}
                      className="px-3.5 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <Bot size={13} />
                      <span>Build with AGY</span>
                    </button>
                  </div>
                </div>

                {planResult && (
                  <div
                    className="p-4 rounded-xl border space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Taste Plan Output
                      </span>
                      {planResult.niche && (
                        <span
                          className="text-[11px] font-mono px-2 py-0.5 rounded-full border"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent)',
                            color: 'var(--accent-dim)',
                          }}
                        >
                          {planResult.niche}
                        </span>
                      )}
                    </div>

                    {planResult.dials && (
                      <div className="grid grid-cols-3 gap-2">
                        {Object.entries(planResult.dials).map(([k, v]) => (
                          <div
                            key={k}
                            className="p-2.5 rounded-lg border"
                            style={{
                              backgroundColor: 'var(--bg-canvas)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                              {k}
                            </div>
                            <div className="text-base font-mono font-semibold mt-0.5" style={{ color: 'var(--text-primary)' }}>
                              {v}/10
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {planResult.designMdPreset && (
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>DESIGN.md Preset:</strong> {planResult.designMdPreset}
                      </div>
                    )}
                    {planResult.tier3d && (
                      <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        <strong style={{ color: 'var(--text-primary)' }}>3D / Motion Tier:</strong> {planResult.tier3d}
                      </div>
                    )}
                    {planResult.storyboard && planResult.storyboard.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                          3-Beat Scroll Storyboard
                        </div>
                        {planResult.storyboard.map((beat, idx) => (
                          <div key={idx} className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {idx + 1}. {beat}
                          </div>
                        ))}
                      </div>
                    )}
                    {planResult.avoid && (
                      <div
                        className="p-2.5 rounded-lg border text-xs"
                        style={{
                          backgroundColor: 'rgba(245, 158, 11, 0.08)',
                          borderColor: 'rgba(245, 158, 11, 0.3)',
                          color: '#fcd34d',
                        }}
                      >
                        <strong>Avoid:</strong> {planResult.avoid}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div
                className="p-4 rounded-xl border space-y-3"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div>
                  <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                    Select Flow / Polish Focus
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {FLOW_PRESETS.map((preset) => {
                      const active = selectedFlowPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setSelectedFlowPreset(preset.id)}
                          className="text-left p-2.5 rounded-lg border cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-canvas)',
                            borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                          }}
                        >
                          <div className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {preset.label}
                          </div>
                          <div className="text-[11px] mt-0.5 line-clamp-2" style={{ color: 'var(--text-muted)' }}>
                            {preset.prompt}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--text-primary)' }}>
                    Specific Flow Issues / User Journey Notes (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={flowNotes}
                    onChange={(e) => setFlowNotes(e.target.value)}
                    placeholder="e.g. Checkout button doesn't show loading state, mobile navbar overlaps hero CTA..."
                    className="w-full rounded-lg border px-3 py-2 text-xs focus:outline-none focus-visible:ring-2"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleFixFlowWithAgy}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: '#ffffff',
                  }}
                >
                  <Wrench size={13} />
                  <span>Fix Flow with AGY</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right Synced Cloud Builder Drawer */}
      <aside
        className="w-72 border-l flex-col shrink-0 hidden lg:flex"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div
          className="p-3 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5">
            <Cloud size={13} style={{ color: 'var(--accent)' }} />
            <span className="text-xs font-semibold tracking-tight" style={{ color: 'var(--text-secondary)' }}>
              Synced Web Projects
            </span>
          </div>
          <button
            type="button"
            onClick={loadCloudData}
            className="p-1 rounded-md border transition-colors duration-150 hover:border-[var(--border-strong)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
            title="Refresh synced projects"
            aria-label="Refresh synced projects"
          >
            <RefreshCw size={12} className={loadingCloud ? 'animate-spin' : ''} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          {!userEmail ? (
            <div
              className="p-3.5 rounded-lg border text-xs leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              Connect Firebase to view saved Builder projects &amp; sessions from the Web App.
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between text-[11px] font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
                  <span className="flex items-center gap-1.5">
                    <FolderGit2 size={12} style={{ color: 'var(--accent)' }} />
                    <span>Saved Builds</span>
                  </span>
                  <span className="font-mono tabular-nums text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {cloudProjects.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {cloudProjects.slice(0, 8).map((p) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-lg border text-xs transition-colors duration-150 hover:border-[var(--border-strong)]"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        boxShadow: 'var(--surface-highlight)',
                      }}
                    >
                      <div className="font-medium truncate">{p.name}</div>
                      {p.type && (
                        <div className="text-[10px] font-mono mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {p.type}
                        </div>
                      )}
                    </div>
                  ))}
                  {cloudProjects.length === 0 && (
                    <div
                      className="p-3 rounded-lg border text-xs text-center"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      No synced project builds yet.
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
                  <span className="flex items-center gap-1.5">
                    <Layers size={12} style={{ color: 'var(--accent)' }} />
                    <span>Web Sessions</span>
                  </span>
                  <span className="font-mono tabular-nums text-[10px]" style={{ color: 'var(--text-muted)' }}>
                    {cloudSessions.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {cloudSessions.slice(0, 10).map((s) => (
                    <div
                      key={s.id}
                      className="px-2.5 py-2 rounded-lg text-xs truncate border"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {s.title}
                    </div>
                  ))}
                  {cloudSessions.length === 0 && (
                    <div
                      className="p-3 rounded-lg border text-xs text-center"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      No synced web sessions yet.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
