import React, { useCallback, useState, useRef, useEffect } from 'react';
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
  KeyboardAvoidingView,
  Platform,
  Share,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  listSeoSites,
  getSeoSite,
  createSeoAudit,
  reAuditSeoSite,
  deleteSeoSite,
  generateSeoActionPlan,
  addSeoKeyword,
  deleteSeoKeyword,
  updateSeoSiteSettings,
  getKeywordData,
  runKeywordResearch,
  refreshKeywordRankings,
  SeoSite,
  SeoIssue,
} from '../lib/api';

type TabType = 'overview' | 'issues' | 'actionPlan' | 'pages' | 'keywords';

export default function SeoScreen() {
  const insets = useSafeAreaInsets();
  const [sites, setSites] = useState<SeoSite[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [siteDetails, setSiteDetails] = useState<SeoSite | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('overview');

  // Input & Audit states
  const [urlInput, setUrlInput] = useState('');
  const [auditing, setAuditing] = useState(false);
  const [generatingPlan, setGeneratingPlan] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Issues Filter
  const [filterSeverity, setFilterSeverity] = useState<'ALL' | 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');
  const [filterCategory, setFilterCategory] = useState<'ALL' | 'technical' | 'onpage' | 'content' | 'links' | 'keyword'>('ALL');

  // Keywords
  const [newKeyword, setNewKeyword] = useState('');
  const [savingKeyword, setSavingKeyword] = useState(false);

  // Keyword Research (AI-powered SERP tracker)
  const [keywordResearchData, setKeywordResearchData] = useState<any>(null);
  const [loadingKwResearch, setLoadingKwResearch] = useState(false);
  const [runningKwResearch, setRunningKwResearch] = useState(false);
  const [refreshingRankings, setRefreshingRankings] = useState(false);

  // ── Share / Export Diagnostics (Without Solutions) ──
  async function handleShareIssues(issuesList: CollectedProblem[], domain: string) {
    if (!issuesList.length) {
      Alert.alert('No Issues', 'There are no issues to export.');
      return;
    }
    let content = `🚨 SEO ISSUES & DEFECTS AUDIT REPORT: ${domain}\n`;
    content += `Audited on: ${new Date().toLocaleString('en-IN')}\n`;
    content += `Total Issues Detected: ${issuesList.length}\n`;
    content += `========================================\n\n`;

    issuesList.forEach((item, idx) => {
      content += `[#${idx + 1}] ${item.title}\n`;
      content += `Severity: ${item.severity.toUpperCase()} | Source: ${item.source}\n`;
      content += `Problem: ${item.description}\n`;
      content += `Impact: ${item.impact}\n`;
      content += `----------------------------------------\n\n`;
    });

    try {
      await Share.share({
        title: `SEO Issues Report - ${domain}`,
        message: content,
      });
    } catch (e: any) {
      Alert.alert('Share Failed', e.message || 'Could not export issues');
    }
  }

  // ── Share / Export AI Action Plan (As PDF / Formatted Text Document) ──
  async function handleShareActionPlan(planText: string, domain: string) {
    if (!planText.trim()) {
      Alert.alert('No Plan', 'Please generate an AI Action Plan first.');
      return;
    }
    const header = `✨ BOB AI SEO MASTER ACTION PLAN: ${domain}\nGenerated: ${new Date().toLocaleString('en-IN')}\n========================================\n\n`;
    try {
      await Share.share({
        title: `AI Action Plan - ${domain}`,
        message: header + planText,
      });
    } catch (e: any) {
      Alert.alert('Export Failed', e.message || 'Could not export action plan');
    }
  }

  // ── Fetch Full Site Details (Audit, Signals, Issues, Pages, ActionPlan) ──
  const fetchFullSite = useCallback(async (siteId: string) => {
    setLoadingDetails(true);
    try {
      const fullSite = await getSeoSite(siteId);
      setSiteDetails(fullSite);
    } catch (e: any) {
      console.error('[SeoScreen] Failed to fetch full site details:', e);
      Alert.alert('Error', 'Could not load full SEO audit details for this site.');
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  // ── Initial Load Sites List ──
  const loadData = useCallback(async () => {
    try {
      const list = await listSeoSites();
      setSites(list);
      if (list.length > 0) {
        const targetId = selectedSiteId && list.some((s) => s.id === selectedSiteId)
          ? selectedSiteId
          : list[0].id;
        setSelectedSiteId(targetId);
        await fetchFullSite(targetId);
      } else {
        setSelectedSiteId(null);
        setSiteDetails(null);
      }
    } catch (e: any) {
      console.error('[SeoScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedSiteId, fetchFullSite]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // When switching selected site tab
  function handleSelectSite(site: SeoSite) {
    if (site.id === selectedSiteId) return;
    setSelectedSiteId(site.id);
    fetchFullSite(site.id);
  }

  // ── Run New Audit ──
  async function handleAudit() {
    let url = urlInput.trim();
    if (!url) {
      Alert.alert('Error', 'Please enter a valid website URL to audit');
      return;
    }
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      url = 'https://' + url;
    }

    setAuditing(true);
    try {
      const created = await createSeoAudit(url);
      setUrlInput('');
      setSites((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setSelectedSiteId(created.id);
      await fetchFullSite(created.id);
      setActiveTab('overview');
    } catch (e: any) {
      Alert.alert('Audit Failed', e.message || 'Could not audit website. Please check the URL.');
    } finally {
      setAuditing(false);
    }
  }

  // ── Re-Audit Site ──
  async function handleReAudit() {
    if (!selectedSiteId) return;
    setAuditing(true);
    try {
      const updated = await reAuditSeoSite(selectedSiteId);
      setSites((prev) => prev.map((s) => (s.id === selectedSiteId ? updated : s)));
      setSiteDetails(updated);
      Alert.alert('Success', 'Website re-audited successfully with fresh metrics!');
    } catch (e: any) {
      Alert.alert('Re-Audit Failed', e.message || 'Could not re-audit site');
    } finally {
      setAuditing(false);
    }
  }

  // ── Delete Audited Site ──
  async function handleDeleteSite() {
    if (!selectedSiteId || !siteDetails) return;
    Alert.alert('Purge Site', `Remove ${siteDetails.domain || siteDetails.url} from SEO Studio?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteSeoSite(selectedSiteId);
            const remaining = sites.filter((s) => s.id !== selectedSiteId);
            setSites(remaining);
            if (remaining.length > 0) {
              setSelectedSiteId(remaining[0].id);
              fetchFullSite(remaining[0].id);
            } else {
              setSelectedSiteId(null);
              setSiteDetails(null);
            }
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Could not delete site');
          }
        },
      },
    ]);
  }

  // ── Generate Gemini AI Action Plan ──
  async function handleGeneratePlan() {
    if (!selectedSiteId) return;
    setGeneratingPlan(true);
    try {
      const { plan } = await generateSeoActionPlan(selectedSiteId, true);
      if (siteDetails) {
        const updated = {
          ...siteDetails,
          actionPlan: plan,
          audit: {
            ...siteDetails.audit!,
            aiActionPlan: { text: plan, generatedAt: Date.now() },
          },
        };
        setSiteDetails(updated);
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not formulate AI action plan');
    } finally {
      setGeneratingPlan(false);
    }
  }

  // ── Add Tracked Keyword ──
  async function handleAddKeyword() {
    const kw = newKeyword.trim();
    if (!kw || !selectedSiteId || savingKeyword) return;
    setSavingKeyword(true);
    try {
      const updatedKeywords = await addSeoKeyword(selectedSiteId, kw);
      if (siteDetails) {
        setSiteDetails({ ...siteDetails, keywords: updatedKeywords });
      }
      setNewKeyword('');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add keyword');
    } finally {
      setSavingKeyword(false);
    }
  }

  // ── Delete Tracked Keyword ──
  async function handleDeleteKeyword(keyword: string) {
    if (!selectedSiteId) return;
    try {
      const updatedKeywords = await deleteSeoKeyword(selectedSiteId, keyword);
      if (siteDetails) {
        setSiteDetails({ ...siteDetails, keywords: updatedKeywords });
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not delete keyword');
    }
  }

  // ── Auto Re-Audit Interval Selection ──
  async function handleSetReAuditFreq(hours: number) {
    if (!selectedSiteId) return;
    try {
      const enabled = hours > 0;
      const updated = await updateSeoSiteSettings(selectedSiteId, {
        reAuditEnabled: enabled,
        reAuditIntervalHours: hours,
      });
      setSiteDetails(updated);
      Alert.alert(
        'Schedule Updated',
        enabled
          ? `Auto re-audit enabled every ${hours === 24 ? 'day' : `${hours / 24} days`} in background.`
          : 'Auto re-audit disabled (manual audits only).'
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not update re-audit schedule');
    }
  }

  // ── Load AI Keyword Research Data ──
  async function handleLoadKwResearch() {
    if (!selectedSiteId) return;
    setLoadingKwResearch(true);
    try {
      const data = await getKeywordData(selectedSiteId);
      setKeywordResearchData(data);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not load keyword data');
    } finally {
      setLoadingKwResearch(false);
    }
  }

  // ── Run Full Keyword Research (AI) ──
  async function handleRunKwResearch() {
    if (!selectedSiteId) return;
    Alert.alert(
      '🔍 Run AI Keyword Research',
      'This will use Gemini AI to find the best keywords for your site based on your content and competitors. This may take 30-60 seconds.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Run Research',
          onPress: async () => {
            setRunningKwResearch(true);
            try {
              const data = await runKeywordResearch(selectedSiteId);
              setKeywordResearchData(data);
              Alert.alert('✅ Done', 'Keyword research complete! Showing results below.');
            } catch (e: any) {
              Alert.alert('Error', e.message || 'Keyword research failed');
            } finally {
              setRunningKwResearch(false);
            }
          },
        },
      ]
    );
  }

  // ── Refresh SERP Rankings Only ──
  async function handleRefreshRankings() {
    if (!selectedSiteId) return;
    setRefreshingRankings(true);
    try {
      const data = await refreshKeywordRankings(selectedSiteId);
      setKeywordResearchData(data);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not refresh rankings');
    } finally {
      setRefreshingRankings(false);
    }
  }

  if (loading && !sites.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Initializing SEO Studio...</Text>
      </View>
    );
  }

  const audit = siteDetails?.audit;
  const score = audit?.score ?? siteDetails?.lastScore ?? 0;
  const scoreColor = score >= 80 ? '#10b981' : score >= 60 ? '#f59e0b' : '#ef4444';
  const signals = audit?.signals;
  const pageSpeed = audit?.pageSpeed;
  const allIssues: SeoIssue[] = audit?.issues || [];
  const crawledPages = siteDetails?.crawledPages || [];
  const trackedKeywords = siteDetails?.keywords || [];
  const actionPlanText = audit?.aiActionPlan?.text || siteDetails?.actionPlan || '';

  // Filtered issues
  const filteredIssues = allIssues.filter((i) => {
    const matchSev = filterSeverity === 'ALL' || i.severity?.toUpperCase() === filterSeverity;
    const matchCat = filterCategory === 'ALL' || (i.category || '').toLowerCase() === filterCategory.toLowerCase();
    return matchSev && matchCat;
  });

  // SERP variables
  const serpDomain = siteDetails?.domain || (siteDetails?.url || '').replace(/^https?:\/\//, '').split('/')[0];
  const serpTitle = signals?.title || siteDetails?.domain || 'Website Home';
  const serpSnippet = signals?.metaDescription || audit?.summary || 'No meta description found. Google may index arbitrary page body text.';

  // ── Unified Problem Collector (Bugs, Errors, Pages, Dashboard & Signal Gaps) ──
  interface CollectedProblem {
    id: string;
    source: 'Audit Issue' | 'Core Web Vitals' | 'Architecture & Pages' | 'Security & Head' | 'Keyword & SERP';
    severity: 'critical' | 'high' | 'medium' | 'low';
    title: string;
    description: string;
    impact: string;
    recommendedFix: string;
  }

  const compiledProblems: CollectedProblem[] = [];

  // 1. All Audit Issues (from crawler analysis)
  allIssues.forEach((issue, idx) => {
    const sev = (issue.severity || 'medium').toLowerCase() as 'critical' | 'high' | 'medium' | 'low';
    compiledProblems.push({
      id: `issue-${idx}`,
      source: 'Audit Issue',
      severity: sev,
      title: issue.text,
      description: `Discovered in category [${(issue.category || 'general').toUpperCase()}]. This directly impacts ranking or crawlability.`,
      impact: sev === 'critical' ? 'High bounce rate, crawl failure or severe ranking penalty.' : 'Sub-optimal user experience or missing SEO visibility factor.',
      recommendedFix: issue.fix || 'Implement standard HTML / SEO practices to eliminate this deficiency.',
    });
  });

  // 2. Core Web Vitals / Speed Gaps
  if (pageSpeed?.lcp != null && Number(pageSpeed.lcp) > 2.5) {
    compiledProblems.push({
      id: 'cwv-lcp',
      source: 'Core Web Vitals',
      severity: Number(pageSpeed.lcp) > 4.0 ? 'critical' : 'high',
      title: `Slow Largest Contentful Paint (LCP): ${pageSpeed.lcp}s (Goal ≤ 2.5s)`,
      description: 'The main content of the page takes too long to render on mobile devices.',
      impact: 'Triggers Google ranking demotion on Core Web Vitals and increases mobile abandonment.',
      recommendedFix: 'Compress hero images, preload critical fonts, eliminate render-blocking CSS/JS and use a CDN.',
    });
  }
  if (pageSpeed?.cls != null && Number(pageSpeed.cls) > 0.1) {
    compiledProblems.push({
      id: 'cwv-cls',
      source: 'Core Web Vitals',
      severity: Number(pageSpeed.cls) > 0.25 ? 'critical' : 'medium',
      title: `Cumulative Layout Shift (CLS): ${pageSpeed.cls} (Goal ≤ 0.1)`,
      description: 'Elements jump unexpectedly while the webpage is loading.',
      impact: 'Poor visual stability; leads to accidental clicks and frustrates visitors.',
      recommendedFix: 'Specify width and height attributes on all images/videos and avoid inserting dynamic ads without reserved space.',
    });
  }
  if (pageSpeed?.tbt != null && Number(pageSpeed.tbt) > 200) {
    compiledProblems.push({
      id: 'cwv-tbt',
      source: 'Core Web Vitals',
      severity: Number(pageSpeed.tbt) > 600 ? 'high' : 'medium',
      title: `High Total Blocking Time (TBT): ${pageSpeed.tbt}ms (Goal ≤ 200ms)`,
      description: 'The main browser thread is blocked for too long during initialization.',
      impact: 'The user cannot tap buttons or scroll smoothly right after landing.',
      recommendedFix: 'Split large JavaScript bundles, defer non-essential scripts, and remove unused libraries.',
    });
  }

  // 3. Technical & Security Signals
  if (signals?.hsts === false || signals?.hsts === 'missing') {
    compiledProblems.push({
      id: 'sig-hsts',
      source: 'Security & Head',
      severity: 'medium',
      title: 'Missing HSTS (Strict-Transport-Security) Header',
      description: 'Your server does not enforce HTTPS connections via HSTS response header.',
      impact: 'Leaves visitors vulnerable to man-in-the-middle downgrade attacks and lowers security trust.',
      recommendedFix: 'Add "Strict-Transport-Security: max-age=31536000; includeSubDomains" to web server headers.',
    });
  }
  if (signals?.csp === false || signals?.csp === 'missing') {
    compiledProblems.push({
      id: 'sig-csp',
      source: 'Security & Head',
      severity: 'low',
      title: 'Content Security Policy (CSP) Not Configured',
      description: 'No Content-Security-Policy header was detected on response headers.',
      impact: 'Increases exposure to cross-site scripting (XSS) and rogue script injection.',
      recommendedFix: 'Define a clean Content-Security-Policy header restricting script sources.',
    });
  }
  if (signals?.hasSchema === false) {
    compiledProblems.push({
      id: 'sig-schema',
      source: 'Security & Head',
      severity: 'medium',
      title: 'No JSON-LD Structured Data (Schema) Found',
      description: 'Google cannot extract rich snippet cards (FAQ, Product, Organization, Breadcrumb).',
      impact: 'Lower Click-Through-Rate (CTR) in Google SERP results compared to competitors with rich stars and snippets.',
      recommendedFix: 'Inject Schema.org JSON-LD script (Organization, WebSite or FAQPage) into the head.',
    });
  }
  if (signals?.robotsExists === false) {
    compiledProblems.push({
      id: 'sig-robots',
      source: 'Security & Head',
      severity: 'high',
      title: 'robots.txt File Missing or Inaccessible',
      description: 'Search engine bots cannot find crawling guidelines for this domain.',
      impact: 'Crawl budget wastage on duplicate or administrative URLs.',
      recommendedFix: 'Deploy a valid robots.txt file at the root containing the Sitemap URL declaration.',
    });
  }

  // 4. Crawled Pages Architecture (Orphans, Broken, Thin Content)
  crawledPages.forEach((p, idx) => {
    if (p.status && p.status !== 200) {
      compiledProblems.push({
        id: `page-status-${idx}`,
        source: 'Architecture & Pages',
        severity: p.status >= 500 ? 'critical' : 'high',
        title: `Broken Page (${p.status}): ${p.path || p.url}`,
        description: `HTTP status code ${p.status} returned when crawler visited this internal URL.`,
        impact: 'Search engines index dead ends; users bounce immediately.',
        recommendedFix: 'Fix the route on server or configure a 301 permanent redirect to the nearest live page.',
      });
    }
    if (p.isOrphan) {
      compiledProblems.push({
        id: `page-orphan-${idx}`,
        source: 'Architecture & Pages',
        severity: 'medium',
        title: `Orphan Page (Zero Inbound Links): ${p.path || p.url}`,
        description: 'No internal links point to this page from the homepage or navigation.',
        impact: 'Search engine bots struggle to discover, crawl, and rank this page.',
        recommendedFix: 'Add a link to this page from relevant parent articles or footer/header navigation.',
      });
    }
    if ((p.wordCount ?? 0) > 0 && (p.wordCount ?? 0) < 120) {
      compiledProblems.push({
        id: `page-thin-${idx}`,
        source: 'Architecture & Pages',
        severity: 'medium',
        title: `Thin Content (${p.wordCount || 0} words): ${p.path || p.url}`,
        description: 'This page has fewer than 120 words of indexable body text.',
        impact: 'Prone to "Thin content" low quality penalty by Google Panda / Helpful Content system.',
        recommendedFix: 'Expand page copy with informative paragraphs, FAQs, or merge with a related topic.',
      });
    }
  });

  // 5. Keyword Tracking Gaps
  trackedKeywords.forEach((kw, idx) => {
    const check = audit?.keywordChecks?.find((c) => c.keyword.toLowerCase() === kw.toLowerCase());
    if (check && !check.found) {
      compiledProblems.push({
        id: `kw-gap-${idx}`,
        source: 'Keyword & SERP',
        severity: 'high',
        title: `Target Keyword Missing: "${kw}"`,
        description: `Your monitored keyword "${kw}" was not found in the Title, H1, or Meta description.`,
        impact: 'Virtually zero chance of ranking in Google Top 10 for this targeted search phrase.',
        recommendedFix: `Naturally incorporate "${kw}" into the page <title>, <h1>, and first 100 words of body content.`,
      });
    }
  });

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: '#040508' }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View
        style={{
          flex: 1,
          paddingTop: 14,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
      >
        {/* 1. URL Audit Input Card */}
        <View style={styles.inputCard}>
          <View style={styles.inputCardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={{ fontSize: 18 }}>🔍</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.inputCardTitle}>Website SEO Audit & Diagnostics</Text>
              <Text style={styles.inputCardSub}>
                Crawl 50 pages, analyze TTFB latency, Next-Gen WebP, H1 NLP, SERP & Core Web Vitals.
              </Text>
            </View>
          </View>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.urlInput}
              placeholder="e.g. thefalcontour.com or https://example.com"
              placeholderTextColor="#475569"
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
                <ActivityIndicator color="#040508" size="small" />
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
                const isSelected = selectedSiteId === s.id;
                const sScore = s.audit?.score ?? s.lastScore ?? 0;
                const sColor = sScore >= 80 ? '#10b981' : sScore >= 60 ? '#f59e0b' : '#ef4444';
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.siteTab, isSelected && styles.siteTabSelected]}
                    onPress={() => handleSelectSite(s)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.siteDomain, isSelected && { color: '#f8fafc', fontWeight: '800' }]} numberOfLines={1}>
                      {s.domain || s.url}
                    </Text>
                    <View style={[styles.miniScoreBadge, { backgroundColor: `${sColor}25` }]}>
                      <Text style={[styles.miniScoreText, { color: sColor }]}>{sScore}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* 3. Selected Site SEO Studio & Workspace Tabs */}
        {selectedSiteId && siteDetails ? (
          <View style={[styles.workspaceContainer, { flex: 1 }]}>
            {/* Site Header Bar */}
            <View style={styles.siteHeader}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.siteHeading} numberOfLines={1}>
                    {siteDetails.domain || siteDetails.url}
                  </Text>
                  <View style={[styles.liveDot, { backgroundColor: scoreColor }]} />
                </View>
                <Text style={styles.siteSubUrl} numberOfLines={1}>
                  {siteDetails.url}
                </Text>
              </View>
              <View style={styles.siteActionButtons}>
                <TouchableOpacity
                  style={styles.reAuditBtn}
                  onPress={handleReAudit}
                  disabled={auditing}
                  activeOpacity={0.8}
                >
                  {auditing ? (
                    <ActivityIndicator size="small" color="#38bdf8" />
                  ) : (
                    <Text style={styles.reAuditBtnText}>🔄 Re-Audit</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.deleteSiteBtn}
                  onPress={handleDeleteSite}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.deleteSiteBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Workspace Tab Switcher (scrollable pills) */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.tabBar}
              contentContainerStyle={styles.tabBarContent}
            >
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'overview' && styles.tabBtnActive]}
                onPress={() => setActiveTab('overview')}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, activeTab === 'overview' && styles.tabBtnTextActive]}>
                  📊 Overview
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'issues' && styles.tabBtnActive]}
                onPress={() => setActiveTab('issues')}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, activeTab === 'issues' && styles.tabBtnTextActive]}>
                  ⚠️ Issues ({compiledProblems.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'actionPlan' && styles.tabBtnActive]}
                onPress={() => setActiveTab('actionPlan')}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, activeTab === 'actionPlan' && styles.tabBtnTextActive]}>
                  ✨ AI Plan
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'pages' && styles.tabBtnActive]}
                onPress={() => setActiveTab('pages')}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, activeTab === 'pages' && styles.tabBtnTextActive]}>
                  🗂️ Pages & KW
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.tabBtn, activeTab === 'keywords' && styles.tabBtnActive]}
                onPress={() => {
                  setActiveTab('keywords');
                  if (!keywordResearchData) handleLoadKwResearch();
                }}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabBtnText, activeTab === 'keywords' && styles.tabBtnTextActive]}>
                  🔍 KW Research
                </Text>
              </TouchableOpacity>
            </ScrollView>

            {loadingDetails ? (
              <View style={styles.detailsLoading}>
                <ActivityIndicator size="small" color="#00f2fe" />
                <Text style={styles.detailsLoadingText}>Hydrating SEO Diagnostics & Signals...</Text>
              </View>
            ) : (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => {
                      setRefreshing(true);
                      loadData();
                    }}
                    tintColor="#00f2fe"
                  />
                }
              >
                {/* ═════════════════ TAB 1: OVERVIEW & SIGNALS ═════════════════ */}
                {activeTab === 'overview' && (
                  <View style={styles.tabContent}>
                    {/* Overall Health Score Card */}
                    <View style={styles.scoreHeroCard}>
                      <View style={styles.scoreHeroLeft}>
                        <Text style={styles.scoreHeroLabel}>HEALTH AUDIT SCORE</Text>

                        <View style={styles.scoreNumberRow}>
                          <Text style={[styles.scoreHeroNumber, { color: scoreColor }]}>{score}</Text>
                          <Text style={styles.scoreHeroMax}>/ 100</Text>
                        </View>
                        <View style={[styles.statusBadgePill, { backgroundColor: `${scoreColor}15` }]}>
                          <Text style={[styles.statusBadgeText, { color: scoreColor }]}>
                            {score >= 80 ? '🟢 Production Grade' : score >= 60 ? '🟡 Needs Optimization' : '🔴 Action Required'}
                          </Text>
                        </View>
                        {audit?.auditedAt ? (
                          <Text style={styles.auditedAtText}>
                            Audited: {new Date(audit.auditedAt).toLocaleDateString()} • {audit.pagesFound || crawledPages.length} pages
                          </Text>
                        ) : null}
                      </View>

                      {/* 4 Pillars Breakdown */}
                      <View style={styles.pillarsGrid}>
                        <View style={styles.pillarItem}>
                          <Text style={styles.pillarVal}>{audit?.breakdown?.technical ?? 0}%</Text>
                          <Text style={styles.pillarLbl}>Technical</Text>
                          <View style={styles.pillarBar}>
                            <View style={[styles.pillarBarFill, { width: `${audit?.breakdown?.technical ?? 0}%`, backgroundColor: '#00f2fe' }]} />
                          </View>
                        </View>
                        <View style={styles.pillarItem}>
                          <Text style={styles.pillarVal}>{audit?.breakdown?.onpage ?? 0}%</Text>
                          <Text style={styles.pillarLbl}>On-Page</Text>
                          <View style={styles.pillarBar}>
                            <View style={[styles.pillarBarFill, { width: `${audit?.breakdown?.onpage ?? 0}%`, backgroundColor: '#38bdf8' }]} />
                          </View>
                        </View>
                        <View style={styles.pillarItem}>
                          <Text style={styles.pillarVal}>{audit?.breakdown?.content ?? 0}%</Text>
                          <Text style={styles.pillarLbl}>Content</Text>
                          <View style={styles.pillarBar}>
                            <View style={[styles.pillarBarFill, { width: `${audit?.breakdown?.content ?? 0}%`, backgroundColor: '#a855f7' }]} />
                          </View>
                        </View>
                        <View style={styles.pillarItem}>
                          <Text style={styles.pillarVal}>{audit?.breakdown?.links ?? 0}%</Text>
                          <Text style={styles.pillarLbl}>Links</Text>
                          <View style={styles.pillarBar}>
                            <View style={[styles.pillarBarFill, { width: `${audit?.breakdown?.links ?? 0}%`, backgroundColor: '#10b981' }]} />
                          </View>
                        </View>
                      </View>
                    </View>

                    {/* Google Search SERP Simulator */}
                    <View style={styles.serpCard}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={styles.sectionHeading}>🔍 Google Search SERP Preview</Text>
                        <Text style={styles.sectionSubBadge}>Mobile Snippet</Text>
                      </View>
                      <View style={styles.serpBox}>
                        <View style={styles.serpHeader}>
                          <View style={styles.serpFaviconWrap}>
                            <Text style={{ fontSize: 12 }}>🌐</Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.serpDomainText}>{serpDomain}</Text>
                            <Text style={styles.serpCrumbText} numberOfLines={1}>
                              https://{serpDomain}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.serpTitleText} numberOfLines={2}>
                          {serpTitle}
                        </Text>
                        <Text style={styles.serpSnippetText} numberOfLines={3}>
                          {serpSnippet}
                        </Text>
                      </View>
                    </View>

                    {/* Core Web Vitals & Google PSI */}
                    <View style={styles.signalsCard}>
                      <View style={styles.sectionHeaderRow}>
                        <Text style={styles.sectionHeading}>⚡ Core Web Vitals (Performance)</Text>
                        <View style={[styles.badgePill, { backgroundColor: pageSpeed?.fetched ? 'rgba(16, 185, 129, 0.15)' : 'rgba(234, 179, 8, 0.15)' }]}>
                          <Text style={[styles.badgeText, { color: pageSpeed?.fetched ? '#10b981' : '#facc15' }]}>
                            {pageSpeed?.fetched ? 'Google PSI Realtime' : 'Calculated Model'}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.cwvGrid}>
                        <View style={styles.cwvPill}>
                          <Text style={[styles.cwvVal, { color: (pageSpeed?.perfScore ?? signals?.perfScore ?? 0) >= 80 ? '#10b981' : '#facc15' }]}>
                            {pageSpeed?.perfScore ?? signals?.perfScore ?? '—'}/100
                          </Text>
                          <Text style={styles.cwvLbl}>Performance</Text>
                        </View>
                        <View style={styles.cwvPill}>
                          <Text style={styles.cwvVal}>
                            {pageSpeed?.lcp != null ? `${pageSpeed.lcp}s` : signals?.lcp != null ? `${signals.lcp}s` : '—'}
                          </Text>
                          <Text style={styles.cwvLbl}>LCP (≤2.5s)</Text>
                        </View>
                        <View style={styles.cwvPill}>
                          <Text style={styles.cwvVal}>
                            {pageSpeed?.fcp != null ? `${pageSpeed.fcp}s` : signals?.fcp != null ? `${signals.fcp}s` : '—'}
                          </Text>
                          <Text style={styles.cwvLbl}>FCP (≤1.8s)</Text>
                        </View>
                        <View style={styles.cwvPill}>
                          <Text style={styles.cwvVal}>
                            {pageSpeed?.cls != null ? String(pageSpeed.cls) : signals?.cls != null ? String(signals.cls) : '—'}
                          </Text>
                          <Text style={styles.cwvLbl}>CLS (≤0.1)</Text>
                        </View>
                        <View style={styles.cwvPill}>
                          <Text style={styles.cwvVal}>
                            {pageSpeed?.tbt != null ? `${pageSpeed.tbt}ms` : signals?.tbt != null ? `${signals.tbt}ms` : '—'}
                          </Text>
                          <Text style={styles.cwvLbl}>TBT (≤200ms)</Text>
                        </View>
                      </View>
                    </View>

                    {/* Live Technical Signals Grid */}
                    <View style={styles.signalsCard}>
                      <Text style={styles.sectionHeading}>🌐 Live Technical Signals & Checks</Text>
                      <View style={styles.signalsGrid}>
                        <View style={styles.signalPill}>
                          <Text style={styles.signalVal}>{signals?.ttfbMs ? `${signals.ttfbMs} ms` : '—'}</Text>
                          <Text style={styles.signalLbl}>Server TTFB</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={styles.signalVal}>
                            {signals?.htmlBytes ? `${(signals.htmlBytes / 1024).toFixed(0)} KB` : '—'}
                          </Text>
                          <Text style={styles.signalLbl}>HTML Size</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={[styles.signalVal, { color: (signals?.nextGenCoverage ?? 0) < 30 ? '#ef4444' : '#10b981' }]}>
                            {signals?.nextGenCoverage ?? 0}%
                          </Text>
                          <Text style={styles.signalLbl}>Next-Gen WebP</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={[styles.signalVal, { color: signals?.h1TypoFound ? '#ef4444' : '#10b981' }]}>
                            {signals?.h1TypoFound ? 'Defect ❌' : 'Clean ✅'}
                          </Text>
                          <Text style={styles.signalLbl}>H1 Spacing NLP</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={[styles.signalVal, { color: signals?.faqOpportunity ? '#facc15' : '#10b981' }]}>
                            {signals?.faqOpportunity ? 'Opportunity' : 'Verified'}
                          </Text>
                          <Text style={styles.signalLbl}>FAQ Schema</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={[styles.signalVal, { color: signals?.hsts ? '#10b981' : '#ef4444' }]}>
                            {signals?.hsts ? 'Active ✅' : 'Missing'}
                          </Text>
                          <Text style={styles.signalLbl}>HSTS SSL</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={styles.signalVal}>
                            {signals?.robotsExists ? 'Found ✅' : 'Missing ❌'}
                          </Text>
                          <Text style={styles.signalLbl}>robots.txt</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={styles.signalVal}>
                            {signals?.sitemapUrls ? `${signals.sitemapUrls} URLs` : 'Found ✅'}
                          </Text>
                          <Text style={styles.signalLbl}>Sitemap Index</Text>
                        </View>
                        <View style={styles.signalPill}>
                          <Text style={styles.signalVal}>
                            {Array.isArray(signals?.schemaTypes) && signals.schemaTypes.length > 0
                              ? signals.schemaTypes.slice(0, 2).join(', ')
                              : 'Standard'}
                          </Text>
                          <Text style={styles.signalLbl}>JSON-LD Schema</Text>
                        </View>
                      </View>
                    </View>

                    {/* Auto Re-Audit Configuration */}
                    <View style={styles.settingsCard}>
                      <Text style={styles.sectionHeading}>⚙️ Background Auto Re-Audit Schedule</Text>
                      <Text style={styles.settingsSub}>
                        Configure recurring background re-audits to track score progress over time.
                      </Text>
                      <View style={styles.freqRow}>
                        <TouchableOpacity
                          style={[styles.freqChip, !siteDetails.reAuditEnabled && styles.freqChipActive]}
                          onPress={() => handleSetReAuditFreq(0)}
                        >
                          <Text style={[styles.freqChipText, !siteDetails.reAuditEnabled && styles.freqChipTextActive]}>
                            Off (Manual)
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.freqChip, siteDetails.reAuditEnabled && siteDetails.reAuditIntervalHours === 24 && styles.freqChipActive]}
                          onPress={() => handleSetReAuditFreq(24)}
                        >
                          <Text style={[styles.freqChipText, siteDetails.reAuditEnabled && siteDetails.reAuditIntervalHours === 24 && styles.freqChipTextActive]}>
                            Daily (24h)
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.freqChip, siteDetails.reAuditEnabled && siteDetails.reAuditIntervalHours === 168 && styles.freqChipActive]}
                          onPress={() => handleSetReAuditFreq(168)}
                        >
                          <Text style={[styles.freqChipText, siteDetails.reAuditEnabled && siteDetails.reAuditIntervalHours === 168 && styles.freqChipTextActive]}>
                            Weekly (7d)
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                )}

                {/* ═════════════════ TAB 2: CONSOLIDATED ISSUES & DEFECTS ═════════════════ */}
                {activeTab === 'issues' && (
                  <View style={styles.tabContent}>
                    {/* Header Banner with 1-Click Copy & Export Actions */}
                    <View style={styles.problemsHeroCard}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Text style={{ fontSize: 18 }}>⚠️</Text>
                          <Text style={styles.problemsHeroTitle}>All Identified Issues & Gaps</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TouchableOpacity
                            style={styles.actionPillBtn}
                            onPress={() => handleShareIssues(compiledProblems, siteDetails.domain || siteDetails.url)}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.actionPillBtnText}>📋 Copy / Share</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.actionPillBtn, { backgroundColor: 'rgba(239, 68, 68, 0.2)', borderColor: '#ef4444' }]}
                            onPress={() => handleShareIssues(compiledProblems, siteDetails.domain || siteDetails.url)}
                            activeOpacity={0.8}
                          >
                            <Text style={[styles.actionPillBtnText, { color: '#f87171' }]}>⤓ PDF / Doc</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                      <Text style={styles.problemsHeroSub}>
                        Complete compilation of crawler issues, 16-topics gaps, Core Web Vitals bottlenecks, security headers, and broken pages without solutions.
                      </Text>

                      {/* Source Summary Pills */}
                      <View style={styles.problemsSourceRow}>
                        {['Audit Issue', 'Core Web Vitals', 'Architecture & Pages', 'Security & Head', 'Keyword & SERP'].map((src) => {
                          const count = compiledProblems.filter(p => p.source === src).length;
                          if (count === 0) return null;
                          return (
                            <View key={src} style={styles.problemsSourceChip}>
                              <Text style={styles.problemsSourceChipText}>{src}: {count}</Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>

                    {/* Severity Filters */}
                    <View style={styles.filterSection}>
                      <Text style={styles.filterTitle}>Filter by Severity:</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterChipsRow}>
                        {(['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((sev) => {
                          const count = sev === 'ALL' ? compiledProblems.length : compiledProblems.filter(p => p.severity.toUpperCase() === sev).length;
                          return (
                            <TouchableOpacity
                              key={sev}
                              style={[styles.filterChip, filterSeverity === sev && styles.filterChipActive]}
                              onPress={() => setFilterSeverity(sev)}
                            >
                              <Text style={[styles.filterChipText, filterSeverity === sev && styles.filterChipTextActive]}>
                                {sev} ({count})
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>

                    {/* Consolidated Issues List (Without Solutions) */}
                    <View style={styles.issuesList}>
                      {compiledProblems
                        .filter(p => filterSeverity === 'ALL' || p.severity.toUpperCase() === filterSeverity)
                        .map((prob, pIdx) => {
                          const sev = prob.severity.toUpperCase();
                          const bColor =
                            sev === 'CRITICAL' ? '#ef4444' : sev === 'HIGH' ? '#f97316' : sev === 'MEDIUM' ? '#f59e0b' : '#38bdf8';
                          return (
                            <View key={prob.id} style={[styles.problemCard, { borderLeftColor: bColor }]}>
                              {/* Top Badges */}
                              <View style={styles.problemCardTop}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <View style={[styles.severityBadge, { backgroundColor: `${bColor}20` }]}>
                                    <Text style={[styles.severityText, { color: bColor }]}>{sev}</Text>
                                  </View>
                                  <View style={styles.problemSourceBadge}>
                                    <Text style={styles.problemSourceBadgeText}>{prob.source}</Text>
                                  </View>
                                </View>
                                <Text style={{ fontSize: 10, color: '#64748b', fontWeight: '800' }}>#{pIdx + 1}</Text>
                              </View>

                              {/* Title */}
                              <Text style={styles.problemTitleText}>{prob.title}</Text>

                              {/* Problem Explanation */}
                              <Text style={styles.problemDescText}>
                                <Text style={{ fontWeight: '700', color: '#f8fafc' }}>Problem: </Text>
                                {prob.description}
                              </Text>

                              {/* Real Impact (Why This Matters) */}
                              <View style={styles.problemImpactBox}>
                                <Text style={styles.problemImpactLabel}>⚠️ Why This Matters (Impact):</Text>
                                <Text style={styles.problemImpactText}>{prob.impact}</Text>
                              </View>
                            </View>
                          );
                        })}

                      {compiledProblems.filter(p => filterSeverity === 'ALL' || p.severity.toUpperCase() === filterSeverity).length === 0 && (
                        <View style={styles.noIssuesBox}>
                          <Text style={{ fontSize: 32, marginBottom: 8 }}>🏆</Text>
                          <Text style={[styles.noIssuesText, { fontSize: 16, fontWeight: '800', color: '#10b981' }]}>
                            No Issues Found in This Filter!
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                )}

                {/* ═════════════════ TAB 3: AI MASTER ACTION PLAN ═════════════════ */}
                {activeTab === 'actionPlan' && (
                  <View style={styles.tabContent}>
                    <View style={styles.actionPlanCard}>
                      <View style={styles.actionPlanHeader}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.actionPlanTitle}>✨ Level-4 AI Action Plan</Text>
                          <Text style={styles.actionPlanSub}>
                            Gemini neural roadmap — prioritizes highest impact SEO, CWV & schema fixes.
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                          {actionPlanText ? (
                            <TouchableOpacity
                              style={[styles.planGenBtn, { backgroundColor: '#0284c7' }]}
                              onPress={() => handleShareActionPlan(actionPlanText, siteDetails.domain || siteDetails.url)}
                              activeOpacity={0.8}
                            >
                              <Text style={[styles.planGenBtnText, { color: '#ffffff' }]}>⤓ PDF / Share</Text>
                            </TouchableOpacity>
                          ) : null}
                          <TouchableOpacity
                            style={styles.planGenBtn}
                            onPress={handleGeneratePlan}
                            disabled={generatingPlan}
                            activeOpacity={0.8}
                          >
                            {generatingPlan ? (
                              <ActivityIndicator color="#040508" size="small" />
                            ) : (
                              <Text style={styles.planGenBtnText}>
                                {actionPlanText ? 'Regenerate ⚡' : 'Generate ⚡'}
                              </Text>
                            )}
                          </TouchableOpacity>
                        </View>
                      </View>

                      {actionPlanText ? (
                        <View style={styles.planContentBox}>
                          <Text style={styles.planText}>{actionPlanText}</Text>
                        </View>
                      ) : (
                        <View style={styles.planEmptyState}>
                          <Text style={{ fontSize: 32, marginBottom: 8 }}>🧠</Text>
                          <Text style={styles.planEmptyTitle}>No Action Plan Generated Yet</Text>
                          <Text style={styles.planEmptySub}>
                            Tap "Generate ⚡" to formulate an enterprise-grade fix roadmap tailored for {siteDetails.domain || 'this site'}.
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>
                )}

                {/* ═════════════════ TAB 5: PAGES & KEYWORDS ═════════════════ */}
                {activeTab === 'pages' && (
                  <View style={styles.tabContent}>
                    {/* Target Keywords Tracker */}
                    <View style={styles.keywordsCard}>
                      <Text style={styles.sectionHeading}>🎯 Target Keywords Tracking</Text>
                      <Text style={styles.settingsSub}>
                        Track targeted search keywords and verify presence in your titles, meta & body text.
                      </Text>

                      <View style={styles.addKeywordRow}>
                        <TextInput
                          style={styles.keywordInput}
                          placeholder="e.g. dubai desert safari"
                          placeholderTextColor="#475569"
                          value={newKeyword}
                          onChangeText={setNewKeyword}
                        />
                        <TouchableOpacity
                          style={styles.addKwBtn}
                          onPress={handleAddKeyword}
                          disabled={savingKeyword || !newKeyword.trim()}
                        >
                          {savingKeyword ? (
                            <ActivityIndicator size="small" color="#040508" />
                          ) : (
                            <Text style={styles.addKwBtnText}>＋ Add</Text>
                          )}
                        </TouchableOpacity>
                      </View>

                      <View style={styles.keywordsList}>
                        {trackedKeywords.map((kw, i) => {
                          const check = audit?.keywordChecks?.find((c) => c.keyword.toLowerCase() === kw.toLowerCase());
                          const isFound = check ? check.found : true;
                          return (
                            <View key={i} style={styles.keywordItem}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.keywordText}>{kw}</Text>
                                <Text style={[styles.keywordStatus, { color: isFound ? '#10b981' : '#f59e0b' }]}>
                                  {isFound ? '✅ Found on Homepage' : '⚠️ Missing in Title/Meta'}
                                </Text>
                              </View>
                              <TouchableOpacity
                                style={styles.kwDeleteBtn}
                                onPress={() => handleDeleteKeyword(kw)}
                              >
                                <Text style={{ color: '#ef4444', fontSize: 13, fontWeight: '700' }}>✕</Text>
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                        {trackedKeywords.length === 0 && (
                          <Text style={styles.noKeywordsText}>No keywords tracked yet. Add your target keywords above!</Text>
                        )}
                      </View>
                    </View>

                    {/* Internal Crawled Pages */}
                    <View style={styles.pagesCard}>
                      <Text style={styles.sectionHeading}>🗂️ Crawled Internal Pages ({crawledPages.length})</Text>
                      <View style={styles.pagesList}>
                        {crawledPages.map((page, i) => (
                          <View key={i} style={styles.pageItem}>
                            <View style={styles.pageItemHeader}>
                              <View style={[styles.statusPill, { backgroundColor: (page.status || 200) < 400 ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)' }]}>
                                <Text style={[styles.statusPillText, { color: (page.status || 200) < 400 ? '#10b981' : '#ef4444' }]}>
                                  {page.status || 200}
                                </Text>
                              </View>
                              <Text style={styles.pagePath} numberOfLines={1}>
                                {page.path || page.url}
                              </Text>
                            </View>
                            {page.title ? (
                              <Text style={styles.pageTitle} numberOfLines={1}>
                                {page.title}
                              </Text>
                            ) : null}
                            <View style={styles.pageMetaRow}>
                              <Text style={styles.pageMetaText}>{page.wordCount || 0} words</Text>
                              {page.isOrphan ? (
                                <Text style={[styles.pageMetaText, { color: '#ef4444' }]}>• Orphan Page</Text>
                              ) : null}
                            </View>
                          </View>
                        ))}
                        {crawledPages.length === 0 && (
                          <Text style={styles.noPagesText}>No crawled internal pages recorded.</Text>
                        )}
                      </View>
                    </View>
                  </View>
                )}

                {/* ═════════════════ TAB 6: KEYWORD RESEARCH ═════════════════ */}
                {activeTab === 'keywords' && (
                  <View style={styles.tabContent}>
                    <View style={styles.kwResearchActionRow}>
                      <TouchableOpacity
                        style={[styles.kwResearchBtn, { flex: 1 }]}
                        onPress={handleRunKwResearch}
                        disabled={runningKwResearch}
                        activeOpacity={0.8}
                      >
                        {runningKwResearch ? (
                          <ActivityIndicator size="small" color="#040508" />
                        ) : (
                          <Text style={styles.kwResearchBtnText}>🤖 AI Research</Text>
                        )}
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.kwRefreshBtn, { flex: 1 }]}
                        onPress={handleRefreshRankings}
                        disabled={refreshingRankings}
                        activeOpacity={0.8}
                      >
                        {refreshingRankings ? (
                          <ActivityIndicator size="small" color="#00f2fe" />
                        ) : (
                          <Text style={styles.kwRefreshBtnText}>↻ Refresh Rankings</Text>
                        )}
                      </TouchableOpacity>
                    </View>

                    {loadingKwResearch && (
                      <View style={styles.kwLoadingBox}>
                        <ActivityIndicator size="small" color="#00f2fe" />
                        <Text style={styles.kwLoadingText}>Loading keyword data...</Text>
                      </View>
                    )}

                    {!loadingKwResearch && !keywordResearchData && (
                      <View style={styles.kwEmptyBox}>
                        <Text style={{ fontSize: 36, marginBottom: 10 }}>🔍</Text>
                        <Text style={styles.kwEmptyTitle}>No Keyword Research Yet</Text>
                        <Text style={styles.kwEmptySub}>
                          Tap "🤖 AI Research" to let Gemini AI discover the best ranking keywords for{' '}
                          {siteDetails?.domain || 'your site'}.
                        </Text>
                      </View>
                    )}

                    {!loadingKwResearch && keywordResearchData && (
                      <>
                        <View style={styles.kwMetaCard}>
                          <View style={styles.kwMetaRow}>
                            <View style={styles.kwMetaPill}>
                              <Text style={styles.kwMetaVal}>
                                {(keywordResearchData.keywords || []).length}
                              </Text>
                              <Text style={styles.kwMetaLbl}>Keywords</Text>
                            </View>
                            <View style={styles.kwMetaPill}>
                              <Text style={styles.kwMetaVal}>
                                {(keywordResearchData.keywords || []).filter((k: any) => k.position && k.position <= 10).length}
                              </Text>
                              <Text style={styles.kwMetaLbl}>Top 10</Text>
                            </View>
                            <View style={styles.kwMetaPill}>
                              <Text style={styles.kwMetaVal}>
                                {(keywordResearchData.competitors || []).length}
                              </Text>
                              <Text style={styles.kwMetaLbl}>Competitors</Text>
                            </View>
                            <View style={styles.kwMetaPill}>
                              <Text style={styles.kwMetaVal}>
                                {keywordResearchData.updatedAt
                                  ? new Date(keywordResearchData.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
                                  : '—'}
                              </Text>
                              <Text style={styles.kwMetaLbl}>Updated</Text>
                            </View>
                          </View>
                        </View>

                        <View style={styles.kwListCard}>
                          <Text style={styles.sectionHeading}>📊 Keyword Rankings</Text>
                          <Text style={styles.settingsSub}>AI-estimated SERP positions across target queries.</Text>
                          <View style={styles.kwListHeader}>
                            <Text style={[styles.kwColText, { flex: 3 }]}>Keyword</Text>
                            <Text style={[styles.kwColText, { width: 50, textAlign: 'center' }]}>Pos</Text>
                            <Text style={[styles.kwColText, { width: 60, textAlign: 'center' }]}>Diff</Text>
                          </View>
                          {(keywordResearchData.keywords || []).length === 0 ? (
                            <Text style={styles.kwEmptySub}>No keyword data. Run AI Research first.</Text>
                          ) : (
                            (keywordResearchData.keywords || []).map((kw: any, i: number) => {
                              const pos = kw.position;
                              const posColor = !pos ? '#475569' : pos <= 3 ? '#10b981' : pos <= 10 ? '#38bdf8' : pos <= 30 ? '#f59e0b' : '#ef4444';
                              const diff = kw.difficulty;
                              const diffColor = !diff ? '#475569' : diff <= 30 ? '#10b981' : diff <= 60 ? '#f59e0b' : '#ef4444';
                              return (
                                <View key={i} style={styles.kwRow}>
                                  <View style={{ flex: 3 }}>
                                    <Text style={styles.kwRowKeyword} numberOfLines={1}>
                                      {kw.keyword || kw.term || kw.query}
                                    </Text>
                                    {kw.volume ? (
                                      <Text style={styles.kwRowVolume}>~{kw.volume.toLocaleString()} / mo</Text>
                                    ) : null}
                                  </View>
                                  <View style={[styles.kwPosBadge, { width: 50, backgroundColor: posColor + '20', borderColor: posColor + '50' }]}>
                                    <Text style={[styles.kwPosText, { color: posColor }]}>{pos ? `#${pos}` : '—'}</Text>
                                  </View>
                                  <View style={[styles.kwPosBadge, { width: 60, backgroundColor: diffColor + '20', borderColor: diffColor + '50' }]}>
                                    <Text style={[styles.kwPosText, { color: diffColor }]}>{diff ? `${diff}/100` : '—'}</Text>
                                  </View>
                                </View>
                              );
                            })
                          )}
                        </View>

                        {(keywordResearchData.competitors || []).length > 0 && (
                          <View style={styles.kwListCard}>
                            <Text style={styles.sectionHeading}>🏁 Competitor Sites</Text>
                            {(keywordResearchData.competitors || []).map((comp: any, i: number) => (
                              <View key={i} style={styles.kwCompRow}>
                                <Text style={styles.kwCompDomain} numberOfLines={1}>
                                  {comp.url || comp.domain}
                                </Text>
                                {comp.score != null && (
                                  <Text style={styles.kwCompScore}>Score: {comp.score}</Text>
                                )}
                              </View>
                            ))}
                          </View>
                        )}

                        {(keywordResearchData.ideas || keywordResearchData.seeds || []).length > 0 && (
                          <View style={styles.kwListCard}>
                            <Text style={styles.sectionHeading}>💡 Keyword Ideas</Text>
                            <Text style={styles.settingsSub}>Suggested keywords to target for growth.</Text>
                            <View style={styles.kwIdeaWrap}>
                              {(keywordResearchData.ideas || keywordResearchData.seeds || []).map((idea: any, i: number) => (
                                <View key={i} style={styles.kwIdeaPill}>
                                  <Text style={styles.kwIdeaText}>
                                    {typeof idea === 'string' ? idea : (idea.keyword || idea.term)}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          </View>
                        )}
                      </>
                    )}
                  </View>
                )}

              </ScrollView>
            )}
          </View>
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>🔍</Text>
            <Text style={styles.emptyTitle}>No Websites Audited Yet</Text>
            <Text style={styles.emptySub}>
              Enter any domain above (e.g. thefalcontour.com) to run a comprehensive autonomous SEO diagnostics audit.
            </Text>
          </View>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#040508' },
  loadingText: { color: '#38bdf8', marginTop: 14, fontSize: 13, fontWeight: '600' },
  inputCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.15)',
    marginBottom: 14,
  },
  inputCardHeader: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 12 },
  cardIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#131826',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  inputCardTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 2 },
  inputCardSub: { fontSize: 11, color: '#64748b', lineHeight: 15 },
  inputRow: { flexDirection: 'row', gap: 8 },
  urlInput: {
    flex: 1,
    backgroundColor: '#131826',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  auditBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  auditBtnText: { color: '#040508', fontWeight: '900', fontSize: 13 },
  sitesSwitcherWrap: { marginBottom: 14 },
  sitesScroll: { gap: 8 },
  siteTab: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d111b',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1a2236',
    gap: 8,
  },
  siteTabSelected: {
    borderColor: 'rgba(0, 242, 254, 0.4)',
    backgroundColor: '#131826',
  },
  siteDomain: { color: '#64748b', fontSize: 13, fontWeight: '600', maxWidth: 140 },
  miniScoreBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  miniScoreText: { fontSize: 11, fontWeight: '800' },
  workspaceContainer: { gap: 12 },
  siteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  siteHeading: { fontSize: 17, fontWeight: '900', color: '#f8fafc' },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  siteSubUrl: { fontSize: 11, color: '#64748b', marginTop: 2 },
  siteActionButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reAuditBtn: {
    backgroundColor: '#131826',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  reAuditBtnText: { color: '#38bdf8', fontSize: 11, fontWeight: '800' },
  deleteSiteBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  deleteSiteBtnText: { color: '#ef4444', fontSize: 12, fontWeight: '800' },
  tabBar: {
    height: 50,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1a2236',
    flexGrow: 0,
  },
  tabBarContent: {
    padding: 4,
    gap: 6,
    alignItems: 'center',
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 9,
    gap: 6,
  },
  tabBtnActive: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
  },
  tabBtnText: { color: '#64748b', fontSize: 12.5, fontWeight: '700' },
  tabBtnTextActive: { color: '#00f2fe', fontWeight: '900' },
  tabCountBadge: {
    backgroundColor: 'rgba(239, 68, 68, 0.18)',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabCountBadgeText: { color: '#f87171', fontSize: 9.5, fontWeight: '800' },
  detailsLoading: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 30,
    gap: 8,
  },
  detailsLoadingText: { color: '#38bdf8', fontSize: 12, fontWeight: '600' },
  tabContent: { gap: 12 },
  scoreHeroCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.15)',
    gap: 16,
  },
  scoreHeroLeft: {},
  scoreHeroLabel: { fontSize: 9, fontWeight: '800', color: '#64748b', letterSpacing: 0.5 },
  scoreNumberRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 2 },
  scoreHeroNumber: { fontSize: 44, fontWeight: '900' },
  scoreHeroMax: { fontSize: 14, color: '#475569', marginLeft: 4, fontWeight: '700' },
  statusBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  statusBadgeText: { fontSize: 10, fontWeight: '800' },
  auditedAtText: { fontSize: 10, color: '#475569', marginTop: 6 },
  pillarsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillarItem: {
    width: '48%',
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  pillarVal: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  pillarLbl: { fontSize: 11, color: '#64748b', marginTop: 1 },
  pillarBar: {
    height: 4,
    backgroundColor: '#040508',
    borderRadius: 2,
    marginTop: 6,
    overflow: 'hidden',
  },
  pillarBarFill: { height: '100%', borderRadius: 2 },
  serpCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionHeading: { fontSize: 13, fontWeight: '800', color: '#f8fafc' },
  sectionSubBadge: { fontSize: 10, color: '#64748b', fontWeight: '700' },
  serpBox: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  serpHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  serpFaviconWrap: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  serpDomainText: { fontSize: 12, color: '#202124', fontWeight: '600' },
  serpCrumbText: { fontSize: 10, color: '#5f6368' },
  serpTitleText: { fontSize: 15, color: '#1a0dab', fontWeight: '700', lineHeight: 18, marginBottom: 3 },
  serpSnippetText: { fontSize: 12, color: '#4d5156', lineHeight: 16 },
  signalsCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  cwvGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  cwvPill: {
    width: '31%',
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  cwvVal: { fontSize: 13, fontWeight: '800', color: '#f8fafc' },
  cwvLbl: { fontSize: 9.5, color: '#64748b', marginTop: 2 },
  signalsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  signalPill: {
    width: '31%',
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  signalVal: { fontSize: 12, fontWeight: '800', color: '#f8fafc' },
  signalLbl: { fontSize: 9.5, color: '#64748b', marginTop: 2, textAlign: 'center' },
  settingsCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  settingsSub: { fontSize: 11, color: '#64748b', lineHeight: 15, marginTop: 2, marginBottom: 10 },
  freqRow: { flexDirection: 'row', gap: 8 },
  freqChip: {
    flex: 1,
    backgroundColor: '#131826',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  freqChipActive: { backgroundColor: 'rgba(0, 242, 254, 0.12)', borderColor: '#00f2fe' },
  freqChipText: { fontSize: 11, color: '#64748b', fontWeight: '700' },
  freqChipTextActive: { color: '#00f2fe', fontWeight: '800' },
  filterSection: { marginBottom: 6 },
  filterTitle: { fontSize: 11, fontWeight: '800', color: '#64748b', marginBottom: 4 },
  filterChipsRow: { gap: 6 },
  filterChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  filterChipActive: { backgroundColor: 'rgba(0, 242, 254, 0.15)', borderColor: '#00f2fe' },
  filterChipText: { color: '#64748b', fontSize: 10.5, fontWeight: '700' },
  filterChipTextActive: { color: '#00f2fe', fontWeight: '800' },
  issuesList: { gap: 8, marginTop: 6 },
  issueItem: {
    backgroundColor: '#0d111b',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.1)',
    borderLeftWidth: 3.5,
  },
  issueTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  severityBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  severityText: { fontSize: 9, fontWeight: '800' },
  issueCategory: { fontSize: 10, color: '#64748b', fontWeight: '700' },
  issueText: { color: '#e2e8f0', fontSize: 12, lineHeight: 16 },
  fixBox: {
    backgroundColor: '#131826',
    borderRadius: 8,
    padding: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.15)',
  },
  fixLabel: { fontSize: 10, fontWeight: '800', color: '#00f2fe', marginBottom: 2 },
  fixText: { fontSize: 11, color: '#94a3b8', lineHeight: 15 },
  noIssuesBox: { alignItems: 'center', paddingVertical: 30 },
  noIssuesText: { color: '#10b981', fontSize: 13, fontWeight: '700' },

  // ── Problems Collector Tab Styles ──
  problemsHeroCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    marginBottom: 6,
  },
  actionPillBtn: {
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    borderWidth: 1,
    borderColor: '#38bdf8',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
  },
  actionPillBtnText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#38bdf8',
  },
  problemsHeroTitle: { fontSize: 15, fontWeight: '900', color: '#f8fafc' },
  problemsCountPill: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  problemsCountPillText: { fontSize: 10, fontWeight: '800', color: '#ef4444' },
  problemsHeroSub: { fontSize: 11.5, color: '#94a3b8', lineHeight: 16, marginBottom: 10 },
  problemsSourceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  problemsSourceChip: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  problemsSourceChipText: { fontSize: 9.5, fontWeight: '700', color: '#cbd5e1' },

  problemCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    borderLeftWidth: 4,
    marginBottom: 2,
  },
  problemCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  problemSourceBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  problemSourceBadgeText: { fontSize: 9, fontWeight: '800', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5 },
  problemTitleText: { fontSize: 13.5, fontWeight: '800', color: '#f8fafc', lineHeight: 18, marginBottom: 4 },
  problemDescText: { fontSize: 12, color: '#94a3b8', lineHeight: 17, marginBottom: 10 },

  problemImpactBox: {
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.18)',
    borderRadius: 8,
    padding: 9,
    marginBottom: 8,
  },
  problemImpactLabel: { fontSize: 10, fontWeight: '800', color: '#f87171', marginBottom: 2 },
  problemImpactText: { fontSize: 11.5, color: '#fecaca', lineHeight: 16 },

  problemFixBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.2)',
    borderRadius: 8,
    padding: 9,
  },
  problemFixLabel: { fontSize: 10, fontWeight: '800', color: '#34d399', marginBottom: 2 },
  problemFixText: { fontSize: 11.5, color: '#a7f3d0', lineHeight: 16 },

  actionPlanCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.25)',
  },
  actionPlanHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  actionPlanTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc' },
  actionPlanSub: { fontSize: 11, color: '#64748b', marginTop: 2, lineHeight: 15 },
  planGenBtn: {
    backgroundColor: '#00f2fe',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  planGenBtnText: { color: '#040508', fontSize: 11, fontWeight: '900' },
  planContentBox: {
    backgroundColor: '#131826',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.2)',
  },
  planText: { color: '#f1f5f9', fontSize: 12.5, lineHeight: 19 },
  planEmptyState: { alignItems: 'center', paddingVertical: 36 },
  planEmptyTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 4 },
  planEmptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', maxWidth: 260, lineHeight: 16 },
  chatHeader: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
    backgroundColor: '#090d16',
  },
  chatHeaderTitle: { fontSize: 14, fontWeight: '800', color: '#f8fafc' },
  liveIndicator: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10b981' },
  chatHeaderSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  chatEmpty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40 },
  chatEmptyText: { color: '#64748b', fontSize: 12, textAlign: 'center', maxWidth: 220 },
  chatBubble: {
    maxWidth: '85%',
    borderRadius: 12,
    padding: 10,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#090d16',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  bubbleRole: { fontSize: 10, fontWeight: '800', color: '#64748b', marginBottom: 2 },
  bubbleText: { fontSize: 12, color: '#f8fafc', lineHeight: 17 },
  quickPromptsRow: { paddingHorizontal: 12, paddingVertical: 8, gap: 6, backgroundColor: '#090d16' },
  quickPromptPill: {
    backgroundColor: '#131826',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  quickPromptText: { color: '#38bdf8', fontSize: 11, fontWeight: '700' },
  chatInputRow: {
    flexDirection: 'row',
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#131826',
    gap: 8,
    alignItems: 'center',
    backgroundColor: '#090d16',
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#131826',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: '#f8fafc',
    fontSize: 12,
    maxHeight: 70,
  },
  chatSendBtn: {
    backgroundColor: '#00f2fe',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  chatSendBtnText: { color: '#040508', fontWeight: '800', fontSize: 12 },
  keywordsCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  addKeywordRow: { flexDirection: 'row', gap: 8, marginVertical: 10 },
  keywordInput: {
    flex: 1,
    backgroundColor: '#131826',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: '#f8fafc',
    fontSize: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  addKwBtn: {
    backgroundColor: '#00f2fe',
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addKwBtnText: { color: '#040508', fontWeight: '800', fontSize: 12 },
  keywordsList: { gap: 6 },
  keywordItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  keywordText: { color: '#f8fafc', fontSize: 13, fontWeight: '700' },
  keywordStatus: { fontSize: 10, fontWeight: '700', marginTop: 1 },
  kwDeleteBtn: { padding: 6 },
  noKeywordsText: { color: '#64748b', fontSize: 11, textAlign: 'center', paddingVertical: 10 },
  pagesCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  pagesList: { gap: 8, marginTop: 10 },
  pageItem: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  pageItemHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  statusPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  statusPillText: { fontSize: 9.5, fontWeight: '800' },
  pagePath: { color: '#00f2fe', fontSize: 12, fontWeight: '700', flex: 1 },
  pageTitle: { color: '#94a3b8', fontSize: 11, marginBottom: 4 },
  pageMetaRow: { flexDirection: 'row', gap: 8 },
  pageMetaText: { color: '#475569', fontSize: 10 },
  noPagesText: { color: '#64748b', fontSize: 11, textAlign: 'center', paddingVertical: 10 },
  badgePill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 5 },
  badgeText: { fontSize: 9.5, fontWeight: '800' },
  emptyState: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 44, marginBottom: 10 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 6, maxWidth: 260, lineHeight: 16 },

  // ── Keyword Research Tab ──
  kwResearchActionRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  kwResearchBtn: {
    backgroundColor: '#00f2fe',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kwResearchBtnText: { color: '#040508', fontWeight: '900', fontSize: 13 },
  kwRefreshBtn: {
    backgroundColor: '#131826',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
  },
  kwRefreshBtnText: { color: '#00f2fe', fontWeight: '800', fontSize: 13 },
  kwLoadingBox: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  kwLoadingText: { color: '#38bdf8', fontSize: 12, fontWeight: '600' },
  kwEmptyBox: { alignItems: 'center', paddingVertical: 40 },
  kwEmptyTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 6 },
  kwEmptySub: { fontSize: 12, color: '#64748b', textAlign: 'center', maxWidth: 260, lineHeight: 16 },
  kwMetaCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.12)',
    marginBottom: 4,
  },
  kwMetaRow: { flexDirection: 'row', justifyContent: 'space-between' },
  kwMetaPill: { alignItems: 'center', flex: 1 },
  kwMetaVal: { fontSize: 18, fontWeight: '900', color: '#f8fafc' },
  kwMetaLbl: { fontSize: 9.5, color: '#64748b', fontWeight: '700', marginTop: 2 },
  kwListCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.1)',
    gap: 8,
  },
  kwListHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#1a2236',
    marginBottom: 4,
  },
  kwColText: { fontSize: 10, fontWeight: '800', color: '#475569' },
  kwRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.04)',
    gap: 6,
  },
  kwRowKeyword: { fontSize: 12.5, fontWeight: '700', color: '#f8fafc' },
  kwRowVolume: { fontSize: 9.5, color: '#64748b', marginTop: 1 },
  kwPosBadge: {
    borderRadius: 7,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  kwPosText: { fontSize: 10.5, fontWeight: '800' },
  kwCompRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.04)',
  },
  kwCompDomain: { flex: 1, fontSize: 12, color: '#38bdf8', fontWeight: '600' },
  kwCompScore: { fontSize: 11, color: '#64748b', fontWeight: '700' },
  kwIdeaWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 4 },
  kwIdeaPill: {
    backgroundColor: 'rgba(56, 189, 248, 0.1)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
  },
  kwIdeaText: { fontSize: 11.5, color: '#38bdf8', fontWeight: '600' },
});

