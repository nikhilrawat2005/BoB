import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import {
  getResumeProfile,
  saveLinksAndNotes,
  syncResumeGitHub,
  syncSmartLinks,
  generateResumeFull,
  auditGeneratedResume,
  analyzeResumeATS,
  uploadBaseResumePDF,
  uploadDocuments,
} from '../lib/api';

type TabType = 'setup' | 'generate' | 'ats' | 'audit';

function autolabelLink(url: string): string {
  const lower = (url || '').toLowerCase();
  if (lower.includes('leetcode.com')) return 'LeetCode';
  if (lower.includes('codechef.com')) return 'CodeChef';
  if (lower.includes('codeforces.com')) return 'Codeforces';
  if (lower.includes('hackerrank.com')) return 'HackerRank';
  if (lower.includes('geeksforgeeks.org')) return 'GeeksforGeeks';
  if (lower.includes('dev.to')) return 'DEV.to';
  if (lower.includes('medium.com')) return 'Medium';
  if (lower.includes('github.com')) return 'GitHub';
  if (lower.includes('linkedin.com')) return 'LinkedIn';
  if (lower.includes('kaggle.com')) return 'Kaggle';
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const base = host.split('.')[0];
    return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Portfolio';
  } catch {
    return 'Portfolio';
  }
}

function parseLinksText(text: string): { label: string; url: string }[] {
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 4 && l.startsWith('http'))
    .map(url => ({ label: autolabelLink(url), url }));
}

export default function ResumeScreen() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabType>('setup');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Setup tab
  const [githubUsername, setGithubUsername] = useState('');
  const [linksPasteText, setLinksPasteText] = useState('');
  const [resumeNotes, setResumeNotes] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [baseResumeInfo, setBaseResumeInfo] = useState<{ url: string; name: string } | null>(null);
  const [uploadingBase, setUploadingBase] = useState(false);
  const [uploadingDocs, setUploadingDocs] = useState(false);
  const [certDocs, setCertDocs] = useState<{ title: string; url: string }[]>([]);
  const [syncedRepos, setSyncedRepos] = useState<any[]>([]);
  const [linkBadges, setLinkBadges] = useState<{ label: string; stat: string; color: string }[]>([]);

  // Generate tab
  const [jdGenInput, setJdGenInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genResult, setGenResult] = useState<any>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [auditingGenerated, setAuditingGenerated] = useState(false);

  // ATS tab
  const [jdAtsInput, setJdAtsInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [atsResult, setAtsResult] = useState<any>(null);

  // Audit tab
  const [auditResult, setAuditResult] = useState<any>(null);
  const [auditingFile, setAuditingFile] = useState(false);
  const [auditFileName, setAuditFileName] = useState('');

  const loadProfile = useCallback(async () => {
    try {
      const p = await getResumeProfile('master');
      if (p) {
        setGithubUsername(p.githubUsername || '');
        setResumeNotes(p.resumeNotes || '');
        setSyncedRepos(p.githubProjects || []);
        setCertDocs(p.certifications || []);
        if (p.baseResume?.url) {
          setBaseResumeInfo({ url: p.baseResume.url, name: p.baseResume.originalName || 'base_resume.pdf' });
        } else {
          setBaseResumeInfo(null);
        }
        const links: { label: string; url: string }[] =
          Array.isArray(p.smartLinks) && p.smartLinks.length > 0 ? p.smartLinks : [];
        if (links.length > 0) {
          setLinksPasteText(links.map((l: any) => l.url).filter(Boolean).join('\n'));
        }
        const badges: { label: string; stat: string; color: string }[] = [];
        const plat = p.developerPlatforms || {};
        if (plat.leetcode) badges.push({ label: 'LeetCode', stat: `${plat.leetcode.solvedTotal || 0} Solved`, color: '#FFA116' });
        if (plat.codechef) badges.push({ label: 'CodeChef', stat: `${plat.codechef.rating || 'N/A'}*`, color: '#d97706' });
        if (plat.codeforces) badges.push({ label: 'Codeforces', stat: `${plat.codeforces.rating || 'N/A'}`, color: '#318CE7' });
        setLinkBadges(badges);
        if (p.latestResumeData) setGenResult({ resumeData: p.latestResumeData });
      }
    } catch (e: any) {
      console.error('[ResumeScreen]', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadProfile(); }, [loadProfile]));

  async function handleSyncAll() {
    const username = githubUsername.trim();
    const links = parseLinksText(linksPasteText).filter(l => !l.url.includes('github.com'));
    if (!username && links.length === 0) {
      Alert.alert('Nothing to Sync', 'Enter a GitHub username or paste profile links.');
      return;
    }
    setSyncing(true);
    setSyncStatus('Saving data...');
    const done: string[] = [];
    try {
      await saveLinksAndNotes({
        githubUsername: username || undefined,
        smartLinks: parseLinksText(linksPasteText),
        resumeNotes: resumeNotes.trim(),
        profileId: 'master',
      });
      done.push('saved');
      if (username) {
        setSyncStatus(`Crawling GitHub @${username}...`);
        const ghRes = await syncResumeGitHub(username, 'master');
        const repos = ghRes.projects || [];
        setSyncedRepos(repos);
        done.push(`${repos.length} repos`);
      }
      if (links.length > 0) {
        setSyncStatus(`Analyzing ${links.length} link(s)...`);
        const linkRes = await syncSmartLinks({ links, profileId: 'master' });
        const success = (linkRes.items || []).filter((i: any) => i.success).length;
        done.push(`${success}/${links.length} links`);
        const badges: { label: string; stat: string; color: string }[] = [];
        const stats = linkRes.stats || {};
        if (stats.leetcode) badges.push({ label: 'LeetCode', stat: `${stats.leetcode.solvedTotal || 0} Solved`, color: '#FFA116' });
        if (stats.codechef) badges.push({ label: 'CodeChef', stat: `${stats.codechef.rating || 'N/A'}*`, color: '#d97706' });
        if (stats.codeforces) badges.push({ label: 'Codeforces', stat: `${stats.codeforces.rating || 'N/A'}`, color: '#318CE7' });
        setLinkBadges(badges);
      }
      setSyncStatus(`OK: ${done.join(' + ')} synced!`);
      await loadProfile();
    } catch (e: any) {
      setSyncStatus(`Error: ${e.message}`);
    } finally {
      setSyncing(false);
    }
  }

  async function handleUploadBaseResume() {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.[0]) return;
    const file = result.assets[0];
    setUploadingBase(true);
    try {
      const res = await uploadBaseResumePDF({ uri: file.uri, name: file.name, mimeType: file.mimeType }, 'master');
      setBaseResumeInfo({ url: res.baseResume?.url || '', name: file.name });
      Alert.alert('Uploaded!', 'Base resume PDF uploaded successfully.');
    } catch (e: any) {
      Alert.alert('Upload Failed', e.message);
    } finally {
      setUploadingBase(false);
    }
  }

  async function handleUploadDocs() {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (result.canceled || !result.assets?.length) return;
    setUploadingDocs(true);
    try {
      const res = await uploadDocuments(
        result.assets.map((f: any) => ({ uri: f.uri, name: f.name, mimeType: f.mimeType })),
        'master'
      );
      Alert.alert('Uploaded!', `${res.added?.length || result.assets.length} document(s) uploaded.`);
      await loadProfile();
    } catch (e: any) {
      Alert.alert('Upload Failed', e.message);
    } finally {
      setUploadingDocs(false);
    }
  }

  async function handleGenerateResume() {
    setGenerating(true);
    setGenResult(null);
    try {
      await saveLinksAndNotes({
        githubUsername: githubUsername.trim() || undefined,
        smartLinks: parseLinksText(linksPasteText),
        resumeNotes: resumeNotes.trim(),
        profileId: 'master',
      });
      const res = await generateResumeFull({
        targetJobDescription: jdGenInput.trim(),
        resumeNotes: resumeNotes.trim(),
        profileId: 'master',
      });
      if (res.resumeData) {
        setGenResult(res);
      } else {
        Alert.alert('Error', 'No resume data returned. Try again.');
      }
    } catch (e: any) {
      Alert.alert('Generation Failed', e.message);
    } finally {
      setGenerating(false);
    }
  }

  async function handleAuditGenerated() {
    if (!genResult?.resumeData) { Alert.alert('No Resume', 'Generate a resume first.'); return; }
    setAuditingGenerated(true);
    try {
      const res = await auditGeneratedResume({ resumeData: genResult.resumeData, targetJobDescription: jdGenInput.trim() });
      setAuditResult(res.audit || res);
      setAuditFileName('Generated Resume');
      setActiveTab('audit');
    } catch (e: any) {
      Alert.alert('Audit Failed', e.message);
    } finally {
      setAuditingGenerated(false);
    }
  }

  async function handleAnalyzeATS() {
    const jd = jdAtsInput.trim();
    if (!jd) { Alert.alert('Missing JD', 'Paste a job description first.'); return; }
    setAnalyzing(true);
    setAtsResult(null);
    try {
      const result = await analyzeResumeATS(jd, 'master');
      setAtsResult(result);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'ATS analysis failed');
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleAuditPDF() {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.[0]) return;
    const file = result.assets[0];
    setAuditingFile(true);
    setAuditFileName(file.name);
    try {
      const { getAuth } = await import('firebase/auth');
      const { BACKEND_URL } = await import('../lib/constants');
      const token = await getAuth().currentUser?.getIdToken();
      if (!token) throw new Error('Not logged in');
      const formData = new FormData();
      formData.append('file', { uri: file.uri, name: file.name, type: 'application/pdf' } as any);
      const res = await fetch(`${BACKEND_URL}/api/resume/analyze`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setAuditResult(data.audit || data);
    } catch (e: any) {
      Alert.alert('Audit Failed', e.message);
    } finally {
      setAuditingFile(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Loading Resume Builder...</Text>
      </View>
    );
  }

  const atsScore = atsResult?.score ?? atsResult?.atsScore ?? null;
  const atsColor = !atsScore ? '#38bdf8' : atsScore >= 80 ? '#10b981' : atsScore >= 60 ? '#f59e0b' : '#ef4444';
  const auditScore = auditResult?.overallScore ?? auditResult?.score ?? null;
  const auditColor = !auditScore ? '#38bdf8' : auditScore >= 80 ? '#10b981' : auditScore >= 60 ? '#f59e0b' : '#ef4444';

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadProfile(); }} tintColor="#00f2fe" />}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerIconWrap}><Text style={styles.headerIcon}>📄</Text></View>
          <View style={{ flex: 1 }}>
            <View style={styles.headerBadge}>
              <View style={styles.headerPulse} />
              <Text style={styles.headerBadgeText}>AI RESUME ARCHITECT • ONLINE</Text>
            </View>
            <Text style={styles.headerTitle}>Resume Builder</Text>
            <Text style={styles.headerSub}>Sync GitHub, Certs & Generate ATS-optimized resumes via Gemini AI.</Text>
          </View>
        </View>

        {/* Tab Bar */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabBar} contentContainerStyle={styles.tabBarContent}>
          {([
            { key: 'setup', label: 'Setup' },
            { key: 'generate', label: 'Generate' },
            { key: 'ats', label: 'ATS Score' },
            { key: 'audit', label: 'Audit' },
          ] as { key: TabType; label: string }[]).map(tab => (
            <TouchableOpacity key={tab.key} style={[styles.tabBtn, activeTab === tab.key && styles.tabBtnActive]} onPress={() => setActiveTab(tab.key)} activeOpacity={0.8}>
              <Text style={[styles.tabBtnText, activeTab === tab.key && styles.tabBtnTextActive]}>{tab.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ======= SETUP TAB ======= */}
        {activeTab === 'setup' && (
          <View style={styles.tabContent}>

            {/* GitHub + Links Card */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>GitHub & Coding Profiles</Text>
              <Text style={styles.cardSub}>Sync repos, coding stats & portfolio links to power AI resume generation.</Text>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>GITHUB USERNAME OR LINK</Text>
                <TextInput style={styles.fieldInput} value={githubUsername} onChangeText={setGithubUsername}
                  placeholder="e.g. nikhilrawat-dev" placeholderTextColor="#475569" autoCapitalize="none" autoCorrect={false} />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>SMART LINKS & PORTFOLIOS  (one per line)</Text>
                <TextInput
                  style={[styles.fieldInput, styles.fieldInputMulti]}
                  value={linksPasteText} onChangeText={setLinksPasteText}
                  placeholder={"https://leetcode.com/u/username/\nhttps://codechef.com/users/username\nhttps://your-portfolio.com"}
                  placeholderTextColor="#475569" multiline numberOfLines={4} textAlignVertical="top" autoCapitalize="none" />
              </View>

              <TouchableOpacity style={styles.primaryBtn} onPress={handleSyncAll} disabled={syncing} activeOpacity={0.8}>
                {syncing ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>Sync GitHub + Links</Text>}
              </TouchableOpacity>

              {syncStatus ? (
                <Text style={[styles.statusText, {
                  color: syncStatus.startsWith('OK') ? '#10b981' : syncStatus.startsWith('Error') ? '#ef4444' : '#38bdf8'
                }]}>{syncStatus}</Text>
              ) : null}

              {linkBadges.length > 0 && (
                <View style={styles.badgesRow}>
                  {linkBadges.map((b, i) => (
                    <View key={i} style={[styles.badge, { borderColor: b.color + '55', backgroundColor: b.color + '22' }]}>
                      <Text style={[styles.badgeText, { color: b.color }]}>{b.label}: {b.stat}</Text>
                    </View>
                  ))}
                </View>
              )}

              {syncedRepos.length > 0 && (
                <View style={styles.reposSection}>
                  <Text style={styles.reposSectionTitle}>Synced Repos ({syncedRepos.length})</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6 }}>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {syncedRepos.slice(0, 10).map((r: any, i: number) => (
                        <View key={i} style={styles.repoChip}>
                          <Text style={styles.repoChipName} numberOfLines={1}>{r.title || r.name}</Text>
                          {(r.techStack || []).length > 0 && (
                            <Text style={styles.repoChipStack} numberOfLines={1}>{(r.techStack || []).slice(0, 2).join(', ')}</Text>
                          )}
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Documents Card */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Base Resume & Documents</Text>
              <Text style={styles.cardSub}>Upload your base resume PDF + certificates, marksheets. Saved to cloud — no re-upload needed.</Text>

              <View style={styles.docRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.docRowTitle}>Base Resume (PDF)</Text>
                  {baseResumeInfo ? (
                    <TouchableOpacity onPress={() => Linking.openURL(baseResumeInfo.url)}>
                      <Text style={styles.docRowLink}>View PDF — {baseResumeInfo.name}</Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.docRowSub}>No PDF uploaded yet</Text>
                  )}
                </View>
                <TouchableOpacity style={styles.uploadBtn} onPress={handleUploadBaseResume} disabled={uploadingBase} activeOpacity={0.8}>
                  {uploadingBase ? <ActivityIndicator size="small" color="#00f2fe" /> : <Text style={styles.uploadBtnText}>Upload PDF</Text>}
                </TouchableOpacity>
              </View>

              <View style={styles.docRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.docRowTitle}>Certificates & Marksheets</Text>
                  <Text style={styles.docRowSub}>{certDocs.length} document{certDocs.length !== 1 ? 's' : ''} stored</Text>
                </View>
                <TouchableOpacity style={styles.uploadBtn} onPress={handleUploadDocs} disabled={uploadingDocs} activeOpacity={0.8}>
                  {uploadingDocs ? <ActivityIndicator size="small" color="#00f2fe" /> : <Text style={styles.uploadBtnText}>+ Add Docs</Text>}
                </TouchableOpacity>
              </View>

              {certDocs.length > 0 && (
                <View style={styles.docTagsWrap}>
                  {certDocs.map((d, i) => (
                    <TouchableOpacity key={i} style={styles.docTag} onPress={() => d.url && Linking.openURL(d.url)} activeOpacity={0.8}>
                      <Text style={styles.docTagText} numberOfLines={1}>{d.title}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* Resume Notes Card */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Resume Notes & Custom Instructions</Text>
              <Text style={styles.cardSub}>Bob follows these instructions while building your resume.</Text>
              <TextInput
                style={[styles.fieldInput, styles.notesInput]}
                value={resumeNotes} onChangeText={setResumeNotes}
                placeholder={"Examples:\n• Falcon Tour is a client freelance project\n• Remove Smart Attendance, add Market Kingdom\n• Add Lemma AWS cert to Certifications"}
                placeholderTextColor="#475569" multiline numberOfLines={5} textAlignVertical="top" />
              <TouchableOpacity style={styles.secondaryBtn} onPress={async () => {
                try {
                  await saveLinksAndNotes({ githubUsername, smartLinks: parseLinksText(linksPasteText), resumeNotes, profileId: 'master' });
                  Alert.alert('Saved', 'Notes saved!');
                } catch (e: any) { Alert.alert('Error', e.message); }
              }} activeOpacity={0.8}>
                <Text style={styles.secondaryBtnText}>Save Notes</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ======= GENERATE TAB ======= */}
        {activeTab === 'generate' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Generate ATS Resume</Text>
              <Text style={styles.cardSub}>Leave JD blank for a master resume. Paste JD for role-specific ATS optimization.</Text>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>TARGET JOB DESCRIPTION (OPTIONAL)</Text>
                <TextInput style={[styles.fieldInput, styles.jdInput]} value={jdGenInput} onChangeText={setJdGenInput}
                  placeholder="Paste JD here, or leave blank for master resume..." placeholderTextColor="#475569"
                  multiline numberOfLines={6} textAlignVertical="top" />
              </View>

              {resumeNotes.trim() ? (
                <View style={styles.notesHint}>
                  <Text style={styles.notesHintText}>Notes active — Bob will follow your Setup instructions.</Text>
                </View>
              ) : null}

              <TouchableOpacity style={styles.primaryBtn} onPress={handleGenerateResume} disabled={generating} activeOpacity={0.8}>
                {generating ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>Generate Master ATS Resume</Text>}
              </TouchableOpacity>
            </View>

            {generating && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="large" color="#00f2fe" />
                <Text style={styles.loadingCardText}>Bob is crafting your resume... ~30-60 seconds</Text>
              </View>
            )}

            {genResult?.resumeData && !generating && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Resume Generated</Text>

                {genResult.resumeData.basics && (
                  <View style={styles.resumePreview}>
                    <Text style={styles.resumePreviewName}>{genResult.resumeData.basics.name || 'Your Name'}</Text>
                    {genResult.resumeData.basics.title ? <Text style={styles.resumePreviewTitle}>{genResult.resumeData.basics.title}</Text> : null}
                    {genResult.resumeData.basics.email ? (
                      <Text style={styles.resumePreviewContact}>
                        {genResult.resumeData.basics.email}{genResult.resumeData.basics.phone ? ` • ${genResult.resumeData.basics.phone}` : ''}
                      </Text>
                    ) : null}
                  </View>
                )}

                {genResult.resumeData.summary ? (
                  <View style={styles.resumeSection}>
                    <Text style={styles.resumeSectionTitle}>PROFESSIONAL SUMMARY</Text>
                    <Text style={styles.resumeSectionText}>{genResult.resumeData.summary}</Text>
                  </View>
                ) : null}

                {Array.isArray(genResult.resumeData.projects) && genResult.resumeData.projects.length > 0 && (
                  <View style={styles.resumeSection}>
                    <Text style={styles.resumeSectionTitle}>PROJECTS ({genResult.resumeData.projects.length})</Text>
                    {genResult.resumeData.projects.slice(0, 3).map((p: any, i: number) => (
                      <View key={i} style={styles.resumeProjectItem}>
                        <Text style={styles.resumeProjectName}>{p.title}</Text>
                        {p.techStack?.length ? <Text style={styles.resumeProjectStack}>{p.techStack.slice(0, 4).join(', ')}</Text> : null}
                        {p.bullets?.length ? <Text style={styles.resumeProjectBullet}>• {p.bullets[0]}</Text> : null}
                      </View>
                    ))}
                    {genResult.resumeData.projects.length > 3 && (
                      <Text style={styles.moreText}>+{genResult.resumeData.projects.length - 3} more in full PDF</Text>
                    )}
                  </View>
                )}

                {Array.isArray(genResult.resumeData.certifications) && genResult.resumeData.certifications.length > 0 && (
                  <View style={styles.resumeSection}>
                    <Text style={styles.resumeSectionTitle}>CERTIFICATIONS</Text>
                    {genResult.resumeData.certifications.slice(0, 3).map((c: any, i: number) => (
                      <Text key={i} style={styles.resumeSectionText}>• {c.title}{c.issuer ? ` — ${c.issuer}` : ''}</Text>
                    ))}
                  </View>
                )}

                <View style={styles.genActionsRow}>
                  <TouchableOpacity style={[styles.primaryBtn, { flex: 1 }]} disabled={downloadingPdf}
                    onPress={async () => {
                      if (!genResult?.resumeData) return;
                      setDownloadingPdf(true);
                      try {
                        const { getAuth } = await import('firebase/auth');
                        const { BACKEND_URL } = await import('../lib/constants');
                        const token = await getAuth().currentUser?.getIdToken();
                        if (!token) throw new Error('Not logged in');
                        const res = await fetch(`${BACKEND_URL}/api/resume/download-direct-pdf`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                          body: JSON.stringify({ resumeData: genResult.resumeData }),
                        });
                        if (!res.ok) throw new Error(`HTTP ${res.status}`);
                        Alert.alert('PDF Ready', 'Your PDF has been generated. Open the web app to download it from the Resume Builder page.');
                      } catch (e: any) { Alert.alert('Error', e.message); }
                      finally { setDownloadingPdf(false); }
                    }} activeOpacity={0.8}>
                    {downloadingPdf ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>Download PDF</Text>}
                  </TouchableOpacity>

                  <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} disabled={auditingGenerated} onPress={handleAuditGenerated} activeOpacity={0.8}>
                    {auditingGenerated ? <ActivityIndicator size="small" color="#00f2fe" /> : <Text style={styles.secondaryBtnText}>Run ATS Audit</Text>}
                  </TouchableOpacity>
                </View>

                <TouchableOpacity style={{ alignItems: 'center', marginTop: 6 }} onPress={() => { setGenResult(null); setJdGenInput(''); }}>
                  <Text style={{ color: '#475569', fontSize: 12 }}>Generate Another</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* ======= ATS SCORE TAB ======= */}
        {activeTab === 'ats' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>ATS Compatibility Analyzer</Text>
              <Text style={styles.cardSub}>Paste a job description to see how well your profile matches ATS filters.</Text>
              <TextInput style={[styles.fieldInput, styles.jdInput]} value={jdAtsInput} onChangeText={setJdAtsInput}
                placeholder="Paste the full job description here..." placeholderTextColor="#475569"
                multiline numberOfLines={8} textAlignVertical="top" />
              <TouchableOpacity style={styles.primaryBtn} onPress={handleAnalyzeATS} disabled={analyzing} activeOpacity={0.8}>
                {analyzing ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>Analyze ATS Match</Text>}
              </TouchableOpacity>
            </View>

            {analyzing && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="large" color="#00f2fe" />
                <Text style={styles.loadingCardText}>Analyzing compatibility...</Text>
              </View>
            )}

            {atsResult && !analyzing && (
              <View style={styles.card}>
                <View style={styles.atsHero}>
                  <Text style={styles.atsScoreLabel}>ATS MATCH SCORE</Text>
                  <Text style={[styles.atsScoreNum, { color: atsColor }]}>{atsScore != null ? `${atsScore}%` : '—'}</Text>
                  <View style={[styles.atsScoreBadge, { backgroundColor: atsColor + '20', borderColor: atsColor + '50' }]}>
                    <Text style={[styles.atsScoreBadgeText, { color: atsColor }]}>
                      {!atsScore ? '...' : atsScore >= 80 ? 'Strong Match' : atsScore >= 60 ? 'Moderate Match' : 'Weak Match'}
                    </Text>
                  </View>
                </View>
                {(atsResult.matchedKeywords || []).length > 0 && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>Matched Keywords</Text>
                    <View style={styles.pillsWrap}>
                      {atsResult.matchedKeywords.map((kw: string, i: number) => (
                        <View key={i} style={[styles.pill, { backgroundColor: 'rgba(16,185,129,0.12)', borderColor: 'rgba(16,185,129,0.3)' }]}>
                          <Text style={[styles.pillText, { color: '#10b981' }]}>{kw}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )}
                {(atsResult.missingKeywords || []).length > 0 && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>Missing Keywords</Text>
                    <View style={styles.pillsWrap}>
                      {atsResult.missingKeywords.map((kw: string, i: number) => (
                        <View key={i} style={[styles.pill, { backgroundColor: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.25)' }]}>
                          <Text style={[styles.pillText, { color: '#f87171' }]}>{kw}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )}
                {(atsResult.recommendations || atsResult.suggestions || []).length > 0 && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>Recommendations</Text>
                    {(atsResult.recommendations || atsResult.suggestions || []).map((rec: string, i: number) => (
                      <View key={i} style={styles.recItem}>
                        <Text style={styles.recDot}>•</Text>
                        <Text style={styles.recText}>{rec}</Text>
                      </View>
                    ))}
                  </View>
                )}
                {(atsResult.feedback || atsResult.summary) && (
                  <View style={styles.feedbackBox}>
                    <Text style={styles.feedbackLabel}>Bob's Take</Text>
                    <Text style={styles.feedbackText}>{atsResult.feedback || atsResult.summary}</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {/* ======= AUDIT TAB ======= */}
        {activeTab === 'audit' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>ATS Resume Auditor</Text>
              <Text style={styles.cardSub}>
                Upload any resume PDF for deep ATS audit — Metrics, STAR, Red Flags & Keyword density.{'\n'}
                Or use "Run ATS Audit" in the Generate tab to auto-audit your generated resume.
              </Text>
              <TouchableOpacity style={styles.primaryBtn} onPress={handleAuditPDF} disabled={auditingFile} activeOpacity={0.8}>
                {auditingFile ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>Choose & Audit Any Resume PDF</Text>}
              </TouchableOpacity>
              {auditingFile && (
                <View style={[styles.loadingCard, { marginTop: 12 }]}>
                  <ActivityIndicator size="large" color="#00f2fe" />
                  <Text style={styles.loadingCardText}>Running deep ATS audit across 6 dimensions...</Text>
                </View>
              )}
            </View>

            {auditResult && !auditingFile && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Audit Results{auditFileName ? ` — ${auditFileName}` : ''}</Text>
                <View style={styles.atsHero}>
                  <Text style={styles.atsScoreLabel}>OVERALL ATS SCORE</Text>
                  <Text style={[styles.atsScoreNum, { color: auditColor }]}>{auditScore != null ? `${auditScore}%` : '—'}</Text>
                  <View style={[styles.atsScoreBadge, { backgroundColor: auditColor + '20', borderColor: auditColor + '50' }]}>
                    <Text style={[styles.atsScoreBadgeText, { color: auditColor }]}>
                      {!auditScore ? '—' : auditScore >= 80 ? 'Excellent' : auditScore >= 60 ? 'Good — Needs Work' : 'Needs Major Fixes'}
                    </Text>
                  </View>
                </View>

                {(auditResult.dimensions || auditResult.scores) && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>Dimension Breakdown</Text>
                    {Object.entries(auditResult.dimensions || auditResult.scores || {}).map(([dim, score]: [string, any]) => (
                      <View key={dim} style={styles.dimensionRow}>
                        <Text style={styles.dimensionLabel}>{dim}</Text>
                        <Text style={[styles.dimensionScore, { color: (Number(score) >= 80) ? '#10b981' : (Number(score) >= 60) ? '#f59e0b' : '#ef4444' }]}>
                          {typeof score === 'number' ? `${score}%` : String(score)}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                {(auditResult.redFlags || auditResult.issues || []).length > 0 && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>Red Flags</Text>
                    {(auditResult.redFlags || auditResult.issues || []).map((flag: string, i: number) => (
                      <View key={i} style={styles.recItem}>
                        <Text style={[styles.recDot, { color: '#ef4444' }]}>•</Text>
                        <Text style={[styles.recText, { color: '#fca5a5' }]}>{flag}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {(auditResult.recommendations || auditResult.suggestions || []).length > 0 && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>Recommendations</Text>
                    {(auditResult.recommendations || auditResult.suggestions || []).map((rec: string, i: number) => (
                      <View key={i} style={styles.recItem}>
                        <Text style={styles.recDot}>•</Text>
                        <Text style={styles.recText}>{rec}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {(auditResult.feedback || auditResult.summary) && (
                  <View style={styles.feedbackBox}>
                    <Text style={styles.feedbackLabel}>Bob's Verdict</Text>
                    <Text style={styles.feedbackText}>{auditResult.feedback || auditResult.summary}</Text>
                  </View>
                )}
              </View>
            )}

            {!auditResult && !auditingFile && (
              <View style={styles.emptyBox}>
                <Text style={{ fontSize: 40, marginBottom: 10 }}>🔎</Text>
                <Text style={styles.emptyTitle}>No Audit Yet</Text>
                <Text style={styles.emptySub}>Upload a PDF above, or generate a resume and tap "Run ATS Audit".</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  content: { paddingHorizontal: 16, paddingTop: 14 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#040508' },
  loadingText: { color: '#38bdf8', marginTop: 14, fontSize: 13, fontWeight: '600' },

  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, backgroundColor: '#0d111b', borderRadius: 18, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: 'rgba(56,189,248,0.2)' },
  headerIconWrap: { width: 52, height: 52, borderRadius: 16, backgroundColor: 'rgba(56,189,248,0.12)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(56,189,248,0.25)', flexShrink: 0 },
  headerIcon: { fontSize: 26 },
  headerBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(0,242,254,0.1)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, gap: 5, alignSelf: 'flex-start', marginBottom: 5 },
  headerPulse: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#00f2fe' },
  headerBadgeText: { color: '#00f2fe', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#f8fafc', marginBottom: 2 },
  headerSub: { fontSize: 11.5, color: '#64748b', lineHeight: 16 },

  tabBar: { height: 48, backgroundColor: '#0d111b', borderRadius: 12, borderWidth: 1, borderColor: '#1a2236', flexGrow: 0, marginBottom: 14 },
  tabBarContent: { padding: 4, gap: 4, alignItems: 'center' },
  tabBtn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 9 },
  tabBtnActive: { backgroundColor: '#131826', borderWidth: 1, borderColor: 'rgba(0,242,254,0.3)' },
  tabBtnText: { color: '#64748b', fontSize: 12, fontWeight: '700' },
  tabBtnTextActive: { color: '#00f2fe', fontWeight: '900' },

  tabContent: { gap: 12 },
  card: { backgroundColor: '#0d111b', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: 'rgba(56,189,248,0.12)', gap: 10 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#f8fafc' },
  cardSub: { fontSize: 11.5, color: '#64748b', lineHeight: 15 },

  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 10, fontWeight: '800', color: '#475569', letterSpacing: 0.5 },
  fieldInput: { backgroundColor: '#131826', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: '#f8fafc', fontSize: 13, borderWidth: 1, borderColor: '#1e293b' },
  fieldInputMulti: { minHeight: 100, paddingTop: 10 },
  jdInput: { minHeight: 140, paddingTop: 12 },
  notesInput: { minHeight: 110, paddingTop: 10 },

  primaryBtn: { backgroundColor: '#00f2fe', borderRadius: 12, paddingVertical: 13, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryBtnText: { color: '#040508', fontSize: 13, fontWeight: '900' },
  secondaryBtn: { backgroundColor: '#131826', borderRadius: 12, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: 'rgba(0,242,254,0.25)', marginTop: 4 },
  secondaryBtnText: { color: '#00f2fe', fontSize: 13, fontWeight: '800' },

  statusText: { fontSize: 12, fontWeight: '600', textAlign: 'center' },

  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1 },
  badgeText: { fontSize: 11, fontWeight: '700' },

  reposSection: { borderTopWidth: 1, borderTopColor: '#1e293b', paddingTop: 10 },
  reposSectionTitle: { fontSize: 11, fontWeight: '800', color: '#f8fafc' },
  repoChip: { backgroundColor: '#131826', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#1e293b', minWidth: 130, maxWidth: 180 },
  repoChipName: { fontSize: 12, fontWeight: '700', color: '#f8fafc' },
  repoChipStack: { fontSize: 10, color: '#64748b', marginTop: 2 },

  docRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#131826', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: '#1e293b', gap: 10 },
  docRowTitle: { fontSize: 13, fontWeight: '700', color: '#f8fafc' },
  docRowSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  docRowLink: { fontSize: 11, color: '#00f2fe', marginTop: 2 },
  uploadBtn: { backgroundColor: 'rgba(0,242,254,0.12)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: 'rgba(0,242,254,0.25)', alignItems: 'center', justifyContent: 'center', minWidth: 80 },
  uploadBtnText: { color: '#00f2fe', fontSize: 11.5, fontWeight: '800' },

  docTagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  docTag: { backgroundColor: '#131826', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5, borderWidth: 1, borderColor: '#1e293b', maxWidth: 180 },
  docTagText: { fontSize: 11, color: '#f1f5f9', fontWeight: '600' },

  notesHint: { backgroundColor: 'rgba(0,242,254,0.06)', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: 'rgba(0,242,254,0.15)' },
  notesHintText: { fontSize: 11, color: '#38bdf8' },

  loadingCard: { backgroundColor: '#0d111b', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(0,242,254,0.12)', alignItems: 'center', paddingVertical: 32, gap: 12 },
  loadingCardText: { color: '#38bdf8', fontSize: 12, fontWeight: '600', textAlign: 'center', maxWidth: 260 },

  resumePreview: { backgroundColor: '#131826', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: '#1e293b', alignItems: 'center' },
  resumePreviewName: { fontSize: 18, fontWeight: '900', color: '#f8fafc' },
  resumePreviewTitle: { fontSize: 13, color: '#94a3b8', marginTop: 2 },
  resumePreviewContact: { fontSize: 11, color: '#64748b', marginTop: 4 },
  resumeSection: { gap: 6 },
  resumeSectionTitle: { fontSize: 10, fontWeight: '900', color: '#64748b', letterSpacing: 0.8 },
  resumeSectionText: { fontSize: 12, color: '#94a3b8', lineHeight: 17 },
  resumeProjectItem: { backgroundColor: '#131826', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#1e293b', gap: 3 },
  resumeProjectName: { fontSize: 13, fontWeight: '700', color: '#f8fafc' },
  resumeProjectStack: { fontSize: 11, color: '#64748b' },
  resumeProjectBullet: { fontSize: 12, color: '#94a3b8' },
  moreText: { fontSize: 11, color: '#475569', textAlign: 'center', marginTop: 4 },
  genActionsRow: { flexDirection: 'row', gap: 10 },

  atsHero: { alignItems: 'center', paddingVertical: 8 },
  atsScoreLabel: { fontSize: 10, fontWeight: '800', color: '#64748b', letterSpacing: 0.5, marginBottom: 4 },
  atsScoreNum: { fontSize: 56, fontWeight: '900', marginBottom: 6 },
  atsScoreBadge: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 8, borderWidth: 1 },
  atsScoreBadgeText: { fontSize: 12, fontWeight: '800' },
  atsSection: { gap: 8 },
  atsSectionTitle: { fontSize: 12, fontWeight: '800', color: '#f8fafc' },
  pillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7, borderWidth: 1 },
  pillText: { fontSize: 11.5, fontWeight: '600' },
  recItem: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  recDot: { color: '#64748b', fontSize: 13, marginTop: 1 },
  recText: { flex: 1, color: '#94a3b8', fontSize: 12, lineHeight: 17 },
  feedbackBox: { backgroundColor: '#131826', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: 'rgba(0,242,254,0.15)' },
  feedbackLabel: { fontSize: 11, fontWeight: '800', color: '#00f2fe', marginBottom: 4 },
  feedbackText: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },

  dimensionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: '#1e293b' },
  dimensionLabel: { fontSize: 12, color: '#94a3b8', fontWeight: '600', flex: 1 },
  dimensionScore: { fontSize: 13, fontWeight: '800' },

  emptyBox: { alignItems: 'center', paddingVertical: 40 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', maxWidth: 280, lineHeight: 17 },
});
