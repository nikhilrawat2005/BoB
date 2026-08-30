import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  listSeoSites,
  createSeoAudit,
  reAuditSeoSite,
  deleteSeoSite,
  generateSeoActionPlan,
  SeoSite,
  SeoIssue,
} from '../lib/api';

export default function SeoScreen() {
  const insets = useSafeAreaInsets();
  const [sites, setSites] = useState<SeoSite[]>([]);
  const [selectedSite, setSelectedSite] = useState<SeoSite | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [auditing, setAuditing] = useState(false);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterSeverity, setFilterSeverity] = useState<'ALL' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');

  const loadData = useCallback(async () => {
    try {
      const data = await listSeoSites();
      setSites(data);
      if (data.length > 0 && !selectedSite) {
        setSelectedSite(data[0]);
      } else if (selectedSite) {
        const updated = data.find((s) => s.id === selectedSite.id);
        if (updated) setSelectedSite(updated);
      }
    } catch (e: any) {
      console.error('[SeoScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedSite]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  async function handleAudit() {
    let url = urlInput.trim();
    if (!url) {
      Alert.alert('Error', 'Please enter a valid website URL');
      return;
    }
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    setAuditing(true);
    try {
      const site = await createSeoAudit(url);
      setUrlInput('');
      setSites((prev) => [site, ...prev.filter((s) => s.id !== site.id)]);
      setSelectedSite(site);
    } catch (e: any) {
      Alert.alert('Audit Failed', e.message || 'Could not audit website');
    } finally {
      setAuditing(false);
    }
  }

  async function handleReAudit(siteId: string) {
    setAuditing(true);
    try {
      const updated = await reAuditSeoSite(siteId);
      setSites((prev) => prev.map((s) => (s.id === siteId ? updated : s)));
      setSelectedSite(updated);
    } catch (e: any) {
      Alert.alert('Re-Audit Failed', e.message || 'Could not re-audit');
    } finally {
      setAuditing(false);
    }
  }

  async function handleDelete(siteId: string) {
    Alert.alert('Delete Site', 'Remove this site from your SEO studio?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteSeoSite(siteId);
            setSites((prev) => prev.filter((s) => s.id !== siteId));
            if (selectedSite?.id === siteId) {
              const remaining = sites.filter((s) => s.id !== siteId);
              setSelectedSite(remaining.length > 0 ? remaining[0] : null);
            }
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Could not delete site');
          }
        },
      },
    ]);
  }

  async function handleActionPlan() {
    if (!selectedSite) return;
    setGeneratingPlan(true);
    try {
      const { plan } = await generateSeoActionPlan(selectedSite.id, true);
      const updated = { ...selectedSite, actionPlan: plan };
      setSelectedSite(updated);
      setSites((prev) => prev.map((s) => (s.id === selectedSite.id ? updated : s)));
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not generate action plan');
    } finally {
      setGeneratingPlan(false);
    }
  }

  if (loading && !sites.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#fff" />
        <Text style={styles.loadingText}>Loading SEO Studio...</Text>
      </View>
    );
  }

  const audit = selectedSite?.audit;
  const score = audit?.score ?? 0;
  const scoreColor = score >= 80 ? '#4ade80' : score >= 60 ? '#facc15' : '#f87171';
  const signals = audit?.signals;
  const allIssues: SeoIssue[] = audit?.issues || [];

  const filteredIssues = allIssues.filter((i) => {
    if (filterSeverity === 'ALL') return true;
    return i.severity?.toUpperCase() === filterSeverity;
  });

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{
        paddingTop: 16,
        paddingBottom: insets.bottom + 40,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadData();
          }}
          tintColor="#fff"
        />
      }
    >
      {/* 1. URL Audit Input Card */}
      <View style={styles.inputCard}>
        <Text style={styles.inputCardTitle}>🔍 Website SEO Audit & Diagnostics</Text>
        <Text style={styles.inputCardSub}>
          Crawls 50 internal pages, checks live TTFB, Next-Gen WebP images, H1 NLP & Schema Rich Snippets.
        </Text>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.urlInput}
            placeholder="e.g. thefalcontour.com"
            placeholderTextColor="#666"
            value={urlInput}
            onChangeText={setUrlInput}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          <TouchableOpacity
            style={[styles.auditBtn, auditing && { opacity: 0.7 }]}
            onPress={handleAudit}
            disabled={auditing}
            activeOpacity={0.8}
          >
            {auditing ? (
              <ActivityIndicator color="#000" size="small" />
            ) : (
              <Text style={styles.auditBtnText}>Audit 🚀</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. Audited Sites Horizontal Switcher */}
      {sites.length > 0 && (
        <View style={styles.sitesSwitcherWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sitesScroll}>
            {sites.map((s) => {
              const isSelected = selectedSite?.id === s.id;
              const sScore = s.audit?.score ?? 0;
              const sColor = sScore >= 80 ? '#4ade80' : sScore >= 60 ? '#facc15' : '#f87171';
              return (
                <TouchableOpacity
                  key={s.id}
                  style={[styles.siteTab, isSelected && styles.siteTabSelected]}
                  onPress={() => setSelectedSite(s)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.siteDomain, isSelected && { color: '#fff' }]} numberOfLines={1}>
                    {s.domain || s.url}
                  </Text>
                  <View style={[styles.miniScoreBadge, { backgroundColor: `${sColor}20` }]}>
                    <Text style={[styles.miniScoreText, { color: sColor }]}>{sScore}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* 3. Selected Site SEO Report */}
      {selectedSite ? (
        <View style={styles.reportContainer}>
          {/* Site Title & Actions */}
          <View style={styles.siteHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.siteHeading} numberOfLines={1}>
                {selectedSite.domain || selectedSite.url}
              </Text>
              <Text style={styles.siteSubUrl} numberOfLines={1}>
                {selectedSite.url}
              </Text>
            </View>
            <View style={styles.siteActionButtons}>
              <TouchableOpacity
                style={styles.reAuditBtn}
                onPress={() => handleReAudit(selectedSite.id)}
                disabled={auditing}
              >
                <Text style={styles.reAuditBtnText}>🔄 Re-Audit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.deleteSiteBtn}
                onPress={() => handleDelete(selectedSite.id)}
              >
                <Text style={styles.deleteSiteBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Overall Health Score Card */}
          <View style={styles.scoreHeroCard}>
            <View style={styles.scoreHeroLeft}>
              <Text style={styles.scoreHeroLabel}>HEALTH SCORE</Text>
              <View style={styles.scoreNumberRow}>
                <Text style={[styles.scoreHeroNumber, { color: scoreColor }]}>{score}</Text>
                <Text style={styles.scoreHeroMax}>/ 100</Text>
              </View>
              <Text style={styles.scoreHeroNote}>
                {score >= 80 ? '🟢 Production Grade' : score >= 60 ? '🟡 Needs Optimization' : '🔴 Action Required'}
              </Text>
            </View>

            {/* 4 Pillars Breakdown */}
            <View style={styles.pillarsGrid}>
              <View style={styles.pillarItem}>
                <Text style={styles.pillarVal}>{audit?.breakdown?.technical ?? 0}%</Text>
                <Text style={styles.pillarLbl}>Technical</Text>
              </View>
              <View style={styles.pillarItem}>
                <Text style={styles.pillarVal}>{audit?.breakdown?.onpage ?? 0}%</Text>
                <Text style={styles.pillarLbl}>On-Page</Text>
              </View>
              <View style={styles.pillarItem}>
                <Text style={styles.pillarVal}>{audit?.breakdown?.content ?? 0}%</Text>
                <Text style={styles.pillarLbl}>Content</Text>
              </View>
              <View style={styles.pillarItem}>
                <Text style={styles.pillarVal}>{audit?.breakdown?.links ?? 0}%</Text>
                <Text style={styles.pillarLbl}>Links</Text>
              </View>
            </View>
          </View>

          {/* 4. Technical Signals Bar */}
          {signals && (
            <View style={styles.signalsCard}>
              <Text style={styles.sectionHeading}>🌐 Live Technical Signals</Text>
              <View style={styles.signalsGrid}>
                <View style={styles.signalPill}>
                  <Text style={styles.signalVal}>{signals.ttfbMs ? `${signals.ttfbMs} ms` : '—'}</Text>
                  <Text style={styles.signalLbl}>Server TTFB</Text>
                </View>
                <View style={styles.signalPill}>
                  <Text style={styles.signalVal}>
                    {signals.htmlBytes ? `${(signals.htmlBytes / 1024).toFixed(0)} KB` : '—'}
                  </Text>
                  <Text style={styles.signalLbl}>Page Size</Text>
                </View>
                <View style={styles.signalPill}>
                  <Text style={[styles.signalVal, { color: (signals.nextGenCoverage ?? 0) < 30 ? '#f87171' : '#4ade80' }]}>
                    {signals.nextGenCoverage ?? 0}%
                  </Text>
                  <Text style={styles.signalLbl}>WebP/AVIF</Text>
                </View>
                <View style={styles.signalPill}>
                  <Text style={[styles.signalVal, { color: signals.h1TypoFound ? '#f87171' : '#4ade80' }]}>
                    {signals.h1TypoFound ? 'Defect ❌' : 'Clean ✅'}
                  </Text>
                  <Text style={styles.signalLbl}>H1 NLP</Text>
                </View>
                <View style={styles.signalPill}>
                  <Text style={[styles.signalVal, { color: signals.faqOpportunity ? '#facc15' : '#4ade80' }]}>
                    {signals.faqOpportunity ? 'Missing' : 'Set'}
                  </Text>
                  <Text style={styles.signalLbl}>FAQ Schema</Text>
                </View>
                <View style={styles.signalPill}>
                  <Text style={[styles.signalVal, { color: signals.hsts ? '#4ade80' : '#f87171' }]}>
                    {signals.hsts ? 'Active ✅' : 'Missing'}
                  </Text>
                  <Text style={styles.signalLbl}>HSTS SSL</Text>
                </View>
              </View>
            </View>
          )}

          {/* 5. AI Action Plan Section */}
          <View style={styles.actionPlanCard}>
            <View style={styles.actionPlanHeader}>
              <Text style={styles.sectionHeading}>🤖 Level-4 AI Action Plan</Text>
              <TouchableOpacity
                style={styles.planGenBtn}
                onPress={handleActionPlan}
                disabled={generatingPlan}
              >
                {generatingPlan ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.planGenBtnText}>
                    {selectedSite.actionPlan ? 'Regenerate ⚡' : 'Generate Plan ⚡'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
            {selectedSite.actionPlan ? (
              <View style={styles.planContentBox}>
                <Text style={styles.planText}>{selectedSite.actionPlan}</Text>
              </View>
            ) : (
              <Text style={styles.planEmptyText}>
                Tap "Generate Plan" to get an enterprise-grade fix roadmap powered by Gemini.
              </Text>
            )}
          </View>

          {/* 6. Actionable Issues List */}
          <View style={styles.issuesCard}>
            <View style={styles.issuesHeaderRow}>
              <Text style={styles.sectionHeading}>❌ Actionable Issues ({allIssues.length})</Text>
            </View>

            {/* Severity Filter Tabs */}
            <View style={styles.filterRow}>
              {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((sev) => (
                <TouchableOpacity
                  key={sev}
                  style={[styles.filterChip, filterSeverity === sev && styles.filterChipActive]}
                  onPress={() => setFilterSeverity(sev)}
                >
                  <Text style={[styles.filterChipText, filterSeverity === sev && styles.filterChipTextActive]}>
                    {sev}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ marginTop: 10 }}>
              {filteredIssues.map((issue, idx) => {
                const s = issue.severity?.toUpperCase();
                const bColor =
                  s === 'CRITICAL' || s === 'HIGH'
                    ? '#f87171'
                    : s === 'MEDIUM'
                    ? '#facc15'
                    : '#60a5fa';
                return (
                  <View key={idx} style={styles.issueItem}>
                    <View style={styles.issueTop}>
                      <View style={[styles.severityBadge, { backgroundColor: `${bColor}20` }]}>
                        <Text style={[styles.severityText, { color: bColor }]}>{s}</Text>
                      </View>
                      <Text style={styles.issueCategory}>{issue.category?.toUpperCase()}</Text>
                    </View>
                    <Text style={styles.issueText}>{issue.text}</Text>
                  </View>
                );
              })}
              {filteredIssues.length === 0 && (
                <Text style={styles.noIssuesText}>No {filterSeverity} issues found! 🎉</Text>
              )}
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.emptyState}>
          <Text style={styles.emptyEmoji}>🌐</Text>
          <Text style={styles.emptyTitle}>No Websites Audited Yet</Text>
          <Text style={styles.emptySub}>
            Enter any domain above (e.g. thefalcontour.com) to run a deep enterprise SEO audit.
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0b0b0f' },
  loadingText: { color: '#888', marginTop: 14, fontSize: 13 },
  inputCard: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#222230',
    marginBottom: 14,
  },
  inputCardTitle: { fontSize: 16, fontWeight: '700', color: '#fff', marginBottom: 4 },
  inputCardSub: { fontSize: 12, color: '#888', lineHeight: 16, marginBottom: 12 },
  inputRow: { flexDirection: 'row', gap: 10 },
  urlInput: {
    flex: 1,
    backgroundColor: '#1c1c28',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#2b2b3c',
  },
  auditBtn: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  auditBtnText: { color: '#000', fontWeight: '700', fontSize: 14 },
  sitesSwitcherWrap: { marginBottom: 14 },
  sitesScroll: { gap: 8 },
  siteTab: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#14141c',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#20202c',
    gap: 8,
  },
  siteTabSelected: {
    borderColor: '#3b82f6',
    backgroundColor: '#1e2438',
  },
  siteDomain: { color: '#888', fontSize: 13, fontWeight: '600', maxWidth: 120 },
  miniScoreBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  miniScoreText: { fontSize: 11, fontWeight: '700' },
  reportContainer: { gap: 14 },
  siteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#14141c',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  siteHeading: { fontSize: 18, fontWeight: '700', color: '#fff' },
  siteSubUrl: { fontSize: 12, color: '#666', marginTop: 2 },
  siteActionButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reAuditBtn: {
    backgroundColor: '#1f1f2e',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2e2e42',
  },
  reAuditBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  deleteSiteBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  deleteSiteBtnText: { color: '#f87171', fontSize: 12, fontWeight: '700' },
  scoreHeroCard: {
    backgroundColor: '#151522',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#262638',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  scoreHeroLeft: { flex: 1 },
  scoreHeroLabel: { fontSize: 10, fontWeight: '800', color: '#888', letterSpacing: 0.5 },
  scoreNumberRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 2 },
  scoreHeroNumber: { fontSize: 40, fontWeight: '900' },
  scoreHeroMax: { fontSize: 14, color: '#666', marginLeft: 4, fontWeight: '600' },
  scoreHeroNote: { fontSize: 11, color: '#aaa', marginTop: 4, fontWeight: '500' },
  pillarsGrid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillarItem: {
    width: '46%',
    backgroundColor: '#1c1c2a',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
  },
  pillarVal: { fontSize: 14, fontWeight: '700', color: '#fff' },
  pillarLbl: { fontSize: 10, color: '#888', marginTop: 2 },
  signalsCard: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  sectionHeading: { fontSize: 14, fontWeight: '700', color: '#fff', marginBottom: 10 },
  signalsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  signalPill: {
    width: '31%',
    backgroundColor: '#181824',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#242436',
  },
  signalVal: { fontSize: 13, fontWeight: '700', color: '#fff' },
  signalLbl: { fontSize: 10, color: '#777', marginTop: 2 },
  actionPlanCard: {
    backgroundColor: '#171424',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#30244c',
  },
  actionPlanHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  planGenBtn: {
    backgroundColor: '#7c3aed',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  planGenBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  planContentBox: {
    marginTop: 10,
    backgroundColor: '#120f1c',
    borderRadius: 10,
    padding: 12,
  },
  planText: { color: '#d8b4fe', fontSize: 12, lineHeight: 18 },
  planEmptyText: { color: '#888', fontSize: 12, marginTop: 8, lineHeight: 16 },
  issuesCard: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  issuesHeaderRow: { marginBottom: 8 },
  filterRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  filterChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#1b1b26',
  },
  filterChipActive: { backgroundColor: '#3b82f6' },
  filterChipText: { color: '#888', fontSize: 10, fontWeight: '700' },
  filterChipTextActive: { color: '#fff' },
  issueItem: {
    backgroundColor: '#181822',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#222230',
  },
  issueTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  severityBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  severityText: { fontSize: 9, fontWeight: '800' },
  issueCategory: { fontSize: 10, color: '#777', fontWeight: '600' },
  issueText: { color: '#ccc', fontSize: 12, lineHeight: 16 },
  noIssuesText: { color: '#4ade80', fontSize: 12, textAlign: 'center', paddingVertical: 12 },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 50,
  },
  emptyEmoji: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: '#fff' },
  emptySub: { fontSize: 12, color: '#777', textAlign: 'center', marginTop: 6, maxWidth: 260 },
});
