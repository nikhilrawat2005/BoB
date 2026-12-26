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
        setQueueNotice('AGY is currently running — your new prompt is queued and will run next.');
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
      <div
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
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            Sessions
          </span>
          <button
            type="button"
            onClick={handleNewSession}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium border transition-colors duration-150"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <Plus size={13} />
            <span>New</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.length === 0 ? (
            <div className="p-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              No sessions yet. Start typing below to run AGY CLI.
            </div>
          ) : (
            sessions.map((s) => {
              const selected = s.id === activeId;
              return (
                <div
                  key={s.id}
                  onClick={() => {
                    setActiveId(s.id);
                    if (s.workspaceDir) setWorkspaceDir(s.workspaceDir);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setActiveId(s.id)}
                  className="group flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs transition-colors duration-150"
                  style={{
                    backgroundColor: selected ? 'var(--bg-elevated)' : 'transparent',
                    color: selected ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: selected
                      ? '1px solid var(--border-subtle)'
                      : '1px solid transparent',
                  }}
                >
                  <span className="truncate">{s.title}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeleteSession(s.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:text-red-400"
                    title="Delete session"
                    aria-label="Delete session"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Conversation Stream */}
      <div className="flex-1 flex flex-col min-w-0">
        <div
          className="px-5 py-3 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h1 className="text-base font-semibold tracking-tight">{title}</h1>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {subtitle}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePickFolder}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-mono max-w-[260px]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title={`Workspace folder: ${workspaceDir}`}
            >
              <FolderOpen size={13} style={{ color: 'var(--accent)' }} className="shrink-0" />
              <span className="truncate">{workspaceDir}</span>
            </button>
          </div>
        </div>

        {/* Message List */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {(!activeSession || activeSession.messages.length === 0) && (
            <div className="max-w-2xl mx-auto mt-10 p-6 rounded-lg border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2 mb-2">
                <Terminal size={16} style={{ color: 'var(--accent)' }} />
                <h2 className="font-semibold text-sm">Connected directly to local AGY CLI</h2>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Prompts execute natively on your laptop with workspace awareness (<code className="font-mono">--add-dir</code>) and persistent conversation continuity. Choose <strong>Plan</strong> mode for architecture-only specs or <strong>Edit</strong> mode to inspect and update files directly.
              </p>
            </div>
          )}

          {activeSession?.messages.map((msg) => (
            <div
              key={msg.id}
              className="max-w-3xl mx-auto"
            >
              <div className="flex items-center gap-2 mb-1.5 text-xs">
                <span className="font-semibold">
                  {msg.role === 'user' ? 'You' : 'AGY'}
                </span>
                <span className="font-mono" style={{ color: 'var(--text-muted)' }}>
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
                className="rounded-lg border px-4 py-3 text-[13.5px]"
                style={{
                  backgroundColor:
                    msg.role === 'user' ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                  borderColor: msg.error ? 'var(--status-err)' : 'var(--border-subtle)',
                }}
              >
                {msg.toolEvents && msg.toolEvents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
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
                        <Wrench size={10} />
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
                      Thinking…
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
              className="max-w-3xl mx-auto mb-2 px-3 py-2 rounded-md border text-xs flex items-center justify-between gap-2"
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
            className="max-w-3xl mx-auto rounded-lg border p-3"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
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
              placeholder={
                kind === 'builder'
                  ? 'Describe the feature, architecture plan, or local build task for AGY…'
                  : 'Ask AGY anything about your projects, code, or automations…'
              }
              className="w-full resize-none bg-transparent outline-none text-[13.5px]"
              style={{ color: 'var(--text-primary)' }}
            />

            <div className="flex items-center justify-between pt-2 mt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as AgyExecutionMode)}
                  className="px-2 py-1 rounded border text-xs font-medium outline-none"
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
                  className="px-2 py-1 rounded border text-xs font-medium outline-none"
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
                  <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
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
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--status-err)' }}
                >
                  <Square size={12} />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!input.trim()}
                  onClick={() => void sendPrompt(input)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40 transition-colors duration-150"
                  style={{ backgroundColor: 'var(--accent)' }}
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
