import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  FolderOpen,
  Plus,
  Square,
  Trash2,
  Wrench,
  Terminal,
  MessageSquare,
} from 'lucide-react';
import type {
  AgyEffort,
  AgyExecutionMode,
  ChatMessage,
  ChatSessionMeta,
} from '../../electron/types';

interface AgyChatPaneProps {
  kind: 'chat' | 'builder' | 'taste-fix';
  title: string;
  subtitle: string;
  defaultWorkspace: string;
  initialMode?: AgyExecutionMode;
  initialEffort?: AgyEffort;
  defaultModel?: string;
  externalPromptRequest?: { prompt: string; workspaceDir?: string; nonce: number } | null;
}

export const AgyChatPane: React.FC<AgyChatPaneProps> = ({
  kind,
  title,
  subtitle,
  defaultWorkspace,
  initialMode = 'accept-edits',
  initialEffort = 'medium',
  defaultModel = '',
  externalPromptRequest,
}) => {
  const [sessions, setSessions] = useState<ChatSessionMeta[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [workspaceDir, setWorkspaceDir] = useState(defaultWorkspace);
  const [mode, setMode] = useState<AgyExecutionMode>(initialMode);
  const [effort, setEffort] = useState<AgyEffort>(initialEffort);
  const [streamingRunId, setStreamingRunId] = useState<string | null>(null);
  const [liveTools, setLiveTools] = useState<string[]>([]);
  const [queuedRequest, setQueuedRequest] = useState<{
    prompt: string;
    workspaceDir?: string;
  } | null>(null);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRunSessionRef = useRef<string | null>(null);
  const streamingRunIdRef = useRef<string | null>(null);
  const sessionsRef = useRef<ChatSessionMeta[]>([]);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    setWorkspaceDir(defaultWorkspace);
  }, [defaultWorkspace]);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setEffort(initialEffort);
  }, [initialEffort]);

  useEffect(() => {
    let cancelled = false;
    setActiveId(null);
    setSessions([]);
    void (async () => {
      const all = await window.bobDesktop.listSessions();
      if (cancelled) return;
      const filtered = all.filter((s) => s.kind === kind);
      setSessions((prev) => (activeRunSessionRef.current ? prev : filtered));
      if (!activeRunSessionRef.current && filtered.length > 0) {
        setActiveId(filtered[0].id);
        setWorkspaceDir(filtered[0].workspaceDir || defaultWorkspace);
      } else if (!activeRunSessionRef.current) {
        setWorkspaceDir(defaultWorkspace);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [kind]);

  useEffect(() => {
    const unsub = window.bobDesktop.onAgyStream((ev) => {
      if (streamingRunIdRef.current) {
        if (ev.runId !== streamingRunIdRef.current) return;
      } else if (!activeRunSessionRef.current || ev.sessionId !== activeRunSessionRef.current) {
        return;
      }

      if (ev.type === 'tool' && ev.toolName) {
        setLiveTools((t) => (t.includes(ev.toolName!) ? t : [...t, ev.toolName!]));
      }

      const currentSessions = sessionsRef.current;
      const target = currentSessions.find((s) => s.id === ev.sessionId);
      let persistedSession: ChatSessionMeta | null = null;

      if (target) {
        const msgs = [...target.messages];
        const lastIdx = msgs.length - 1;
        const last = msgs[lastIdx];
        const nextConvId = ev.agyConversationId || target.agyConversationId;

        if (ev.type === 'delta' && ev.text) {
          if (last && last.role === 'assistant') {
            msgs[lastIdx] = { ...last, content: last.content + ev.text };
          }
        } else if (ev.type === 'tool' && ev.toolName) {
          if (last && last.role === 'assistant') {
            const tools = last.toolEvents || [];
            if (!tools.includes(ev.toolName)) {
              msgs[lastIdx] = { ...last, toolEvents: [...tools, ev.toolName] };
            }
          }
        } else if (ev.type === 'done') {
          if (last && last.role === 'assistant' && !last.content.trim() && ev.text) {
            msgs[lastIdx] = { ...last, content: ev.text };
          }
          persistedSession = {
            ...target,
            agyConversationId: nextConvId,
            updatedAt: new Date().toISOString(),
            messages: msgs,
          };
        } else if (ev.type === 'error') {
          if (last && last.role === 'assistant') {
            msgs[lastIdx] = {
              ...last,
              content: last.content || `Error: ${ev.error || 'AGY failed'}`,
              error: true,
            };
          }
          persistedSession = {
            ...target,
            agyConversationId: nextConvId,
            updatedAt: new Date().toISOString(),
            messages: msgs,
          };
        }

        const nextSession: ChatSessionMeta = persistedSession || {
          ...target,
          agyConversationId: nextConvId,
          messages: msgs,
        };
        const nextList = currentSessions.map((s) => (s.id === ev.sessionId ? nextSession : s));
        sessionsRef.current = nextList;
        setSessions(nextList);
      }

      if (ev.type === 'done' || ev.type === 'error') {
        if (persistedSession) {
          void window.bobDesktop.upsertSession(persistedSession);
        }
        streamingRunIdRef.current = null;
        activeRunSessionRef.current = null;
        setStreamingRunId(null);
        setLiveTools([]);
      }
    });
    return unsub;
  }, []);

  const activeSession = sessions.find((s) => s.id === activeId) || null;

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeSession?.messages.length, streamingRunId]);

  const sendPrompt = async (promptText: string, overrideDir?: string) => {
    const clean = promptText.trim();
    if (!clean || streamingRunIdRef.current || activeRunSessionRef.current) return;

    const targetDir = overrideDir || workspaceDir || defaultWorkspace;
    let targetSession = sessionsRef.current.find((s) => s.id === activeId) || null;
    if (!targetSession) {
      targetSession = {
        id: crypto.randomUUID(),
        title: clean.slice(0, 46),
        kind,
        workspaceDir: targetDir,
        updatedAt: new Date().toISOString(),
        messages: [],
      };
    }

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: clean,
      timestamp: new Date().toISOString(),
      mode,
    };

    const assistantMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      mode,
      toolEvents: [],
    };

    const nextSession: ChatSessionMeta = {
      ...targetSession,
      title: targetSession.messages.length === 0 ? clean.slice(0, 46) : targetSession.title,
      workspaceDir: targetDir,
      updatedAt: new Date().toISOString(),
      messages: [...targetSession.messages, userMsg, assistantMsg],
    };

    const exists = sessionsRef.current.some((s) => s.id === nextSession.id);
    const nextList = exists
      ? sessionsRef.current.map((s) => (s.id === nextSession.id ? nextSession : s))
      : [nextSession, ...sessionsRef.current];
    sessionsRef.current = nextList;
    setSessions(nextList);
    setActiveId(nextSession.id);
    setInput('');
    setLiveTools([]);
    activeRunSessionRef.current = nextSession.id;

    await window.bobDesktop.upsertSession(nextSession);

    try {
      const { runId } = await window.bobDesktop.sendAgyPrompt({
        sessionId: nextSession.id,
        prompt: clean,
        workspaceDir: targetDir,
        mode,
        effort,
        model: defaultModel || undefined,
        agyConversationId: nextSession.agyConversationId,
        kind,
      });
      streamingRunIdRef.current = runId;
      setStreamingRunId(runId);
    } catch (err) {
      activeRunSessionRef.current = null;
      streamingRunIdRef.current = null;
      setStreamingRunId(null);
      const errText = err instanceof Error ? err.message : 'Failed to start AGY';
      const failedMsgs = [...nextSession.messages];
      const lastIdx = failedMsgs.length - 1;
      if (lastIdx >= 0 && failedMsgs[lastIdx].role === 'assistant') {
        failedMsgs[lastIdx] = { ...failedMsgs[lastIdx], content: `Error: ${errText}`, error: true };
      }
      const failedSession = { ...nextSession, messages: failedMsgs };
      sessionsRef.current = sessionsRef.current.map((s) =>
        s.id === failedSession.id ? failedSession : s,
      );
      setSessions(sessionsRef.current);
      void window.bobDesktop.upsertSession(failedSession);
    }
  };

  useEffect(() => {
    if (externalPromptRequest && externalPromptRequest.prompt) {
      if (streamingRunIdRef.current || activeRunSessionRef.current) {
        setQueuedRequest({
          prompt: externalPromptRequest.prompt,
          workspaceDir: externalPromptRequest.workspaceDir,
        });
        setQueueNotice('AGY is currently running - your new prompt is queued and will run next.');
        return;
      }
      if (externalPromptRequest.workspaceDir) {
        setWorkspaceDir(externalPromptRequest.workspaceDir);
      }
      void sendPrompt(externalPromptRequest.prompt, externalPromptRequest.workspaceDir);
    }
  }, [externalPromptRequest?.nonce]);

  useEffect(() => {
    if (!streamingRunId && !activeRunSessionRef.current && queuedRequest) {
      const next = queuedRequest;
      setQueuedRequest(null);
      setQueueNotice(null);
      if (next.workspaceDir) {
        setWorkspaceDir(next.workspaceDir);
      }
      void sendPrompt(next.prompt, next.workspaceDir);
    }
  }, [streamingRunId, queuedRequest]);

  const handleNewSession = () => {
    const fresh: ChatSessionMeta = {
      id: crypto.randomUUID(),
      title: kind === 'builder' ? 'New Project Plan' : 'New AGY Chat',
      kind,
      workspaceDir,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    setSessions((prev) => [fresh, ...prev]);
    setActiveId(fresh.id);
    void window.bobDesktop.upsertSession(fresh);
  };

  const handleDeleteSession = async (id: string) => {
    const all = await window.bobDesktop.deleteSession(id);
    const filtered = all.filter((s) => s.kind === kind);
    setSessions(filtered);
    if (activeId === id) {
      setActiveId(filtered[0]?.id || null);
    }
  };

  const handlePickFolder = async () => {
    const picked = await window.bobDesktop.pickFolder(workspaceDir);
    if (picked) setWorkspaceDir(picked);
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left History Rail */}
      <aside
        className="w-60 border-r flex flex-col shrink-0"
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
            <span className="text-xs font-semibold tracking-tight" style={{ color: 'var(--text-secondary)' }}>
              Sessions
            </span>
            <span
              className="text-[10px] font-mono px-1.5 py-0.5 rounded tabular-nums"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                color: 'var(--text-muted)',
              }}
            >
              {sessions.length}
            </span>
          </div>
          <button
            type="button"
            onClick={handleNewSession}
            aria-label="New session"
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border transition-colors duration-150 hover:border-[var(--border-strong)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Plus size={12} />
            <span>New</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 ? (
            <div className="p-3 rounded-lg border text-xs space-y-1.5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
                <MessageSquare size={12} style={{ color: 'var(--accent)' }} />
                <span>No sessions yet</span>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Start typing below to stream a new AGY CLI session.
              </p>
            </div>
          ) : (
            sessions.map((s) => {
              const selected = s.id === activeId;
              return (
                <div
                  key={s.id}
                  className="group relative flex items-center justify-between gap-1 rounded-md border transition-colors duration-150 hover:bg-[var(--bg-elevated)]"
                  style={{
                    backgroundColor: selected ? 'var(--bg-elevated)' : 'transparent',
                    borderColor: selected ? 'var(--border-subtle)' : 'transparent',
                    boxShadow: selected ? 'var(--surface-highlight)' : 'none',
                  }}
                >
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r"
                      style={{ backgroundColor: 'var(--accent)' }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveId(s.id);
                      if (s.workspaceDir) setWorkspaceDir(s.workspaceDir);
                    }}
                    className="flex-1 min-w-0 text-left px-2.5 py-2 text-xs truncate"
                    style={{
                      color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {s.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSession(s.id)}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1.5 mr-1 rounded transition-opacity duration-150 hover:text-red-400 shrink-0"
                    title="Delete session"
                    aria-label={`Delete session ${s.title}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Conversation Stream */}
      <div className="flex-1 flex flex-col min-w-0">
        <div
          className="px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-canvas)' }}
        >
          <div className="min-w-0">
            <h1 className="text-base font-semibold tracking-tight">{title}</h1>
            <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
              {subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePickFolder}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-mono max-w-[260px] transition-colors duration-150 hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--surface-highlight)',
              }}
              title={`Workspace folder: ${workspaceDir}`}
              aria-label="Change AGY workspace folder"
            >
              <FolderOpen size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span className="truncate">{workspaceDir}</span>
            </button>
          </div>
        </div>

        {/* Message List */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {(!activeSession || activeSession.messages.length === 0) && (
            <div className="max-w-2xl mx-auto mt-10 p-6 rounded-xl surface-card space-y-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-8 h-8 rounded-lg border flex items-center justify-center"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--accent)',
                  }}
                >
                  <Terminal size={15} />
                </div>
                <div>
                  <h2 className="font-semibold text-sm">Connected directly to local AGY CLI</h2>
                  <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Native workspace execution with persistent session continuity
                  </p>
                </div>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Prompts execute natively on your laptop with repository context (<code className="font-mono">--add-dir</code>) and multi-turn conversation continuity. Choose <strong>Plan</strong> mode for architecture-only specs or <strong>Accept Edits</strong> to inspect and update files directly.
              </p>
            </div>
          )}

          {activeSession?.messages.map((msg) => (
            <div key={msg.id} className="max-w-3xl mx-auto">
              <div className="flex items-center gap-2 mb-1.5 text-xs">
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-semibold"
                  style={{
                    backgroundColor: msg.role === 'user' ? 'var(--bg-elevated)' : 'var(--accent-soft)',
                    color: msg.role === 'user' ? 'var(--text-primary)' : 'var(--accent-dim)',
                  }}
                >
                  {msg.role === 'user' ? 'You' : 'AGY'}
                </span>
                <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {new Date(msg.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                {msg.mode && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    {msg.mode}
                  </span>
                )}
              </div>

              <div
                className="rounded-xl border px-4 py-3 text-[13.5px]"
                style={{
                  backgroundColor:
                    msg.role === 'user' ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                  borderColor: msg.error ? 'var(--status-err)' : 'var(--border-subtle)',
                  boxShadow: 'var(--surface-highlight)',
                }}
              >
                {msg.toolEvents && msg.toolEvents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2.5">
                    {msg.toolEvents.map((tool) => (
                      <span
                        key={tool}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono border"
                        style={{
                          backgroundColor: 'var(--bg-canvas)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <Wrench size={10} style={{ color: 'var(--accent)' }} />
                        {tool}
                      </span>
                    ))}
                  </div>
                )}

                {msg.role === 'assistant' ? (
                  msg.content ? (
                    <div className="markdown-body">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                      Thinking...
                    </span>
                  )
                ) : (
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Composer */}
        <div
          className="px-6 py-4 border-t"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {queueNotice && (
            <div
              className="max-w-3xl mx-auto mb-2 px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--accent)',
                color: 'var(--text-secondary)',
              }}
            >
              <span>{queueNotice}</span>
              <button
                type="button"
                onClick={() => {
                  setQueuedRequest(null);
                  setQueueNotice(null);
                }}
                className="underline text-[11px]"
              >
                Cancel Queue
              </button>
            </div>
          )}
          <div
            className="max-w-3xl mx-auto rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-card)',
            }}
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt(input);
                }
              }}
              rows={2}
              aria-label="AGY prompt input"
              placeholder={
                kind === 'builder'
                  ? 'Describe the feature, architecture plan, or local build task for AGY...'
                  : 'Ask AGY anything about your projects, code, or automations...'
              }
              className="w-full resize-none bg-transparent rounded-md p-1 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              style={{ color: 'var(--text-primary)' }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as AgyExecutionMode)}
                  className="px-2 py-1 rounded-md border text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                  aria-label="AGY Execution Mode"
                >
                  <option value="plan">Mode: Plan</option>
                  <option value="accept-edits">Mode: Accept Edits</option>
                  <option value="auto">Mode: Auto</option>
                </select>

                <select
                  value={effort}
                  onChange={(e) => setEffort(e.target.value as AgyEffort)}
                  className="px-2 py-1 rounded-md border text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                  aria-label="Reasoning Effort"
                >
                  <option value="low">Effort: Low</option>
                  <option value="medium">Effort: Medium</option>
                  <option value="high">Effort: High</option>
                </select>

                {liveTools.length > 0 && (
                  <span
                    className="text-[11px] font-mono px-2 py-0.5 rounded border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    Running: {liveTools[liveTools.length - 1]}
                  </span>
                )}
              </div>

              {streamingRunId ? (
                <button
                  type="button"
                  onClick={() => {
                    const id = streamingRunId;
                    streamingRunIdRef.current = null;
                    activeRunSessionRef.current = null;
                    setStreamingRunId(null);
                    setLiveTools([]);
                    void window.bobDesktop.abortAgyRun(id);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white transition-opacity duration-150 hover:opacity-90"
                  style={{ backgroundColor: 'var(--status-err)' }}
                  aria-label="Stop AGY run"
                >
                  <Square size={12} />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!input.trim()}
                  onClick={() => void sendPrompt(input)}
                  className="studio-btn-primary disabled:opacity-40"
                  aria-label="Run AGY"
                >
                  <ArrowUp size={13} />
                  <span>Run AGY</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
