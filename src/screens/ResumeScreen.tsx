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
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getResumeProfile,
  saveResumeProfile,
  analyzeResumeATS,
  buildResume,
  syncResumeGitHub,
} from '../lib/api';

type TabType = 'profile' | 'ats' | 'generate' | 'github';

export default function ResumeScreen() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabType>('profile');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Profile state
  const [profile, setProfile] = useState<any>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLinkedIn, setEditLinkedIn] = useState('');
  const [editSummary, setEditSummary] = useState('');

  // ATS Analyzer
  const [jdInput, setJdInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [atsResult, setAtsResult] = useState<any>(null);

  // Generate Resume
  const [jdGenInput, setJdGenInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genResult, setGenResult] = useState<any>(null);

  // GitHub Sync
  const [githubUsername, setGithubUsername] = useState('');
  const [syncingGithub, setSyncingGithub] = useState(false);

  // ── Load Profile ──
  const loadProfile = useCallback(async (force = false) => {
    try {
      const p = await getResumeProfile('master');
      setProfile(p);
      if (p) {
        setEditName(p.name || '');
        setEditTitle(p.title || '');
        setEditEmail(p.email || '');
        setEditPhone(p.phone || '');
        setEditLinkedIn(p.linkedin || '');
        setEditSummary(p.summary || '');
        setGithubUsername(p.githubUsername || '');
      }
    } catch (e: any) {
      console.error('[ResumeScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile])
  );

  // ── Save Profile ──
  async function handleSaveProfile() {
    setSavingProfile(true);
    try {
      const updated = await saveResumeProfile({
        name: editName.trim(),
        title: editTitle.trim(),
        email: editEmail.trim(),
        phone: editPhone.trim(),
        linkedin: editLinkedIn.trim(),
        summary: editSummary.trim(),
      });
      setProfile(updated);
      Alert.alert('Saved', 'Career profile updated successfully!');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not save profile');
    } finally {
      setSavingProfile(false);
    }
  }

  // ── ATS Analysis ──
  async function handleAnalyzeATS() {
    const jd = jdInput.trim();
    if (!jd) {
      Alert.alert('Missing JD', 'Paste a job description to analyze ATS compatibility.');
      return;
    }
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

  // ── Generate Resume ──
  async function handleGenerateResume() {
    const jd = jdGenInput.trim();
    if (!jd) {
      Alert.alert('Missing JD', 'Paste a job description to tailor the resume for it.');
      return;
    }
    Alert.alert(
      'Generate Resume',
      'Bob AI will craft a tailored ATS-optimized resume for this job. This may take 30-60 seconds.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Generate',
          onPress: async () => {
            setGenerating(true);
            setGenResult(null);
            try {
              const result = await buildResume(jd, { profileId: 'master' });
              setGenResult(result);
            } catch (e: any) {
              Alert.alert('Error', e.message || 'Resume generation failed');
            } finally {
              setGenerating(false);
            }
          },
        },
      ]
    );
  }

  // ── GitHub Sync ──
  async function handleSyncGitHub() {
    const username = githubUsername.trim();
    if (!username) {
      Alert.alert('Missing Username', 'Enter your GitHub username to sync projects.');
      return;
    }
    setSyncingGithub(true);
    try {
      const result = await syncResumeGitHub(username, 'master');
      Alert.alert('Synced', `${result.total || 0} GitHub projects synced to your profile!`);
      await loadProfile();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'GitHub sync failed');
    } finally {
      setSyncingGithub(false);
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
  const atsScoreColor = !atsScore
    ? '#38bdf8'
    : atsScore >= 80
    ? '#10b981'
    : atsScore >= 60
    ? '#f59e0b'
    : '#ef4444';
  const projects = profile?.githubProjects || [];

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadProfile(true); }}
            tintColor="#00f2fe"
          />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Header Banner */}
        <View style={styles.header}>
          <View style={styles.headerIconWrap}>
            <Text style={styles.headerIcon}>📄</Text>
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.headerBadge}>
              <View style={styles.headerPulse} />
              <Text style={styles.headerBadgeText}>AI RESUME ARCHITECT • ONLINE</Text>
            </View>
            <Text style={styles.headerTitle}>Resume Builder</Text>
            <Text style={styles.headerSub}>
              ATS-optimized resumes tailored to job descriptions — powered by Gemini AI.
            </Text>
          </View>
        </View>

        {/* Tab Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabBar}
          contentContainerStyle={styles.tabBarContent}
        >
          {([
            { key: 'profile', label: '👤 Profile' },
            { key: 'ats', label: '🎯 ATS Score' },
            { key: 'generate', label: '✨ Generate' },
            { key: 'github', label: '🐙 GitHub' },
          ] as { key: TabType; label: string }[]).map((tab) => (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabBtn, activeTab === tab.key && styles.tabBtnActive]}
              onPress={() => setActiveTab(tab.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabBtnText, activeTab === tab.key && styles.tabBtnTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ═══════════ TAB: PROFILE ═══════════ */}
        {activeTab === 'profile' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>👤 Career Profile</Text>
              <Text style={styles.cardSub}>Your master profile is used by AI to generate all tailored resumes.</Text>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>FULL NAME</Text>
                <TextInput style={styles.fieldInput} value={editName} onChangeText={setEditName}
                  placeholder="e.g. Nikhil Rawat" placeholderTextColor="#475569" />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>JOB TITLE / TARGET ROLE</Text>
                <TextInput style={styles.fieldInput} value={editTitle} onChangeText={setEditTitle}
                  placeholder="e.g. Full Stack Developer" placeholderTextColor="#475569" />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>EMAIL</Text>
                <TextInput style={styles.fieldInput} value={editEmail} onChangeText={setEditEmail}
                  placeholder="your@email.com" placeholderTextColor="#475569"
                  keyboardType="email-address" autoCapitalize="none" />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>PHONE</Text>
                <TextInput style={styles.fieldInput} value={editPhone} onChangeText={setEditPhone}
                  placeholder="+91 XXXXX XXXXX" placeholderTextColor="#475569" keyboardType="phone-pad" />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>LINKEDIN URL</Text>
                <TextInput style={styles.fieldInput} value={editLinkedIn} onChangeText={setEditLinkedIn}
                  placeholder="linkedin.com/in/your-profile" placeholderTextColor="#475569" autoCapitalize="none" />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>PROFESSIONAL SUMMARY</Text>
                <TextInput
                  style={[styles.fieldInput, styles.fieldInputMulti]}
                  value={editSummary}
                  onChangeText={setEditSummary}
                  placeholder="Brief 2-3 line summary of your expertise, stack, and goals..."
                  placeholderTextColor="#475569"
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />
              </View>

              <TouchableOpacity style={styles.primaryBtn} onPress={handleSaveProfile} disabled={savingProfile} activeOpacity={0.8}>
                {savingProfile ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>💾 Save Profile</Text>}
              </TouchableOpacity>
            </View>

            {projects.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>🚀 GitHub Projects ({projects.length})</Text>
                <Text style={styles.cardSub}>Synced from GitHub. Go to the GitHub tab to update.</Text>
                {projects.slice(0, 5).map((proj: any, i: number) => (
                  <View key={i} style={styles.projectItem}>
                    <Text style={styles.projectName}>{proj.title || proj.name}</Text>
                    {proj.description ? <Text style={styles.projectDesc} numberOfLines={2}>{proj.description}</Text> : null}
                    {(proj.tech || proj.stack || []).length > 0 && (
                      <View style={styles.techRow}>
                        {(proj.tech || proj.stack || []).slice(0, 4).map((t: string, j: number) => (
                          <View key={j} style={styles.techPill}><Text style={styles.techPillText}>{t}</Text></View>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
                {projects.length > 5 && (
                  <Text style={styles.moreText}>+{projects.length - 5} more — see GitHub tab</Text>
                )}
              </View>
            )}
          </View>
        )}

        {/* ═══════════ TAB: ATS SCORE ═══════════ */}
        {activeTab === 'ats' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>🎯 ATS Compatibility Analyzer</Text>
              <Text style={styles.cardSub}>Paste a job description to see how well your profile matches ATS filters.</Text>

              <TextInput
                style={[styles.fieldInput, styles.jdInput]}
                value={jdInput}
                onChangeText={setJdInput}
                placeholder="Paste the full job description here..."
                placeholderTextColor="#475569"
                multiline
                numberOfLines={8}
                textAlignVertical="top"
              />

              <TouchableOpacity style={styles.primaryBtn} onPress={handleAnalyzeATS} disabled={analyzing} activeOpacity={0.8}>
                {analyzing ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>🤖 Analyze ATS Match</Text>}
              </TouchableOpacity>
            </View>

            {analyzing && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="large" color="#00f2fe" />
                <Text style={styles.loadingCardText}>Analyzing compatibility with job requirements...</Text>
              </View>
            )}

            {atsResult && !analyzing && (
              <View style={styles.card}>
                <View style={styles.atsHero}>
                  <Text style={styles.atsScoreLabel}>ATS MATCH SCORE</Text>
                  <Text style={[styles.atsScoreNum, { color: atsScoreColor }]}>
                    {atsScore != null ? `${atsScore}%` : '—'}
                  </Text>
                  <View style={[styles.atsScoreBadge, { backgroundColor: atsScoreColor + '20', borderColor: atsScoreColor + '50' }]}>
                    <Text style={[styles.atsScoreBadgeText, { color: atsScoreColor }]}>
                      {!atsScore ? '...' : atsScore >= 80 ? '✅ Strong Match' : atsScore >= 60 ? '⚠️ Moderate Match' : '❌ Weak Match'}
                    </Text>
                  </View>
                </View>

                {(atsResult.matchedKeywords || []).length > 0 && (
                  <View style={styles.atsSection}>
                    <Text style={styles.atsSectionTitle}>✅ Matched Keywords</Text>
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
                    <Text style={styles.atsSectionTitle}>❌ Missing Keywords</Text>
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
                    <Text style={styles.atsSectionTitle}>💡 Recommendations</Text>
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
                    <Text style={styles.feedbackLabel}>📝 Bob's Take</Text>
                    <Text style={styles.feedbackText}>{atsResult.feedback || atsResult.summary}</Text>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {/* ═══════════ TAB: GENERATE ═══════════ */}
        {activeTab === 'generate' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>✨ AI Resume Generator</Text>
              <Text style={styles.cardSub}>
                Paste a job description and Bob crafts a fully tailored, ATS-optimized resume from your master profile.
              </Text>

              <TextInput
                style={[styles.fieldInput, styles.jdInput]}
                value={jdGenInput}
                onChangeText={setJdGenInput}
                placeholder="Paste the job description here to tailor the resume..."
                placeholderTextColor="#475569"
                multiline
                numberOfLines={8}
                textAlignVertical="top"
              />

              <TouchableOpacity style={styles.primaryBtn} onPress={handleGenerateResume} disabled={generating} activeOpacity={0.8}>
                {generating ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>✨ Generate Resume</Text>}
              </TouchableOpacity>
            </View>

            {generating && (
              <View style={styles.loadingCard}>
                <ActivityIndicator size="large" color="#00f2fe" />
                <Text style={styles.loadingCardText}>
                  Bob is crafting your tailored resume... this takes ~30-60 seconds
                </Text>
              </View>
            )}

            {genResult && !generating && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>✅ Resume Generated</Text>

                {genResult.atsScore != null && (
                  <View style={styles.genScoreRow}>
                    <Text style={styles.genScoreLabel}>Projected ATS Score</Text>
                    <Text style={[styles.genScoreVal, {
                      color: genResult.atsScore >= 80 ? '#10b981' : genResult.atsScore >= 60 ? '#f59e0b' : '#ef4444'
                    }]}>
                      {genResult.atsScore}%
                    </Text>
                  </View>
                )}

                {(genResult.resumeText || genResult.content) && (
                  <View style={styles.resumeBox}>
                    <Text style={styles.resumeBoxLabel}>📄 Resume Content</Text>
                    <ScrollView style={{ maxHeight: 360 }} nestedScrollEnabled>
                      <Text style={styles.resumeText}>{genResult.resumeText || genResult.content}</Text>
                    </ScrollView>
                  </View>
                )}

                {genResult.downloadUrl && (
                  <View style={styles.pdfBox}>
                    <Text style={styles.pdfLabel}>📎 PDF Ready</Text>
                    <Text style={styles.pdfUrl} numberOfLines={2}>{genResult.downloadUrl}</Text>
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.secondaryBtn]}
                  onPress={() => { setGenResult(null); setJdGenInput(''); }}
                >
                  <Text style={styles.secondaryBtnText}>↩ Generate Another</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* ═══════════ TAB: GITHUB ═══════════ */}
        {activeTab === 'github' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>🐙 GitHub Projects Sync</Text>
              <Text style={styles.cardSub}>
                Auto-import your repos to populate the resume with real project experience and tech stacks.
              </Text>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>GITHUB USERNAME</Text>
                <TextInput
                  style={styles.fieldInput}
                  value={githubUsername}
                  onChangeText={setGithubUsername}
                  placeholder="e.g. nikhilrawat-dev"
                  placeholderTextColor="#475569"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              <TouchableOpacity style={styles.primaryBtn} onPress={handleSyncGitHub} disabled={syncingGithub} activeOpacity={0.8}>
                {syncingGithub ? <ActivityIndicator size="small" color="#040508" /> : <Text style={styles.primaryBtnText}>🔄 Sync Projects</Text>}
              </TouchableOpacity>
            </View>

            {projects.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>🚀 Synced Projects ({projects.length})</Text>
                {projects.map((proj: any, i: number) => (
                  <View key={i} style={styles.projectItem}>
                    <View style={styles.projectItemHeader}>
                      <Text style={styles.projectName} numberOfLines={1}>{proj.title || proj.name}</Text>
                      {proj.stars != null && <Text style={styles.projectStars}>⭐ {proj.stars}</Text>}
                    </View>
                    {proj.description ? <Text style={styles.projectDesc} numberOfLines={2}>{proj.description}</Text> : null}
                    {(proj.tech || proj.stack || []).length > 0 && (
                      <View style={styles.techRow}>
                        {(proj.tech || proj.stack || []).slice(0, 5).map((t: string, j: number) => (
                          <View key={j} style={styles.techPill}><Text style={styles.techPillText}>{t}</Text></View>
                        ))}
                      </View>
                    )}
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <Text style={{ fontSize: 36, marginBottom: 10 }}>🐙</Text>
                <Text style={styles.emptyTitle}>No Projects Synced Yet</Text>
                <Text style={styles.emptySub}>Enter your GitHub username above and tap Sync to auto-import your projects.</Text>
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

  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    backgroundColor: '#0d111b',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  headerIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    flexShrink: 0,
  },
  headerIcon: { fontSize: 26 },
  headerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 5,
    alignSelf: 'flex-start',
    marginBottom: 5,
  },
  headerPulse: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#00f2fe' },
  headerBadgeText: { color: '#00f2fe', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  headerTitle: { fontSize: 18, fontWeight: '900', color: '#f8fafc', marginBottom: 2 },
  headerSub: { fontSize: 11.5, color: '#64748b', lineHeight: 16 },

  tabBar: {
    height: 48,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1a2236',
    flexGrow: 0,
    marginBottom: 14,
  },
  tabBarContent: { padding: 4, gap: 6, alignItems: 'center' },
  tabBtn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 9 },
  tabBtnActive: { backgroundColor: '#131826', borderWidth: 1, borderColor: 'rgba(0, 242, 254, 0.3)' },
  tabBtnText: { color: '#64748b', fontSize: 12.5, fontWeight: '700' },
  tabBtnTextActive: { color: '#00f2fe', fontWeight: '900' },

  tabContent: { gap: 12 },

  card: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
    gap: 10,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#f8fafc' },
  cardSub: { fontSize: 11.5, color: '#64748b', lineHeight: 15 },

  fieldGroup: { gap: 5 },
  fieldLabel: { fontSize: 10, fontWeight: '800', color: '#475569', letterSpacing: 0.5 },
  fieldInput: {
    backgroundColor: '#131826',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  fieldInputMulti: { minHeight: 90, paddingTop: 10 },
  jdInput: { minHeight: 140, paddingTop: 12 },

  primaryBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#040508', fontSize: 13, fontWeight: '900' },

  secondaryBtn: {
    backgroundColor: '#131826',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.25)',
  },
  secondaryBtnText: { color: '#00f2fe', fontSize: 13, fontWeight: '800' },

  loadingCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.12)',
    alignItems: 'center',
    paddingVertical: 32,
    gap: 12,
  },
  loadingCardText: { color: '#38bdf8', fontSize: 12, fontWeight: '600', textAlign: 'center', maxWidth: 260 },

  // ATS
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
  feedbackBox: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.15)',
  },
  feedbackLabel: { fontSize: 11, fontWeight: '800', color: '#00f2fe', marginBottom: 4 },
  feedbackText: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },

  // Generate
  genScoreRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  genScoreLabel: { fontSize: 12, fontWeight: '700', color: '#94a3b8' },
  genScoreVal: { fontSize: 24, fontWeight: '900' },
  resumeBox: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 6,
  },
  resumeBoxLabel: { fontSize: 11, fontWeight: '800', color: '#64748b' },
  resumeText: { color: '#f1f5f9', fontSize: 11.5, lineHeight: 18 },
  pdfBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.25)',
    gap: 3,
  },
  pdfLabel: { fontSize: 11, fontWeight: '800', color: '#10b981' },
  pdfUrl: { fontSize: 11, color: '#34d399' },

  // Projects
  projectItem: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  projectItemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  projectName: { fontSize: 13, fontWeight: '700', color: '#f8fafc', flex: 1 },
  projectStars: { fontSize: 11, color: '#f59e0b', fontWeight: '700' },
  projectDesc: { fontSize: 11.5, color: '#64748b', lineHeight: 15 },
  techRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 2 },
  techPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  techPillText: { fontSize: 10, color: '#38bdf8', fontWeight: '600' },
  moreText: { fontSize: 11, color: '#475569', textAlign: 'center', marginTop: 2 },

  // Empty
  emptyBox: { alignItems: 'center', paddingVertical: 40 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 6 },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', maxWidth: 260, lineHeight: 16 },
});
