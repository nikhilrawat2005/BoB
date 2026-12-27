import React, { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell';
import { AgyChatPane } from './components/AgyChatPane';
import { AuthModal } from './components/AuthModal';
import { HomePage } from './pages/HomePage';
import { TasteBuilderPage } from './pages/TasteBuilderPage';
import { BuilderPlannerPage } from './pages/BuilderPlannerPage';
import { SeoPage } from './pages/SeoPage';
import { YouTubeStudioPage } from './pages/YouTubeStudioPage';
import { OllamaPage } from './pages/OllamaPage';
import { SettingsPage } from './pages/SettingsPage';
import {
  resetFirebaseClient,
  signOutDesktopUser,
  subscribeAuthUser,
} from './lib/firebaseClient';
import type { DesktopSettings, NavTab } from '../electron/types';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [agyStatus, setAgyStatus] = useState<{ available: boolean; version: string }>({
    available: false,
    version: '',
  });
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [externalChatPrompt, setExternalChatPrompt] = useState<{
    prompt: string;
    workspaceDir?: string;
    nonce: number;
  } | null>(null);

  const refreshAgyStatus = async () => {
    const status = await window.bobDesktop.getAgyStatus();
    setAgyStatus({ available: status.available, version: status.version });
  };

  useEffect(() => {
    let cancelled = false;
    let unsubAuth: (() => void) | undefined;
    void (async () => {
      const s = await window.bobDesktop.getSettings();
      if (cancelled) return;
      setSettings(s);
      document.documentElement.setAttribute('data-theme', s.theme || 'dark');
      await refreshAgyStatus();
      if (cancelled) return;
      const unsub = await subscribeAuthUser((u) => {
        if (!cancelled) setUserEmail(u?.email || null);
      });
      if (cancelled) {
        unsub();
      } else {
        unsubAuth = unsub;
      }
    })();
    return () => {
      cancelled = true;
      unsubAuth?.();
    };
  }, []);

  if (!settings) {
    return (
      <div
        className="h-[100dvh] w-full flex items-center justify-center text-xs font-mono"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-muted)' }}
      >
        Initializing Bob Studio...
      </div>
    );
  }

  const handleSaveSettings = async (patch: Partial<DesktopSettings>) => {
    const next = await window.bobDesktop.saveSettings(patch);
    setSettings(next);
    document.documentElement.setAttribute('data-theme', next.theme || 'dark');
    if (patch.backendUrl && patch.backendUrl !== settings.backendUrl) {
      resetFirebaseClient();
    }
  };

  const handleToggleTheme = () => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    void handleSaveSettings({ theme: nextTheme });
  };

  const handleChangeWorkspace = async () => {
    const picked = await window.bobDesktop.pickFolder(settings.defaultWorkspace);
    if (picked) {
      await handleSaveSettings({ defaultWorkspace: picked });
    }
  };

  const handleSendToAgy = (prompt: string, workspaceDir: string) => {
    setExternalChatPrompt({ prompt, workspaceDir, nonce: Date.now() });
    setActiveTab('chat');
  };

  return (
    <>
      <AppShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        workspaceDir={settings.defaultWorkspace}
        onChangeWorkspace={handleChangeWorkspace}
        agyStatus={agyStatus}
        userEmail={userEmail}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onSignOut={() => void signOutDesktopUser()}
        theme={settings.theme}
        onToggleTheme={handleToggleTheme}
      >
        {activeTab === 'home' && (
          <HomePage
            workspaceDir={settings.defaultWorkspace}
            agyStatus={agyStatus}
            userEmail={userEmail}
            onNavigate={setActiveTab}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'chat' && (
          <AgyChatPane
            kind="chat"
            title="AGY CLI Assistant"
            subtitle="Direct streaming chat with your local agy CLI and project workspace context."
            defaultWorkspace={settings.defaultWorkspace}
            initialMode={settings.agyMode}
            initialEffort={settings.agyEffort}
            defaultModel={settings.agyModel}
            externalPromptRequest={externalChatPrompt}
          />
        )}

        {activeTab === 'builder' && (
          <BuilderPlannerPage
            defaultWorkspace={settings.defaultWorkspace}
            userEmail={userEmail}
            onSendToAgy={handleSendToAgy}
          />
        )}

        {activeTab === 'taste' && (
          <TasteBuilderPage
            defaultWorkspace={settings.defaultWorkspace}
            onSendToAgy={handleSendToAgy}
          />
        )}

        {activeTab === 'seo' && (
          <SeoPage
            userEmail={userEmail}
            defaultWorkspace={settings.defaultWorkspace}
            onSendToAgy={handleSendToAgy}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}

        {activeTab === 'youtube' && (
          <YouTubeStudioPage
            userEmail={userEmail}
            defaultWorkspace={settings.defaultWorkspace}
            onOpenAuth={() => setAuthModalOpen(true)}
            onSendToAgy={handleSendToAgy}
          />
        )}

        {activeTab === 'ollama' && (
          <OllamaPage
            defaultWorkspace={settings.defaultWorkspace}
            defaultModel={settings.ollamaModel}
            onSaveModelPreference={(m) => void handleSaveSettings({ ollamaModel: m })}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPage
            settings={settings}
            onSave={handleSaveSettings}
            onTestAgy={refreshAgyStatus}
            agyStatus={agyStatus}
          />
        )}
      </AppShell>

      {authModalOpen && (
        <AuthModal
          initialEmail={settings.lastEmail}
          onClose={() => setAuthModalOpen(false)}
          onSuccess={(email) => void handleSaveSettings({ lastEmail: email })}
        />
      )}
    </>
  );
};

export default App;
