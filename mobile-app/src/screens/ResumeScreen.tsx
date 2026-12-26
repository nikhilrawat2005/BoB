import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import Svg, { Path, Polyline } from 'react-native-svg';
import {
  auditResumeFile,
  auditResumeText,
  buildAutonomousResume,
  deleteResumeDocument,
  deleteResumeLink,
  getResumeAuditHistory,
  getResumeProfile,
  ResumeAuditHistoryItem,
  ResumeAuditHistoryMeta,
  ResumeAuditReport,
  ResumeBuildResponse,
  ResumeDocumentRecord,
  ResumeGitHubProject,
  ResumeSmartLink,
  resetResumeRepos,
  saveResumeLinks,
  saveResumeProfile,
  syncResumeGitHub,
  toggleResumeRepo,
  uploadResumeDocuments,
} from '../lib/api';
import {
  ResumeAuditReportView,
  ResumeHistoryTimeline,
} from '../components/ResumeAuditReportView';

type TabType = 'vault' | 'build' | 'audit';

function autolabelLink(url: string): string {
  const lower = (url || '').toLowerCase();
  if (lower.includes('leetcode.com')) return 'LeetCode';
  if (lower.includes('codechef.com')) return 'CodeChef';
  if (lower.includes('codeforces.com')) return 'Codeforces';
  if (lower.includes('hackerrank.com')) return 'HackerRank';
  if (lower.includes('geeksforgeeks.org')) return 'GeeksforGeeks';
  if (lower.includes('github.com')) return 'GitHub';
  if (lower.includes('linkedin.com')) return 'LinkedIn';
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const base = host.split('.')[0];
    return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Portfolio';
  } catch {
    return 'Portfolio';
  }
}

function parseUrlsList(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((u) => u.trim())
    .filter((u) => u.length > 4 && u.startsWith('http'));
}

export default function ResumeScreen() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabType>('vault');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Evidence Vault / Setup state
  const [candidateName, setCandidateName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [githubUsername, setGithubUsername] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [linksPasteText, setLinksPasteText] = useState('');
  const [smartLinks, setSmartLinks] = useState<ResumeSmartLink[]>([]);
  const [githubProjects, setGithubProjects] = useState<ResumeGitHubProject[]>([]);
  const [documents, setDocuments] = useState<ResumeDocumentRecord[]>([]);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingLinks, setSavingLinks] = useState(false);
  const [syncingGh, setSyncingGh] = useState(false);
  const [uploadingDocs, setUploadingDocs] = useState(false);

  // Build state
  const [extraBuildDocs, setExtraBuildDocs] = useState<
    { uri: string; name: string; mimeType?: string }[]
  >([]);
  const [building, setBuilding] = useState(false);
  const [buildResult, setBuildResult] = useState<ResumeBuildResponse | null>(null);
  const [sharingPdf, setSharingPdf] = useState(false);

  // Audit & History state
  const [auditingFile, setAuditingFile] = useState(false);
  const [auditReport, setAuditReport] = useState<ResumeAuditReport | null>(null);
  const [auditHistoryMeta, setAuditHistoryMeta] = useState<ResumeAuditHistoryMeta | null>(null);
  const [auditHistory, setAuditHistory] = useState<ResumeAuditHistoryItem[]>([]);
  const [showTextAudit, setShowTextAudit] = useState(false);
  const [rawAuditText, setRawAuditText] = useState('');
  const [auditingText, setAuditingText] = useState(false);
  const [textAuditResult, setTextAuditResult] = useState<{
    deterministicScore: number;
    deterministicIssues: any[];
    positivePoints: any[];
  } | null>(null);

  const applyProfile = useCallback((p: any) => {
    if (!p) return;
    setCandidateName(p.candidateName || '');
    setEmail(p.email || '');
    setPhone(p.phone || '');
    setLocation(p.location || '');
    setGithubUsername(p.githubUsername || '');
    setCustomInstructions(p.customInstructions ?? p.resumeNotes ?? '');
    const links: ResumeSmartLink[] = Array.isArray(p.smartLinks) ? p.smartLinks : [];
    setSmartLinks(links);
    setLinksPasteText(links.map((l) => l.url).filter(Boolean).join('\n'));
    setGithubProjects(Array.isArray(p.githubProjects) ? p.githubProjects : []);
    setDocuments(Array.isArray(p.documents) ? p.documents : []);
  }, []);

  const loadAll = useCallback(async () => {
    try {
      const [profile, history] = await Promise.all([
        getResumeProfile('master'),
        getResumeAuditHistory().catch(() => []),
      ]);
      if (profile) applyProfile(profile);
      setAuditHistory(history || []);
    } catch (err: any) {
      console.error('[ResumeScreen] Load error:', err?.message || err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyProfile]);

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  async function handleSaveProfile() {
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      const updated = await saveResumeProfile(
        {
          candidateName: candidateName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          location: location.trim(),
          githubUsername: githubUsername.trim(),
          customInstructions: customInstructions.trim(),
        },
        'master'
      );
      if (updated) applyProfile(updated);
      Alert.alert('Saved', 'Candidate profile & instructions saved to Firestore.');
    } catch (err: any) {
      Alert.alert('Save Failed', err.message || 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSyncGitHub() {
    const clean = githubUsername.trim();
    if (!clean) {
      Alert.alert('Missing Username', 'Enter a GitHub username first.');
      return;
    }
    setSyncingGh(true);
    try {
      const res = await syncResumeGitHub(clean, 'master');
      setGithubUsername(res.githubUsername || clean);
      setGithubProjects(res.repos || []);
    } catch (err: any) {
      Alert.alert('GitHub Sync Failed', err.message || 'Could not fetch repositories.');
    } finally {
      setSyncingGh(false);
    }
  }

  async function handleToggleRepo(repoName: string, exclude: boolean) {
    try {
      const res = await toggleResumeRepo(repoName, exclude, 'master');
      setGithubProjects(res.githubProjects || []);
    } catch (err: any) {
      Alert.alert('Update Failed', err.message || 'Could not update repository toggle.');
    }
  }

  async function handleResetRepos() {
    try {
      const res = await resetResumeRepos('master');
      setGithubProjects(res.githubProjects || []);
    } catch (err: any) {
      Alert.alert('Restore Failed', err.message || 'Could not restore repositories.');
    }
  }

  async function handleSaveLinks() {
    if (savingLinks) return;
    const urls = parseUrlsList(linksPasteText);
    const linksPayload = urls.map((url) => ({ label: autolabelLink(url), url }));
    setSavingLinks(true);
    try {
      const updated = await saveResumeLinks(linksPayload, 'master');
      setSmartLinks(updated);
      setLinksPasteText(updated.map((l) => l.url).join('\n'));
      Alert.alert('Saved', `${updated.length} smart link(s) saved permanently.`);
    } catch (err: any) {
      Alert.alert('Save Links Failed', err.message || 'Could not save links.');
    } finally {
      setSavingLinks(false);
    }
  }

  async function handleDeleteLink(url: string) {
    Alert.alert('Remove Link', `Remove "${url}" from smart links?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            const updated = await deleteResumeLink(url, 'master');
            setSmartLinks(updated);
            setLinksPasteText(updated.map((l) => l.url).join('\n'));
          } catch (err: any) {
            Alert.alert('Delete Failed', err.message || 'Could not remove link.');
          }
        },
      },
    ]);
  }

  async function handleUploadDocs() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/*',
      ],
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (picked.canceled || !picked.assets?.length) return;

    setUploadingDocs(true);
    try {
      const res = await uploadResumeDocuments(
        picked.assets.map((a) => ({
          uri: a.uri,
          name: a.name,
          mimeType: a.mimeType,
        })),
        'master'
      );
      setDocuments(res.documents || []);
      Alert.alert('Uploaded', `${res.added?.length || picked.assets.length} document(s) added to vault.`);
    } catch (err: any) {
      Alert.alert('Upload Failed', err.message || 'Could not upload documents.');
    } finally {
      setUploadingDocs(false);
    }
  }

  async function handleDeleteDoc(docId: string, title: string) {
    Alert.alert('Delete Document', `Remove "${title}" permanently from Firestore vault?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await deleteResumeDocument(docId, 'master');
            setDocuments(res.documents || []);
          } catch (err: any) {
            Alert.alert('Delete Failed', err.message || 'Could not remove document.');
          }
        },
      },
    ]);
  }

  async function handlePickExtraBuildDocs() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/*',
      ],
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (picked.canceled || !picked.assets?.length) return;
    setExtraBuildDocs(
      picked.assets.map((a) => ({ uri: a.uri, name: a.name, mimeType: a.mimeType }))
    );
  }

  async function handleBuildResume() {
    if (building) return;
    setBuilding(true);
    try {
      const urls = parseUrlsList(linksPasteText);
      const res = await buildAutonomousResume({
        name: candidateName.trim() || undefined,
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        location: location.trim() || undefined,
        githubUsername: githubUsername.trim() || undefined,
        urls: urls.length > 0 ? urls : smartLinks.map((l) => l.url),
        documents: extraBuildDocs.length > 0 ? extraBuildDocs : undefined,
        profileId: 'master',
      });
      setBuildResult(res);
      setExtraBuildDocs([]);
      if (res.report) {
        setAuditReport(res.report);
        setAuditHistoryMeta(res.historyMeta || null);
      }
      if (Array.isArray(res.history)) {
        setAuditHistory(res.history);
      }
      if (extraBuildDocs.length > 0) {
        const refreshedProfile = await getResumeProfile('master').catch(() => null);
        if (refreshedProfile) applyProfile(refreshedProfile);
      }
    } catch (err: any) {
      Alert.alert('Build Failed', err.message || 'Autonomous resume build failed.');
    } finally {
      setBuilding(false);
    }
  }

  async function handleSaveOrSharePdf() {
    if (!buildResult?.pdfBase64 || sharingPdf) return;
    setSharingPdf(true);
    try {
      const safeFilename = (buildResult.filename || 'ATS_Resume.pdf').replace(
        /[^a-zA-Z0-9._-]/g,
        '_'
      );
      const targetFile = new File(Paths.cache, safeFilename);
      targetFile.create({ intermediates: true, overwrite: true });
      targetFile.write(buildResult.pdfBase64, { encoding: 'base64' });

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(targetFile.uri, {
          mimeType: 'application/pdf',
          dialogTitle: `Save or Share ${safeFilename}`,
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('PDF Ready', `Saved to device cache: ${targetFile.uri}`);
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err.message || 'Could not export PDF.');
    } finally {
      setSharingPdf(false);
    }
  }

  async function handlePickAndAuditFile() {
    const picked = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];

    setAuditingFile(true);
    try {
      const res = await auditResumeFile({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
      });
      setAuditReport(res.report);
      setAuditHistoryMeta(res.historyMeta || null);
      if (Array.isArray(res.history)) {
        setAuditHistory(res.history);
      } else {
        const h = await getResumeAuditHistory().catch(() => []);
        setAuditHistory(h);
      }
    } catch (err: any) {
      Alert.alert('Audit Failed', err.message || 'Could not analyze resume file.');
    } finally {
      setAuditingFile(false);
    }
  }

  async function handleAuditRawText() {
    const text = rawAuditText.trim();
    if (!text || auditingText) return;
    setAuditingText(true);
    try {
      const res = await auditResumeText({ text, filename: 'pasted_resume.txt', pageCount: 1 });
      setTextAuditResult(res);
    } catch (err: any) {
      Alert.alert('Text Check Failed', err.message || 'Could not analyze pasted text.');
    } finally {
      setAuditingText(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Loading Resume Studio...</Text>
      </View>
    );
  }

  const includedReposCount = githubProjects.filter((r) => !r.isExcluded).length;
  const spec = buildResult?.resumeSpec;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: insets.bottom + 36,
            paddingLeft: insets.left + 14,
            paddingRight: insets.right + 14,
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadAll();
            }}
            tintColor="#00f2fe"
          />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={styles.headerCard}>
          <View style={styles.headerIconBox}>
            <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="#00f2fe" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <Polyline points="14 2 14 8 20 8" />
            </Svg>
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.statusBadge}>
              <View style={styles.statusDot} />
              <Text style={styles.statusBadgeText}>1-PAGE ATS BUILDER & AUDITOR</Text>
            </View>
            <Text style={styles.headerTitle}>Resume Studio</Text>
            <Text style={styles.headerSub}>
              Firestore Evidence Vault · Verified 1-Page PDF · 6-Category ATS Audit
            </Text>
          </View>
        </View>

        {/* Tabs */}
        <View style={styles.tabBar}>
          {(
            [
              { key: 'vault', label: 'Evidence Vault' },
              { key: 'build', label: 'Build 1-Page PDF' },
              { key: 'audit', label: 'Audit & History' },
            ] as { key: TabType; label: string }[]
          ).map((t) => {
            const active = activeTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                onPress={() => setActiveTab(t.key)}
                activeOpacity={0.85}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ══════ TAB 1: EVIDENCE VAULT / SETUP ══════ */}
        {activeTab === 'vault' && (
          <View style={styles.sectionStack}>
            {/* Candidate Identity & Notes */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Candidate Profile & Notes</Text>
              <Text style={styles.cardSub}>
                Synced with Firestore. Used automatically whenever building your 1-page ATS resume.
              </Text>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>FULL NAME</Text>
                <TextInput
                  style={styles.input}
                  value={candidateName}
                  onChangeText={setCandidateName}
                  placeholder="Nikhil Rawat"
                  placeholderTextColor="#475569"
                />
              </View>

              <View style={styles.twoCol}>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>EMAIL</Text>
                  <TextInput
                    style={styles.input}
                    value={email}
                    onChangeText={setEmail}
                    placeholder="email@domain.com"
                    placeholderTextColor="#475569"
                    autoCapitalize="none"
                    keyboardType="email-address"
                  />
                </View>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>PHONE</Text>
                  <TextInput
                    style={styles.input}
                    value={phone}
                    onChangeText={setPhone}
                    placeholder="+91-..."
                    placeholderTextColor="#475569"
                    keyboardType="phone-pad"
                  />
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>LOCATION</Text>
                <TextInput
                  style={styles.input}
                  value={location}
                  onChangeText={setLocation}
                  placeholder="Ghaziabad, India"
                  placeholderTextColor="#475569"
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>CUSTOM RESUME INSTRUCTIONS</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={customInstructions}
                  onChangeText={setCustomInstructions}
                  placeholder="Optional custom instructions or project highlights..."
                  placeholderTextColor="#475569"
                  multiline
                  textAlignVertical="top"
                />
              </View>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleSaveProfile}
                disabled={savingProfile}
                activeOpacity={0.85}
              >
                {savingProfile ? (
                  <ActivityIndicator size="small" color="#040508" />
                ) : (
                  <Text style={styles.primaryBtnText}>Save Profile & Notes</Text>
                )}
              </TouchableOpacity>
            </View>

            {/* GitHub Repositories Curation */}
            <View style={styles.card}>
              <View style={styles.cardRowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>GitHub Repositories</Text>
                  <Text style={styles.cardSub}>
                    {githubProjects.length > 0
                      ? `${includedReposCount} / ${githubProjects.length} included · tap a repo chip to exclude/include`
                      : 'Fetch your public GitHub repositories to curate projects.'}
                  </Text>
                </View>
                {githubProjects.length > 0 && (
                  <TouchableOpacity onPress={handleResetRepos}>
                    <Text style={styles.linkAction}>Restore All</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.inlineRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={githubUsername}
                  onChangeText={setGithubUsername}
                  placeholder="GitHub username"
                  placeholderTextColor="#475569"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <TouchableOpacity
                  style={styles.microBtn}
                  onPress={handleSyncGitHub}
                  disabled={syncingGh}
                  activeOpacity={0.85}
                >
                  {syncingGh ? (
                    <ActivityIndicator size="small" color="#00f2fe" />
                  ) : (
                    <Text style={styles.microBtnText}>Fetch Repos</Text>
                  )}
                </TouchableOpacity>
              </View>

              {githubProjects.length > 0 && (
                <View style={styles.chipsGrid}>
                  {githubProjects.map((r, idx) => {
                    const isEx = Boolean(r.isExcluded);
                    const repoName = r.name || 'repo';
                    return (
                      <TouchableOpacity
                        key={`${repoName}_${idx}`}
                        style={[styles.repoChip, isEx && styles.repoChipExcluded]}
                        onPress={() => handleToggleRepo(repoName, !isEx)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.repoChipName,
                            isEx && styles.repoChipNameExcluded,
                          ]}
                          numberOfLines={1}
                        >
                          {repoName}
                        </Text>
                        {!!r.stars && <Text style={styles.repoStars}>★{r.stars}</Text>}
                        <Text style={{ color: isEx ? '#10b981' : '#f43f5e', fontWeight: '900', fontSize: 12 }}>
                          {isEx ? '+' : '✕'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Smart Links */}
            <View style={styles.card}>
              <View style={styles.cardRowBetween}>
                <Text style={styles.cardTitle}>Coding & Portfolio Links</Text>
                <TouchableOpacity
                  style={styles.microBtn}
                  onPress={handleSaveLinks}
                  disabled={savingLinks}
                >
                  {savingLinks ? (
                    <ActivityIndicator size="small" color="#00f2fe" />
                  ) : (
                    <Text style={styles.microBtnText}>Save Links</Text>
                  )}
                </TouchableOpacity>
              </View>
              <Text style={styles.cardSub}>
                One URL per line (LinkedIn, LeetCode, CodeChef, Codeforces, Portfolio).
              </Text>

              <TextInput
                style={[styles.input, styles.textArea]}
                value={linksPasteText}
                onChangeText={setLinksPasteText}
                placeholder={"https://linkedin.com/in/...\nhttps://leetcode.com/u/..."}
                placeholderTextColor="#475569"
                multiline
                autoCapitalize="none"
                textAlignVertical="top"
              />

              {smartLinks.length > 0 && (
                <View style={styles.chipsGrid}>
                  {smartLinks.map((lnk, idx) => (
                    <View key={`${lnk.url}_${idx}`} style={styles.linkChip}>
                      <TouchableOpacity
                        onPress={() => Linking.openURL(lnk.url).catch(() => {})}
                      >
                        <Text style={styles.linkChipLabel}>{lnk.label || 'Link'}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleDeleteLink(lnk.url)}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Text style={styles.linkChipDel}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Persistent Documents Vault */}
            <View style={styles.card}>
              <View style={styles.cardRowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>Documents Vault ({documents.length})</Text>
                  <Text style={styles.cardSub}>
                    Upload marksheets, certificates & resumes (.pdf, .docx, images). Stored in Firestore.
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.microBtn}
                  onPress={handleUploadDocs}
                  disabled={uploadingDocs}
                >
                  {uploadingDocs ? (
                    <ActivityIndicator size="small" color="#00f2fe" />
                  ) : (
                    <Text style={styles.microBtnText}>+ Upload Doc(s)</Text>
                  )}
                </TouchableOpacity>
              </View>

              {documents.length === 0 ? (
                <Text style={styles.emptyMuted}>
                  No documents in vault yet. Tap "+ Upload Doc(s)" to add turn-by-turn.
                </Text>
              ) : (
                <View style={{ gap: 8 }}>
                  {documents.map((d, idx) => {
                    const docId = d.id || d.originalName;
                    const title = d.title || d.originalName || 'Document';
                    const sizeStr = d.sizeBytes ? `${Math.round(d.sizeBytes / 1024)} KB` : '';
                    const dateStr = d.createdAt
                      ? new Date(d.createdAt).toLocaleDateString()
                      : '';
                    return (
                      <View key={`${docId}_${idx}`} style={styles.docRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.docTitle} numberOfLines={1}>
                            {title}
                          </Text>
                          <Text style={styles.docMeta} numberOfLines={1}>
                            {d.docType || 'OTHER'}
                            {sizeStr ? ` · ${sizeStr}` : ''}
                            {dateStr ? ` · ${dateStr}` : ''}
                          </Text>
                        </View>
                        {!!d.url && (
                          <TouchableOpacity
                            style={styles.docViewBtn}
                            onPress={() => Linking.openURL(d.url!).catch(() => {})}
                          >
                            <Text style={styles.docViewText}>View</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.docDelBtn}
                          onPress={() => handleDeleteDoc(docId, title)}
                        >
                          <Text style={styles.docDelText}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          </View>
        )}

        {/* ══════ TAB 2: BUILD 1-PAGE ATS RESUME ══════ */}
        {activeTab === 'build' && (
          <View style={styles.sectionStack}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Autonomous 1-Page ATS Builder</Text>
              <Text style={styles.cardSub}>
                Synthesizes your Firestore Evidence Vault ({includedReposCount} active repos ·{' '}
                {smartLinks.length} links · {documents.length} vault docs) into a verified single-page PDF.
              </Text>

              <View style={styles.evidenceSummaryBox}>
                <Text style={styles.evidenceLine}>
                  Candidate: <Text style={styles.evidenceVal}>{candidateName || 'Nikhil Rawat'}</Text>
                </Text>
                <Text style={styles.evidenceLine}>
                  GitHub: <Text style={styles.evidenceVal}>@{githubUsername || 'nikhilrawat2005'}</Text>
                </Text>
                <Text style={styles.evidenceLine}>
                  Optional Extra Docs: <Text style={styles.evidenceVal}>{extraBuildDocs.length} attached</Text>
                </Text>
              </View>

              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={handlePickExtraBuildDocs}
                activeOpacity={0.8}
              >
                <Text style={styles.secondaryBtnText}>
                  {extraBuildDocs.length > 0
                    ? `${extraBuildDocs.length} Extra Doc(s) Attached — Tap to Replace`
                    : '+ Attach Extra Document(s) for This Build (Optional)'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleBuildResume}
                disabled={building}
                activeOpacity={0.85}
              >
                {building ? (
                  <ActivityIndicator size="small" color="#040508" />
                ) : (
                  <Text style={styles.primaryBtnText}>Generate & Verify 1-Page ATS PDF</Text>
                )}
              </TouchableOpacity>
            </View>

            {building && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="large" color="#00f2fe" />
                <Text style={styles.loadingCardText}>
                  Ingesting GitHub repos, verifying marksheets & certs, compiling strict 1-page PDF...
                </Text>
              </View>
            )}

            {buildResult && !building && (
              <View style={styles.card}>
                <View style={styles.buildHeroRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.buildHeroTitle}>
                      1-Page ATS Resume Ready ({buildResult.report?.overallAtsScore ?? 0}/100)
                    </Text>
                    <Text style={styles.buildHeroSub}>
                      {buildResult.report?.performanceTier || 'Verified'} · {buildResult.filename}
                    </Text>
                    {typeof buildResult.historyMeta?.scoreDelta === 'number' &&
                      buildResult.historyMeta.scoreDelta !== 0 && (
                        <Text
                          style={[
                            styles.buildDeltaText,
                            {
                              color:
                                buildResult.historyMeta.scoreDelta > 0 ? '#10b981' : '#f43f5e',
                            },
                          ]}
                        >
                          {buildResult.historyMeta.scoreDelta > 0
                            ? `▲ +${buildResult.historyMeta.scoreDelta}`
                            : `▼ ${buildResult.historyMeta.scoreDelta}`}{' '}
                          pts since last audit
                        </Text>
                      )}
                  </View>
                </View>

                <View style={styles.buildActionsRow}>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
                    onPress={handleSaveOrSharePdf}
                    disabled={sharingPdf}
                    activeOpacity={0.85}
                  >
                    {sharingPdf ? (
                      <ActivityIndicator size="small" color="#040508" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Save / Share PDF</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.secondaryBtn, { flex: 1, marginTop: 0 }]}
                    onPress={() => setActiveTab('audit')}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.secondaryBtnText}>View Deep Audit</Text>
                  </TouchableOpacity>
                </View>

                {/* Resume Spec Preview */}
                {spec && (
                  <View style={styles.specWrap}>
                    <View style={styles.specHeaderBox}>
                      <Text style={styles.specName}>{spec.name}</Text>
                      {!!spec.contact && (
                        <Text style={styles.specContact}>
                          {[spec.contact.email, spec.contact.phone, spec.contact.location]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      )}
                    </View>

                    {!!spec.summary && (
                      <View style={styles.specSection}>
                        <Text style={styles.specLabel}>SUMMARY</Text>
                        <Text style={styles.specBody}>{spec.summary}</Text>
                      </View>
                    )}

                    {Array.isArray(spec.projects) && spec.projects.length > 0 && (
                      <View style={styles.specSection}>
                        <Text style={styles.specLabel}>
                          SELECTED PROJECTS ({spec.projects.length})
                        </Text>
                        {spec.projects.map((p: any, i: number) => (
                          <View key={i} style={styles.specProjectCard}>
                            <View style={styles.cardRowBetween}>
                              <Text style={styles.specProjectTitle}>{p.title}</Text>
                              {!!p.timeline && (
                                <Text style={styles.specProjectTime}>{p.timeline}</Text>
                              )}
                            </View>
                            {Array.isArray(p.techStack) && p.techStack.length > 0 && (
                              <Text style={styles.specStack}>{p.techStack.join(' · ')}</Text>
                            )}
                            {Array.isArray(p.bullets) &&
                              p.bullets.map((b: string, bi: number) => (
                                <Text key={bi} style={styles.specBullet}>
                                  • {b}
                                </Text>
                              ))}
                          </View>
                        ))}
                      </View>
                    )}

                    {Array.isArray(spec.certifications) && spec.certifications.length > 0 && (
                      <View style={styles.specSection}>
                        <Text style={styles.specLabel}>CERTIFICATIONS</Text>
                        {spec.certifications.map((c: any, ci: number) => (
                          <Text key={ci} style={styles.specBody}>
                            • {c.title}
                            {c.issuer ? ` — ${c.issuer}` : ''}
                            {c.date ? ` (${c.date})` : ''}
                          </Text>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {/* ══════ TAB 3: AUDIT & HISTORY ══════ */}
        {activeTab === 'audit' && (
          <View style={styles.sectionStack}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Institutional ATS Auditor</Text>
              <Text style={styles.cardSub}>
                Upload any .pdf or .docx resume for deep 6-category scoring, red-flag diagnostics, Google X-Y-Z rewrites, and keyword analysis.
              </Text>

              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handlePickAndAuditFile}
                disabled={auditingFile}
                activeOpacity={0.85}
              >
                {auditingFile ? (
                  <ActivityIndicator size="small" color="#040508" />
                ) : (
                  <Text style={styles.primaryBtnText}>Choose PDF / DOCX & Audit</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.toggleTextAudit}
                onPress={() => setShowTextAudit((v) => !v)}
              >
                <Text style={styles.linkAction}>
                  {showTextAudit ? 'Hide Quick Text Check ▴' : 'Or Check Pasted Resume Text ▾'}
                </Text>
              </TouchableOpacity>

              {showTextAudit && (
                <View style={{ gap: 8 }}>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    value={rawAuditText}
                    onChangeText={setRawAuditText}
                    placeholder="Paste plain resume text to run deterministic rule check..."
                    placeholderTextColor="#475569"
                    multiline
                    textAlignVertical="top"
                  />
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={handleAuditRawText}
                    disabled={auditingText || !rawAuditText.trim()}
                  >
                    {auditingText ? (
                      <ActivityIndicator size="small" color="#00f2fe" />
                    ) : (
                      <Text style={styles.secondaryBtnText}>Run Deterministic Text Check</Text>
                    )}
                  </TouchableOpacity>

                  {textAuditResult && (
                    <View style={styles.textCheckBox}>
                      <Text style={styles.textCheckScore}>
                        Deterministic Score: {textAuditResult.deterministicScore}/100
                      </Text>
                      {(textAuditResult.deterministicIssues || []).map((iss: any, idx: number) => (
                        <Text key={idx} style={styles.textCheckIssue}>
                          • [{iss.section || 'Rule'}] {iss.detail || iss.gap_message}
                        </Text>
                      ))}
                    </View>
                  )}
                </View>
              )}
            </View>

            {auditingFile && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="large" color="#00f2fe" />
                <Text style={styles.loadingCardText}>
                  Extracting layout & auditing across 6 institutional categories...
                </Text>
              </View>
            )}

            {auditReport && !auditingFile && (
              <ResumeAuditReportView report={auditReport} historyMeta={auditHistoryMeta} />
            )}

            <ResumeHistoryTimeline history={auditHistory} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  content: { paddingTop: 14, gap: 12 },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#040508',
  },
  loadingText: { color: '#38bdf8', marginTop: 12, fontSize: 13, fontWeight: '600' },

  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  headerIconBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 242, 254, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginBottom: 4,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#00f2fe' },
  statusBadgeText: { color: '#00f2fe', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.4 },
  headerTitle: { color: '#f8fafc', fontSize: 17, fontWeight: '900' },
  headerSub: { color: '#64748b', fontSize: 11.5, marginTop: 2 },

  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#0d111b',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: '#1a2236',
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 9,
    alignItems: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.35)',
  },
  tabText: { color: '#64748b', fontSize: 11.5, fontWeight: '700' },
  tabTextActive: { color: '#00f2fe', fontWeight: '900' },

  sectionStack: { gap: 12 },
  card: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.14)',
    gap: 10,
  },
  cardRowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: { color: '#f8fafc', fontSize: 14, fontWeight: '800' },
  cardSub: { color: '#64748b', fontSize: 11.5, lineHeight: 16 },
  linkAction: { color: '#38bdf8', fontSize: 12, fontWeight: '700' },

  fieldGroup: { gap: 4 },
  fieldLabel: { color: '#64748b', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  twoCol: { flexDirection: 'row', gap: 8 },
  inlineRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    backgroundColor: '#131826',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    color: '#f8fafc',
    fontSize: 13,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  textArea: { minHeight: 90, paddingTop: 9 },

  primaryBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 11,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  primaryBtnText: { color: '#040508', fontSize: 13, fontWeight: '900' },
  secondaryBtn: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.28)',
    borderRadius: 11,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: '#00f2fe', fontSize: 12.5, fontWeight: '800' },
  microBtn: {
    backgroundColor: 'rgba(0, 242, 254, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  microBtnText: { color: '#00f2fe', fontSize: 11.5, fontWeight: '800' },

  chipsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  repoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.32)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: '100%',
  },
  repoChipExcluded: {
    opacity: 0.5,
    borderColor: '#1e293b',
  },
  repoChipName: { color: '#f8fafc', fontSize: 12, fontWeight: '700', maxWidth: 180 },
  repoChipNameExcluded: { textDecorationLine: 'line-through', color: '#94a3b8' },
  repoStars: { color: '#f59e0b', fontSize: 11, fontWeight: '700' },

  linkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.28)',
    borderRadius: 14,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  linkChipLabel: { color: '#38bdf8', fontSize: 12, fontWeight: '700' },
  linkChipDel: { color: '#f43f5e', fontSize: 12, fontWeight: '900' },

  emptyMuted: { color: '#64748b', fontSize: 12, lineHeight: 17 },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  docTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '700' },
  docMeta: { color: '#64748b', fontSize: 11, marginTop: 2 },
  docViewBtn: {
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  docViewText: { color: '#38bdf8', fontSize: 11.5, fontWeight: '700' },
  docDelBtn: {
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  docDelText: { color: '#f43f5e', fontSize: 11.5, fontWeight: '700' },

  evidenceSummaryBox: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  evidenceLine: { color: '#94a3b8', fontSize: 12 },
  evidenceVal: { color: '#f8fafc', fontWeight: '700' },

  loadingCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.2)',
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 12,
  },
  loadingCardText: { color: '#38bdf8', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },

  buildHeroRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  buildHeroTitle: { color: '#10b981', fontSize: 15, fontWeight: '900' },
  buildHeroSub: { color: '#94a3b8', fontSize: 12, marginTop: 2 },
  buildDeltaText: { fontSize: 11.5, fontWeight: '800', marginTop: 4 },
  buildActionsRow: { flexDirection: 'row', gap: 8 },

  specWrap: {
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    paddingTop: 12,
    gap: 12,
  },
  specHeaderBox: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
    gap: 4,
  },
  specName: { color: '#f8fafc', fontSize: 17, fontWeight: '900' },
  specContact: { color: '#94a3b8', fontSize: 11.5, textAlign: 'center' },
  specSection: { gap: 6 },
  specLabel: { color: '#38bdf8', fontSize: 10.5, fontWeight: '900', letterSpacing: 0.7 },
  specBody: { color: '#cbd5e1', fontSize: 12.5, lineHeight: 18 },
  specProjectCard: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  specProjectTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '800', flex: 1 },
  specProjectTime: { color: '#64748b', fontSize: 11 },
  specStack: { color: '#38bdf8', fontSize: 11, fontWeight: '700' },
  specBullet: { color: '#cbd5e1', fontSize: 12, lineHeight: 17 },

  toggleTextAudit: { alignSelf: 'flex-start', paddingVertical: 2 },
  textCheckBox: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 5,
  },
  textCheckScore: { color: '#00f2fe', fontSize: 13, fontWeight: '900' },
  textCheckIssue: { color: '#fca5a5', fontSize: 12, lineHeight: 17 },
});
