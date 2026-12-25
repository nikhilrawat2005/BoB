import React, { useEffect, useState } from 'react';
import { RefreshCw, FolderGit2, Layers } from 'lucide-react';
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
        className="w-68 border-l flex flex-col shrink-0 hidden lg:flex"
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
            Synced Web Projects
          </span>
          <button
            type="button"
            onClick={loadCloudData}
            className="p-1 rounded hover:opacity-80"
            style={{ color: 'var(--text-secondary)' }}
            title="Refresh synced projects"
            aria-label="Refresh synced projects"
          >
            <RefreshCw size={13} className={loadingCloud ? 'animate-spin' : ''} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {!userEmail ? (
            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Connect Firebase to view saved Builder projects &amp; sessions from Web App.
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
                  <FolderGit2 size={12} />
                  <span>Saved Builds ({cloudProjects.length})</span>
                </div>
                <div className="space-y-1.5">
                  {cloudProjects.slice(0, 8).map((p) => (
                    <div
                      key={p.id}
                      className="p-2 rounded border text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="font-medium truncate">{p.name}</div>
                      {p.type && (
                        <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {p.type}
                        </div>
                      )}
                    </div>
                  ))}
                  {cloudProjects.length === 0 && (
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      No synced project builds yet.
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium mb-2" style={{ color: 'var(--text-secondary)' }}>
                  <Layers size={12} />
                  <span>Web Sessions ({cloudSessions.length})</span>
                </div>
                <div className="space-y-1">
                  {cloudSessions.slice(0, 10).map((s) => (
                    <div
                      key={s.id}
                      className="px-2 py-1.5 rounded text-xs truncate border"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {s.title}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
