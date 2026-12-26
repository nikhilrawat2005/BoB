import React, { useEffect, useState } from 'react';
import { RefreshCw, FolderGit2, Layers, Cloud } from 'lucide-react';
import { AgyChatPane } from '../components/AgyChatPane';
import { apiCall } from '../lib/api';

interface BuilderPlannerPageProps {
  defaultWorkspace: string;
  userEmail: string | null;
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

export const BuilderPlannerPage: React.FC<BuilderPlannerPageProps> = ({
  defaultWorkspace,
  userEmail,
}) => {
  const [cloudSessions, setCloudSessions] = useState<CloudBuilderSession[]>([]);
  const [cloudProjects, setCloudProjects] = useState<CloudBuilderProject[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);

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

  return (
    <div className="flex h-full overflow-hidden">
      <div className="flex-1 min-w-0 h-full">
        <AgyChatPane
          kind="builder"
          title="Planner & Builder Studio"
          subtitle="Architecture planning and local project scaffolding via AGY CLI (Instagram Reel modules excluded)."
          defaultWorkspace={defaultWorkspace}
          initialMode="plan"
        />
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
