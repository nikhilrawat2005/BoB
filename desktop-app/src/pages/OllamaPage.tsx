import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  FolderOpen,
  Play,
  RefreshCw,
  Send,
  Square,
  Trash2,
  WifiOff,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { OllamaChatMessage, OllamaStatus, VsCodeStatus } from '../../electron/types';

interface OllamaPageProps {
  defaultWorkspace: string;
  defaultModel?: string;
  onSaveModelPreference?: (model: string) => void;
}

const RECOMMENDED_MODELS = [
  { id: 'qwen2.5-coder:7b', label: 'qwen2.5-coder:7b (~4.7 GB, Best Coding)' },
  { id: 'qwen2.5-coder:3b', label: 'qwen2.5-coder:3b (~2.0 GB, Fast)' },
  { id: 'llama3.2:3b', label: 'llama3.2:3b (~2.0 GB, General)' },
];

export const OllamaPage: React.FC<OllamaPageProps> = ({
  defaultWorkspace,
  defaultModel = 'qwen2.5-coder:7b',
  onSaveModelPreference,
}) => {
  const [status, setStatus] = useState<OllamaStatus | null>(null);
  const [vsStatus, setVsStatus] = useState<VsCodeStatus | null>(null);
  const [workspaceDir, setWorkspaceDir] = useState(defaultWorkspace);
  const [selectedModel, setSelectedModel] = useState(defaultModel);
  const [pullModelInput, setPullModelInput] = useState('qwen2.5-coder:7b');
  const [pullProgress, setPullProgress] = useState<string | null>(null);
  const [pulling, setPulling] = useState(false);
  const [starting, setStarting] = useState(false);
  const [includeContext, setIncludeContext] = useState(true);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const [messages, setMessages] = useState<OllamaChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const activeRunRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setWorkspaceDir(defaultWorkspace);
  }, [defaultWorkspace]);

  const refreshAll = async () => {
    const [oStat, vStat] = await Promise.all([
      window.bobDesktop.getOllamaStatus(),
      window.bobDesktop.getVsCodeStatus(),
    ]);
    setStatus(oStat);
    setVsStatus(vStat);
    if (oStat.models.length > 0 && !oStat.models.some((m) => m.name === selectedModel)) {
      const first = oStat.models[0].name;
      setSelectedModel(first);
      onSaveModelPreference?.(first);
    }
  };

  useEffect(() => {
    void refreshAll();
    const unsubPull = window.bobDesktop.onOllamaPullProgress((msg) => {
      setPullProgress(msg);
    });
    const unsubStream = window.bobDesktop.onOllamaStream((ev) => {
      if (ev.runId !== activeRunRef.current) return;
      if (ev.type === 'delta' && ev.text) {
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant') {
            copy[copy.length - 1] = { ...last, content: last.content + ev.text };
          }
          return copy;
        });
      } else if (ev.type === 'error') {
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant') {
            copy[copy.length - 1] = {
              ...last,
              content: last.content || `Error: ${ev.error || 'Ollama failed'}`,
            };
          }
          return copy;
        });
        activeRunRef.current = null;
        setActiveRunId(null);
      } else if (ev.type === 'done') {
        activeRunRef.current = null;
        setActiveRunId(null);
      }
    });
    return () => {
      unsubPull();
      unsubStream();
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const handleStartDaemon = async () => {
    setStarting(true);
    try {
      const next = await window.bobDesktop.startOllama();
      setStatus(next);
    } finally {
      setStarting(false);
    }
  };

  const handlePullModel = async (targetModel?: string) => {
    const modelName = (targetModel || pullModelInput).trim();
    if (!modelName || pulling) return;
    setPulling(true);
    setPullProgress(`Starting pull for ${modelName}...`);
    try {
      if (!status?.running) {
        await window.bobDesktop.startOllama();
      }
      const res = await window.bobDesktop.pullOllamaModel(modelName);
      if (!res.ok) {
        setPullProgress(`Failed: ${res.error || 'Unknown error'}`);
      } else {
        setPullProgress(`Ready: ${modelName}`);
        setSelectedModel(modelName);
        onSaveModelPreference?.(modelName);
        await refreshAll();
      }
    } finally {
      setPulling(false);
    }
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || activeRunRef.current) return;
    if (!status?.running) {
      await handleStartDaemon();
    }

    const nextMessages: OllamaChatMessage[] = [
      ...messages,
      { role: 'user', content: trimmed },
    ];
    setMessages([...nextMessages, { role: 'assistant', content: '' }]);
    setInput('');

    const { runId } = await window.bobDesktop.sendOllamaChat({
      model: selectedModel,
      messages: nextMessages,
      workspaceDir,
      includeContext,
    });
    activeRunRef.current = runId;
    setActiveRunId(runId);
  };

  const handleStop = () => {
    if (activeRunRef.current) {
      void window.bobDesktop.abortOllamaChat(activeRunRef.current);
      activeRunRef.current = null;
      setActiveRunId(null);
    }
  };

  const handlePickFolder = async () => {
    const picked = await window.bobDesktop.pickFolder(workspaceDir);
    if (picked) setWorkspaceDir(picked);
  };

  const handleOpenVsCode = async () => {
    const res = await window.bobDesktop.openInVsCode(workspaceDir);
    if (!res.ok) {
      setSyncMessage(res.error || 'Could not launch VS Code.');
    }
  };

  const handleSyncVsCode = async () => {
    const res = await window.bobDesktop.syncOllamaToVsCode({
      model: selectedModel,
      workspaceDir,
    });
    if (res.ok) {
      setSyncMessage(
        res.filesWritten.length
          ? `Synced Ollama (${selectedModel}) to ${res.filesWritten.length} VS Code config file(s).`
          : 'VS Code Ollama settings already up to date.',
      );
    } else {
      setSyncMessage(res.error || 'Failed to sync VS Code.');
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Main Offline Chat Column */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <div
          className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <Cpu size={16} style={{ color: 'var(--accent)' }} />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  Ollama Offline Studio
                </h1>
                <span
                  className="text-[10px] font-mono px-2 py-0.5 rounded-full border flex items-center gap-1"
                  style={{
                    backgroundColor: status?.running ? 'rgba(34,197,94,0.12)' : 'rgba(245,158,11,0.12)',
                    borderColor: status?.running ? 'rgba(34,197,94,0.35)' : 'rgba(245,158,11,0.35)',
                    color: status?.running ? '#86efac' : '#fcd34d',
                  }}
                >
                  <WifiOff size={10} />
                  <span>{status?.running ? 'LOCAL ONLINE (0 NET)' : status?.installed ? 'STOPPED' : 'NOT INSTALLED'}</span>
                </span>
              </div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                100% offline coding assistant synced with your VS Code workspace at 127.0.0.1:11434.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!status?.running && (
              <button
                type="button"
                onClick={() => void handleStartDaemon()}
                disabled={starting}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
              >
                <Play size={12} />
                <span>{starting ? 'Starting...' : 'Start Ollama'}</span>
              </button>
            )}
            <select
              value={selectedModel}
              onChange={(e) => {
                setSelectedModel(e.target.value);
                onSaveModelPreference?.(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg border text-xs font-mono"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              {(status?.models.length ? status.models : [{ name: selectedModel, sizeBytes: 0 }]).map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="p-1.5 rounded-lg border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
              title="Refresh Ollama & VS Code status"
            >
              <RefreshCw size={13} />
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="p-1.5 rounded-lg border cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
                title="Clear chat"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Messages Area */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto p-5 space-y-3">
          {messages.length === 0 ? (
            <div
              className="max-w-xl mx-auto mt-10 p-5 rounded-xl border text-center space-y-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Cpu size={24} className="mx-auto" style={{ color: 'var(--accent)' }} />
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Offline Coding Chat Ready
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                Runs directly on your laptop via Ollama ({selectedModel}) with zero internet required. Toggle
                &ldquo;Project Context&rdquo; below to attach your active folder&apos;s structure and package.json.
              </p>
            </div>
          ) : (
            messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
                  m.role === 'user' ? 'ml-auto max-w-2xl' : 'mr-auto max-w-3xl'
                }`}
                style={{
                  backgroundColor: m.role === 'user' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: m.role === 'user' ? 'var(--accent)' : 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <div className="text-[10px] font-mono mb-1" style={{ color: 'var(--text-muted)' }}>
                  {m.role === 'user' ? 'You' : `Ollama (${selectedModel})`}
                </div>
                <div className="prose prose-invert prose-xs max-w-none">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {m.content || (activeRunId && idx === messages.length - 1 ? 'Thinking locally...' : '')}
                  </ReactMarkdown>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Input Composer */}
        <div
          className="p-4 border-t shrink-0 space-y-2"
          style={{
            backgroundColor: 'var(--bg-rail)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeContext}
                onChange={(e) => setIncludeContext(e.target.checked)}
              />
              <span>Include Project Context ({workspaceDir.split(/[/\\]/).pop() || 'workspace'})</span>
            </label>
            <button
              type="button"
              onClick={() => void handlePickFolder()}
              className="flex items-center gap-1 hover:underline cursor-pointer"
              style={{ color: 'var(--accent-dim)' }}
            >
              <FolderOpen size={11} />
              <span>Change Folder</span>
            </button>
          </div>

          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ask Ollama offline (debug, refactor, write code)..."
              className="flex-1 rounded-xl border px-3 py-2 text-xs resize-none focus:outline-none focus-visible:ring-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            {activeRunId ? (
              <button
                type="button"
                onClick={handleStop}
                className="px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: '#ef4444', color: '#ffffff' }}
              >
                <Square size={12} />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!input.trim()}
                className="px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
              >
                <Send size={12} />
                <span>Send</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Sidebar: Models + VS Code Offline Sync */}
      <aside
        className="w-80 border-l flex-col shrink-0 hidden lg:flex overflow-y-auto p-4 space-y-4"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Pull Models */}
        <div
          className="p-3.5 rounded-xl border space-y-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
            <Download size={13} style={{ color: 'var(--accent)' }} />
            <span>Local Models ({status?.models.length || 0})</span>
          </div>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={pullModelInput}
              onChange={(e) => setPullModelInput(e.target.value)}
              placeholder="e.g. qwen2.5-coder:7b"
              className="flex-1 min-w-0 rounded-lg border px-2.5 py-1.5 text-xs font-mono"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="button"
              onClick={() => void handlePullModel()}
              disabled={pulling}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
            >
              {pulling ? '...' : 'Pull'}
            </button>
          </div>

          <div className="space-y-1">
            {RECOMMENDED_MODELS.map((rm) => {
              const installed = status?.models.some((m) => m.name === rm.id);
              return (
                <button
                  key={rm.id}
                  type="button"
                  onClick={() => (installed ? setSelectedModel(rm.id) : void handlePullModel(rm.id))}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between cursor-pointer hover:border-[var(--border-strong)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span className="truncate">{rm.label}</span>
                  {installed && <CheckCircle2 size={12} style={{ color: '#22c55e' }} />}
                </button>
              );
            })}
          </div>

          {pullProgress && (
            <div className="text-[11px] font-mono break-all" style={{ color: 'var(--accent-dim)' }}>
              {pullProgress}
            </div>
          )}
        </div>

        {/* VS Code Bridge */}
        <div
          className="p-3.5 rounded-xl border space-y-2.5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
            <Code2 size={13} style={{ color: 'var(--accent)' }} />
            <span>VS Code Offline Bridge</span>
          </div>

          <div className="text-[11px] space-y-1" style={{ color: 'var(--text-muted)' }}>
            <div>VS Code CLI: {vsStatus?.installed ? `v${vsStatus.version}` : 'Not detected'}</div>
            <div>
              Agent Extension:{' '}
              {vsStatus?.hasRooCode
                ? 'Roo Code Installed'
                : vsStatus?.hasContinue
                  ? 'Continue Installed'
                  : 'Install Roo Code / Continue in VS Code'}
            </div>
            <div>Endpoint: <span className="font-mono">http://127.0.0.1:11434</span></div>
          </div>

          <div className="flex flex-col gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => void handleSyncVsCode()}
              className="w-full py-1.5 px-3 rounded-lg border text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              Sync Ollama Config to VS Code
            </button>
            <button
              type="button"
              onClick={() => void handleOpenVsCode()}
              className="w-full py-1.5 px-3 rounded-lg text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: '#ffffff' }}
            >
              Open Workspace in VS Code
            </button>
          </div>

          {syncMessage && (
            <div className="text-[11px] leading-relaxed" style={{ color: '#86efac' }}>
              {syncMessage}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
