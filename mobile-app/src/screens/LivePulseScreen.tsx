import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Modal,
  Alert,
  Animated,
  Easing,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getLivePulse,
  triggerHackathonDiscovery,
  saveDiscoveredHackathon,
  dismissDiscoveredHackathon,
  parseHackathonInfo,
  addHackathon,
  DiscoveredHackathon,
  DiscoveryMeta,
} from '../lib/api';
import { getCached, setCache, clearCachePrefix } from '../lib/cache';

// ── Platform badge config ────────────────────────────────
const PLATFORM_CONFIG: Record<string, { label: string; color: string }> = {
  devpost:  { label: 'Devpost',  color: '#00a8cc' },
  unstop:   { label: 'Unstop',   color: '#8b5cf6' },
  devfolio: { label: 'Devfolio', color: '#3b82f6' },
};

const TAG_COLORS: Record<string, string> = {
  'AI/ML':       '#f59e0b',
  'Web Dev':     '#06b6d4',
  'DSA':         '#a78bfa',
  'App Dev':     '#34d399',
  'Automation':  '#f97316',
  'Cloud':       '#38bdf8',
  'Open Source': '#4ade80',
};

function getTagColor(tag: string) {
  for (const key of Object.keys(TAG_COLORS)) {
    if (tag.toLowerCase().includes(key.toLowerCase())) return TAG_COLORS[key];
  }
  return '#64748b';
}

function formatDeadline(ts: number | null | undefined) {
  if (!ts) return null;
  const diff = ts - Date.now();
  if (diff < 0) return 'Expired';
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
  if (days === 0) return 'Today!';
  if (days === 1) return '1 day left';
  if (days <= 7) return `${days} days left`;
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function formatNextRunCountdown(ts: number | null | undefined) {
  if (!ts) return null;
  const diff = ts - Date.now();
  if (diff <= 0) return 'Auto-scan due';
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  if (days > 0) return `⏳ Next scan in ${days}d ${hours}h`;
  return `⏳ Next scan in ${hours}h`;
}

// Scanning tip messages shown during the long search
const SCAN_TIPS = [
  '🕸️  Crawling Devpost for open hackathons...',
  '🔎  Scanning Unstop — filtering CSE-only events...',
  '🛠️  Checking Devfolio for upcoming challenges...',
  '🤖  AI is reviewing relevance for your field...',
  '📊  Ranking by deadline & prize pool...',
  '✅  Almost done — picking your best 10 matches...',
];

export default function LivePulseScreen() {
  const insets = useSafeAreaInsets();

  const [hackathons, setHackathons]       = useState<DiscoveredHackathon[]>([]);
  const [meta, setMeta]                   = useState<DiscoveryMeta>({});
  const [loading, setLoading]             = useState(true);
  const [refreshing, setRefreshing]       = useState(false);
  const [scanning, setScanning]           = useState(false);
  const [scanTipIndex, setScanTipIndex]   = useState(0);
  const scanTimerRef                      = useRef<ReturnType<typeof setInterval> | null>(null);

  // Detail modal
  const [selected, setSelected]           = useState<DiscoveredHackathon | null>(null);
  const [modalVisible, setModalVisible]   = useState(false);
  const [actionLoading, setActionLoading] = useState<'save' | 'register' | 'dismiss' | null>(null);

  // Quick Paste & Add Manual Hackathon Modal
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [rawText, setRawText]                 = useState('');
  const [parsingRaw, setParsingRaw]           = useState(false);
  const [manualTitle, setManualTitle]         = useState('');
  const [manualLink, setManualLink]           = useState('');
  const [manualPrize, setManualPrize]         = useState('');
  const [addingManual, setAddingManual]       = useState(false);

  // Pulsing animation for the CTA button
  const pulseAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.04, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
        Animated.timing(pulseAnim, { toValue: 1,    duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  // ── Load cached discovery results ──────────────────────
  const loadData = useCallback(async (forceRefresh = false) => {
    try {
      // 5-minute in-memory cache — avoids Firestore reads on every screen focus
      const PULSE_TTL = 5 * 60 * 1000;
      if (!forceRefresh) {
        const cached = getCached<any>('live_pulse', PULSE_TTL);
        if (cached) {
          setHackathons(cached.hackathons || []);
          setMeta(cached.meta || {});
          setLoading(false);
          setRefreshing(false);
          return;
        }
      }
      const res = await getLivePulse();
      setHackathons(res.hackathons || []);
      setMeta(res.meta || {});
      setCache('live_pulse', { hackathons: res.hackathons || [], meta: res.meta || {} });
    } catch (e) {
      console.error('[LivePulse] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  useEffect(() => {
    return () => {
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, []);

  // ── Scan tip rotation during scanning ──────────────────
  function startScanTips() {
    setScanTipIndex(0);
    scanTimerRef.current = setInterval(() => {
      setScanTipIndex((prev) => (prev + 1) % SCAN_TIPS.length);
    }, 2500);
  }

  function stopScanTips() {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  }

  // ── Main scan trigger ───────────────────────────────────
  async function handleFind() {
    setScanning(true);
    startScanTips();
    try {
      const result = await triggerHackathonDiscovery();
      clearCachePrefix('live_pulse');   // fresh scan — invalidate cached data
      clearCachePrefix('hackathons');   // also invalidate hackathons screen cache
      await loadData(true);             // force-reload from Firestore
      if (result.skipped) {
        // Already have fresh results — just show them
      } else {
        const added = result.added ?? 0;
        if (added === 0) {
          Alert.alert('No New Hackathons', 'No new CSE hackathons found right now. Try again in a few days!');
        }
      }
    } catch (e: any) {
      Alert.alert('Search Failed', e.message || 'Could not search platforms. Check your connection and try again.');
    } finally {
      stopScanTips();
      setScanning(false);
    }
  }

  // ── Modal helpers ───────────────────────────────────────
  function openDetail(item: DiscoveredHackathon) {
    setSelected(item);
    setModalVisible(true);
  }

  function closeModal() {
    setModalVisible(false);
    setSelected(null);
    setActionLoading(null);
  }

  async function handleSave(participating: boolean) {
    if (!selected) return;
    setActionLoading(participating ? 'register' : 'save');
    try {
      await saveDiscoveredHackathon(selected.id, participating);
      setHackathons((prev) => prev.filter((h) => h.id !== selected.id));
      closeModal();
      Alert.alert(
        participating ? '🎉 Registered!' : '✅ Saved!',
        participating
          ? `"${selected.title}" added to your Hackathon Workspace!`
          : `"${selected.title}" saved to your list.`
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not save.');
      setActionLoading(null);
    }
  }

  async function handleDismiss() {
    if (!selected) return;
    setActionLoading('dismiss');
    try {
      await dismissDiscoveredHackathon(selected.id);
      setHackathons((prev) => prev.filter((h) => h.id !== selected.id));
      closeModal();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not dismiss.');
      setActionLoading(null);
    }
  }

  // ── AI Auto-Parse Raw Content ────────────────────────────
  async function handleParseRawText() {
    if (!rawText.trim() || parsingRaw) return;
    setParsingRaw(true);
    try {
      const res = await parseHackathonInfo(rawText.trim());
      if (res.parsed) {
        if (res.parsed.title) setManualTitle(res.parsed.title);
        if (res.parsed.link) setManualLink(res.parsed.link);
        if (res.parsed.prize) setManualPrize(res.parsed.prize);
        Alert.alert('✨ AI Parsed', 'Hackathon details successfully extracted from text!');
      }
    } catch (e: any) {
      Alert.alert('Parsing Failed', e.message || 'Could not auto-extract fields. Please fill manually.');
    } finally {
      setParsingRaw(false);
    }
  }

  // ── Save Manual Hackathon ───────────────────────────────
  async function handleCreateManualHackathon() {
    if (!manualTitle.trim()) {
      Alert.alert('Required', 'Please enter a hackathon name.');
      return;
    }
    setAddingManual(true);
    try {
      await addHackathon({
        title: manualTitle.trim(),
        link: manualLink.trim() || undefined,
        prize: manualPrize.trim() || undefined,
        status: 'active',
        tracking: true,
      });
      // Add immediately to local cards
      const newCard: DiscoveredHackathon = {
        id: 'manual-' + Date.now(),
        title: manualTitle.trim(),
        platform: 'devpost',
        link: manualLink.trim() || '',
        summary: `Custom Tracked Event. Prize: ${manualPrize.trim() || 'N/A'}`,
        prize: manualPrize.trim() || 'TBD',
        status: 'saved',
      };
      setHackathons((prev) => [newCard, ...prev]);
      setManualTitle('');
      setManualLink('');
      setManualPrize('');
      setRawText('');
      setAddModalVisible(false);
      clearCachePrefix('live_pulse');
      Alert.alert('✅ Saved!', 'Hackathon added to your radar!');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add event');
    } finally {
      setAddingManual(false);
    }
  }

  // ── Loading skeleton ────────────────────────────────────
  if (loading && !hackathons.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#8b5cf6" />
        <Text style={styles.loadingText}>Loading Hackathon Radar...</Text>
      </View>
    );
  }

  const hasResults = hackathons.length > 0;

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: insets.bottom + 48,
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadData(true); }}
            tintColor="#8b5cf6"
          />
        }
      >
        {/* ── Hero Section ─────────────────────────────── */}
        <View style={styles.heroSection}>
          <View style={styles.heroBadgeRow}>
            <View style={styles.heroBadge}>
              <View style={styles.heroBadgeDot} />
              <Text style={styles.heroBadgeText}>CSE HACKATHON RADAR</Text>
            </View>
            <View style={styles.cycleBadge}>
              <Text style={styles.cycleBadgeText}>
                {meta.nextRunAt ? formatNextRunCountdown(meta.nextRunAt) : '4-Day Auto Cycle'}
              </Text>
            </View>
          </View>
          <Text style={styles.heroTitle}>Find Hackathons{'\n'}Made for You</Text>
          <Text style={styles.heroSub}>
            Searches Devpost, Unstop & Devfolio every 4 days with permanent de-duplication — filters only Web Dev, AI/ML, DSA & App Dev events.
          </Text>
        </View>

        {/* ── CTA Actions Row (Mobile-First) ───────────────────────────── */}
        {scanning ? (
          <View style={styles.scanningCard}>
            <ActivityIndicator size="small" color="#8b5cf6" style={{ marginBottom: 12 }} />
            <Text style={styles.scanningTitle}>Searching Hackathons...</Text>
            <Text style={styles.scanningTip}>{SCAN_TIPS[scanTipIndex]}</Text>
            <Text style={styles.scanningEta}>This usually takes about 2–3 minutes</Text>
          </View>
        ) : (
          <View style={styles.actionButtonsRow}>
            <Animated.View style={{ flex: 1, transform: [{ scale: pulseAnim }] }}>
              <TouchableOpacity
                style={styles.findBtn}
                onPress={handleFind}
                activeOpacity={0.85}
              >
                <Text style={styles.findBtnIcon}>🔍</Text>
                <Text style={styles.findBtnText}>Scan Platforms</Text>
              </TouchableOpacity>
            </Animated.View>

            <TouchableOpacity
              style={styles.quickAddBtn}
              onPress={() => setAddModalVisible(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.quickAddBtnText}>＋ Add / Paste</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Platform chips ───────────────────────────── */}
        <View style={styles.platformRow}>
          {['devpost', 'unstop', 'devfolio'].map((p) => {
            const pc = PLATFORM_CONFIG[p];
            return (
              <View key={p} style={[styles.platformChip, { borderColor: pc.color + '60' }]}>
                <View style={[styles.platformDot, { backgroundColor: pc.color }]} />
                <Text style={[styles.platformLabel, { color: pc.color }]}>{pc.label}</Text>
              </View>
            );
          })}
        </View>

        {/* ── Divider + count ──────────────────────────── */}
        {hasResults && (
          <View style={styles.resultHeader}>
            <Text style={styles.resultCount}>
              {hackathons.length} hackathon{hackathons.length !== 1 ? 's' : ''} found for you
            </Text>
            <View style={styles.resultDivider} />
          </View>
        )}

        {/* ── Empty state ───────────────────────────────── */}
        {!hasResults && !scanning && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>🏆</Text>
            <Text style={styles.emptyTitle}>No Hackathons Yet</Text>
            <Text style={styles.emptySub}>
              Tap the button above to search for CSE hackathons tailored to your field.
            </Text>
          </View>
        )}

        {/* ── Hackathon Cards ───────────────────────────── */}
        {hasResults && (
          <View style={styles.cardsList}>
            {hackathons.map((item) => {
              const pc = PLATFORM_CONFIG[item.platform] || { label: item.platform, color: '#64748b' };
              const deadlineLabel = formatDeadline(item.registrationDeadline);
              const isUrgent = item.registrationDeadline
                ? (item.registrationDeadline - Date.now()) < 3 * 24 * 3600000
                : false;

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.hackCard}
                  onPress={() => openDetail(item)}
                  activeOpacity={0.82}
                >
                  {/* Top row: platform + fee + deadline */}
                  <View style={styles.cardTopRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                      <View style={[styles.platformBadge, { backgroundColor: pc.color + '20', borderColor: pc.color + '50' }]}>
                        <Text style={[styles.platformBadgeText, { color: pc.color }]}>{pc.label}</Text>
                      </View>
                      <View style={[
                        styles.feeBadge,
                        (item.fee || 'Free Entry').toLowerCase().includes('free') ? styles.feeBadgeFree : styles.feeBadgePaid
                      ]}>
                        <Text style={[
                          styles.feeBadgeText,
                          (item.fee || 'Free Entry').toLowerCase().includes('free') ? { color: '#4ade80' } : { color: '#f59e0b' }
                        ]}>
                          {(item.fee || 'Free Entry').toLowerCase().includes('free') ? '🟢 FREE ENTRY' : `💳 ${(item.fee || 'PAID').toUpperCase()}`}
                        </Text>
                      </View>
                    </View>
                    {deadlineLabel && (
                      <View style={[styles.deadlinePill, isUrgent && styles.deadlinePillUrgent]}>
                        <Text style={[styles.deadlineText, isUrgent && { color: '#f43f5e' }]}>
                          ⏱ {deadlineLabel}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Title */}
                  <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>

                  {/* Summary */}
                  {item.summary ? (
                    <Text style={styles.cardSummary} numberOfLines={2}>{item.summary}</Text>
                  ) : null}

                  {/* What to Build highlight block */}
                  {item.whatToBuild ? (
                    <View style={styles.cardBuildBlock}>
                      <Text style={styles.cardBuildLabel}>🛠️ WHAT TO BUILD</Text>
                      <Text style={styles.cardBuildText} numberOfLines={2}>{item.whatToBuild}</Text>
                    </View>
                  ) : null}

                  {/* Quick Facts Strip: Mode/Location, Team, Seats */}
                  <View style={styles.cardFactsStrip}>
                    <View style={styles.factStripItem}>
                      <Text style={styles.factStripLabel}>Format</Text>
                      <Text style={styles.factStripVal} numberOfLines={1}>
                        {item.mode === 'offline' ? `📍 ${item.location || 'In-Person'}` : '🌐 Online / Virtual'}
                      </Text>
                    </View>
                    <View style={styles.factStripItem}>
                      <Text style={styles.factStripLabel}>Team</Text>
                      <Text style={styles.factStripVal} numberOfLines={1}>
                        👥 {item.teamSize || '1-4'}
                      </Text>
                    </View>
                    <View style={styles.factStripItem}>
                      <Text style={styles.factStripLabel}>Seats</Text>
                      <Text style={[styles.factStripVal, { color: '#4ade80' }]} numberOfLines={1}>
                        {item.seatsStatus || 'Open'}
                      </Text>
                    </View>
                  </View>

                  {/* Tags */}
                  {item.tags && item.tags.length > 0 && (
                    <View style={styles.tagsRow}>
                      {item.tags.slice(0, 3).map((tag, ti) => (
                        <View key={ti} style={[styles.tag, { backgroundColor: getTagColor(tag) + '18' }]}>
                          <Text style={[styles.tagText, { color: getTagColor(tag) }]}>{tag}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Footer: clean prize + tap hint */}
                  <View style={styles.cardFooter}>
                    <Text style={styles.cardPrize}>
                      💰 {(item.prize || 'Prizes & Recognition').replace(/<[^>]*>/g, '').trim()}
                    </Text>
                    <Text style={styles.viewDetails}>View Details →</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* ── Detail Modal ──────────────────────────────── */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeModal}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 20 }]}>
            {selected && (
              <>
                {/* Modal header */}
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    {(() => {
                      const pc = PLATFORM_CONFIG[selected.platform] || { label: selected.platform, color: '#64748b' };
                      return (
                        <View style={[styles.platformBadge, {
                          backgroundColor: pc.color + '20',
                          borderColor: pc.color + '50',
                          alignSelf: 'flex-start',
                          marginBottom: 8,
                        }]}>
                          <Text style={[styles.platformBadgeText, { color: pc.color }]}>{pc.label}</Text>
                        </View>
                      );
                    })()}
                    <Text style={styles.modalTitle}>{selected.title}</Text>
                  </View>
                  <TouchableOpacity onPress={closeModal} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                    <Text style={styles.modalClose}>✕</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                  {/* Tags */}
                  {selected.tags && selected.tags.length > 0 && (
                    <View style={[styles.tagsRow, { marginBottom: 14 }]}>
                      {selected.tags.map((tag, ti) => (
                        <View key={ti} style={[styles.tag, { backgroundColor: getTagColor(tag) + '18' }]}>
                          <Text style={[styles.tagText, { color: getTagColor(tag) }]}>{tag}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Summary */}
                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>📋 About this Hackathon</Text>
                    <Text style={styles.modalSectionText}>{selected.summary}</Text>
                  </View>

                  {/* What to Build Detailed Section */}
                  {selected.whatToBuild ? (
                    <View style={styles.modalBuildSection}>
                      <Text style={styles.modalBuildSectionTitle}>🛠️ What You Need to Build</Text>
                      <Text style={styles.modalBuildSectionText}>{selected.whatToBuild}</Text>
                    </View>
                  ) : null}

                  {/* Facts grid */}
                  <View style={styles.factsGrid}>
                    <View style={styles.factPill}>
                      <Text style={styles.factLabel}>PRIZE POOL</Text>
                      <Text style={[styles.factValue, { color: '#facc15' }]}>
                        💰 {(selected.prize || 'Prizes & Recognition').replace(/<[^>]*>/g, '').trim()}
                      </Text>
                    </View>

                    <View style={styles.factPill}>
                      <Text style={styles.factLabel}>ENTRY FEE</Text>
                      <Text style={[styles.factValue, (selected.fee || 'Free Entry').toLowerCase().includes('free') ? { color: '#4ade80' } : { color: '#f59e0b' }]}>
                        {(selected.fee || 'Free Entry').toLowerCase().includes('free') ? '🟢 Free Entry' : `💳 ${selected.fee || 'Paid'}`}
                      </Text>
                    </View>

                    <View style={styles.factPill}>
                      <Text style={styles.factLabel}>CERTIFICATES</Text>
                      <Text style={[styles.factValue, { color: selected.hasCertificates !== false ? '#4ade80' : '#94a3b8' }]}>
                        📜 {selected.certificatesInfo || (selected.hasCertificates !== false ? 'Yes (All Valid)' : 'No')}
                      </Text>
                    </View>

                    <View style={styles.factPill}>
                      <Text style={styles.factLabel}>LOCATION / FORMAT</Text>
                      <Text style={styles.factValue}>
                        {selected.mode === 'offline' ? `📍 ${selected.location || 'In-Person Venue'}` : '🌐 Online / Virtual'}
                      </Text>
                    </View>

                    <View style={styles.factPill}>
                      <Text style={styles.factLabel}>SEATS STATUS</Text>
                      <Text style={[styles.factValue, { color: '#4ade80' }]}>
                        🎟 {selected.seatsStatus || 'Open'}
                      </Text>
                    </View>

                    {selected.teamSize && selected.teamSize !== 'unknown' ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>TEAM SIZE</Text>
                        <Text style={styles.factValue}>👥 {selected.teamSize}</Text>
                      </View>
                    ) : null}

                    {selected.registrationDeadline ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>REG. DEADLINE</Text>
                        <Text style={[styles.factValue, { color: '#f59e0b' }]}>
                          ⏱ {formatDeadline(selected.registrationDeadline)}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Judging & Prize Basis */}
                  {selected.prizeBasis ? (
                    <View style={styles.modalJudgingSection}>
                      <Text style={styles.modalJudgingTitle}>⚖️ Judging & Prize Basis</Text>
                      <Text style={styles.modalJudgingText}>{selected.prizeBasis}</Text>
                    </View>
                  ) : null}

                  {/* Eligibility */}
                  {selected.eligibility ? (
                    <View style={styles.modalSection}>
                      <Text style={styles.modalSectionTitle}>✅ Who Can Participate</Text>
                      <Text style={styles.modalSectionText}>{selected.eligibility}</Text>
                    </View>
                  ) : null}

                  {/* Official link */}
                  <TouchableOpacity
                    style={styles.officialLinkBtn}
                    onPress={() => Linking.openURL(selected.link)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.officialLinkText}>🔗 Visit Official Portal & Register ↗</Text>
                  </TouchableOpacity>
                </ScrollView>

                {/* Action buttons */}
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.dismissBtn, actionLoading === 'dismiss' && { opacity: 0.6 }]}
                    onPress={handleDismiss}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'dismiss'
                      ? <ActivityIndicator size="small" color="#64748b" />
                      : <Text style={styles.dismissBtnText}>Not for me</Text>}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.saveBtn, actionLoading === 'save' && { opacity: 0.6 }]}
                    onPress={() => handleSave(false)}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'save'
                      ? <ActivityIndicator size="small" color="#f8fafc" />
                      : <Text style={styles.saveBtnText}>Save 📌</Text>}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.registerBtn, actionLoading === 'register' && { opacity: 0.6 }]}
                    onPress={() => handleSave(true)}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'register'
                      ? <ActivityIndicator size="small" color="#040508" />
                      : <Text style={styles.registerBtnText}>I'm In! 🎉</Text>}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* ── Quick Add / Paste Manual Hackathon Modal ─────── */}
      <Modal
        visible={addModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setAddModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 20, maxHeight: '88%' }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>⚡ Add Custom Hackathon</Text>
                <Text style={{ color: '#94a3b8', fontSize: 12, marginTop: 2 }}>
                  Paste hackathon text/notice or enter details manually
                </Text>
              </View>
              <TouchableOpacity onPress={() => setAddModalVisible(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* 1. Quick Smart Paste Box */}
              <View style={styles.pasteBoxCard}>
                <Text style={styles.pasteBoxLabel}>✨ Smart Paste (AI Auto-Fill):</Text>
                <TextInput
                  style={styles.pasteInput}
                  placeholder="Paste WhatsApp message, email, or rule snippet here..."
                  placeholderTextColor="#64748b"
                  multiline
                  numberOfLines={4}
                  value={rawText}
                  onChangeText={setRawText}
                />
                <TouchableOpacity
                  style={[styles.aiParseBtn, (!rawText.trim() || parsingRaw) && { opacity: 0.5 }]}
                  onPress={handleParseRawText}
                  disabled={!rawText.trim() || parsingRaw}
                  activeOpacity={0.8}
                >
                  {parsingRaw ? (
                    <ActivityIndicator size="small" color="#8b5cf6" />
                  ) : (
                    <Text style={styles.aiParseBtnText}>🤖 Auto-Extract Fields</Text>
                  )}
                </TouchableOpacity>
              </View>

              {/* 2. Structured Inputs */}
              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Hackathon Name *</Text>
                <TextInput
                  style={styles.fieldInput}
                  placeholder="e.g. Smart India Hackathon 2026"
                  placeholderTextColor="#64748b"
                  value={manualTitle}
                  onChangeText={setManualTitle}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Official Portal / Registration Link</Text>
                <TextInput
                  style={styles.fieldInput}
                  placeholder="https://devpost.com/..."
                  placeholderTextColor="#64748b"
                  value={manualLink}
                  onChangeText={setManualLink}
                  autoCapitalize="none"
                  keyboardType="url"
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Prize Pool / Rewards</Text>
                <TextInput
                  style={styles.fieldInput}
                  placeholder="e.g. ₹1,00,000 or Certificates & Trophies"
                  placeholderTextColor="#64748b"
                  value={manualPrize}
                  onChangeText={setManualPrize}
                />
              </View>

              <TouchableOpacity
                style={[styles.submitManualBtn, (!manualTitle.trim() || addingManual) && { opacity: 0.5 }]}
                onPress={handleCreateManualHackathon}
                disabled={!manualTitle.trim() || addingManual}
                activeOpacity={0.85}
              >
                {addingManual ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.submitManualBtnText}>🚀 Track Hackathon</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  content: { paddingTop: 20 },
  center: { flex: 1, backgroundColor: '#040508', justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#8b5cf6', marginTop: 14, fontSize: 13, fontWeight: '600' },

  // ── Hero ────────────────────────────────────────────────
  heroSection: {
    marginBottom: 28,
  },
  heroBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignSelf: 'flex-start',
    gap: 6,
  },
  heroBadgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#8b5cf6',
  },
  heroBadgeText: { fontSize: 10, fontWeight: '800', color: '#8b5cf6', letterSpacing: 0.8 },
  cycleBadge: {
    backgroundColor: 'rgba(250, 204, 21, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.25)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  cycleBadgeText: { fontSize: 10, fontWeight: '800', color: '#facc15' },
  heroTitle: {
    fontSize: 28,
    fontWeight: '900',
    color: '#f8fafc',
    lineHeight: 34,
    marginBottom: 8,
  },
  heroSub: {
    fontSize: 13,
    color: '#64748b',
    lineHeight: 19,
  },

  // ── CTA Button ─────────────────────────────────────────
  findBtn: {
    backgroundColor: '#8b5cf6',
    borderRadius: 18,
    paddingVertical: 18,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 16,
    shadowColor: '#8b5cf6',
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  findBtnIcon: { fontSize: 20 },
  findBtnText: { fontSize: 17, fontWeight: '900', color: '#fff', letterSpacing: 0.3 },

  // ── Scanning state ─────────────────────────────────────
  scanningCard: {
    backgroundColor: '#0d111b',
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
    marginBottom: 16,
  },
  scanningTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc', marginBottom: 8 },
  scanningTip: { fontSize: 13, color: '#8b5cf6', fontWeight: '600', textAlign: 'center', marginBottom: 6 },
  scanningEta: { fontSize: 11, color: '#475569', fontWeight: '500' },

  // ── Platform chips ─────────────────────────────────────
  platformRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 24,
  },
  platformChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  platformDot: { width: 5, height: 5, borderRadius: 3 },
  platformLabel: { fontSize: 11, fontWeight: '700' },

  // ── Result header ──────────────────────────────────────
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  resultCount: { fontSize: 12, color: '#64748b', fontWeight: '600' },
  resultDivider: { flex: 1, height: 1, backgroundColor: '#131826' },

  // ── Empty state ────────────────────────────────────────
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyEmoji: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: '#f8fafc', marginBottom: 6 },
  emptySub: { fontSize: 13, color: '#64748b', textAlign: 'center', lineHeight: 19 },

  // ── Cards ──────────────────────────────────────────────
  cardsList: { gap: 12 },
  hackCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.15)',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  platformBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  platformBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  feeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  feeBadgeFree: {
    backgroundColor: 'rgba(74, 222, 128, 0.15)',
    borderColor: 'rgba(74, 222, 128, 0.3)',
  },
  feeBadgePaid: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
  feeBadgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.4 },
  deadlinePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
  },
  deadlinePillUrgent: { backgroundColor: 'rgba(244, 63, 94, 0.1)' },
  deadlineText: { fontSize: 10, fontWeight: '700', color: '#f59e0b' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', lineHeight: 21, marginBottom: 5 },
  cardSummary: { fontSize: 12, color: '#94a3b8', lineHeight: 17, marginBottom: 8 },

  // What to Build Block in Card
  cardBuildBlock: {
    backgroundColor: 'rgba(139, 92, 246, 0.09)',
    borderLeftWidth: 3,
    borderLeftColor: '#8b5cf6',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 10,
  },
  cardBuildLabel: { fontSize: 9, fontWeight: '900', color: '#c084fc', letterSpacing: 0.6, marginBottom: 2 },
  cardBuildText: { fontSize: 12, color: '#f8fafc', lineHeight: 16 },

  // Quick Facts Strip in Card
  cardFactsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 10,
    gap: 8,
  },
  factStripItem: { flex: 1 },
  factStripLabel: { fontSize: 8, fontWeight: '800', color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 1 },
  factStripVal: { fontSize: 11, fontWeight: '700', color: '#f8fafc' },

  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 12 },
  tag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 5 },
  tagText: { fontSize: 10, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 10,
  },
  cardPrize: { fontSize: 13, color: '#facc15', fontWeight: '800' },
  cardMode: { fontSize: 11, color: '#38bdf8', fontWeight: '600' },
  viewDetails: { fontSize: 11, color: '#8b5cf6', fontWeight: '700' },

  // ── Modal ──────────────────────────────────────────────
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: '#0d111b',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
    maxHeight: '92%',
    paddingTop: 20,
    paddingHorizontal: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 16,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: '#f8fafc', lineHeight: 25, flex: 1 },
  modalClose: { fontSize: 18, color: '#475569', fontWeight: '700', paddingTop: 2 },
  modalBody: { maxHeight: 400 },
  modalSection: { marginBottom: 16 },
  modalSectionTitle: { fontSize: 11, fontWeight: '800', color: '#8b5cf6', marginBottom: 6, letterSpacing: 0.6 },
  modalSectionText: { fontSize: 13, color: '#cbd5e1', lineHeight: 20 },

  modalBuildSection: {
    backgroundColor: 'rgba(139, 92, 246, 0.1)',
    borderLeftWidth: 3,
    borderLeftColor: '#8b5cf6',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  modalBuildSectionTitle: { fontSize: 12, fontWeight: '900', color: '#c084fc', marginBottom: 4, letterSpacing: 0.5 },
  modalBuildSectionText: { fontSize: 13, color: '#f8fafc', lineHeight: 19 },

  modalJudgingSection: {
    backgroundColor: 'rgba(250, 204, 21, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(250, 204, 21, 0.2)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  modalJudgingTitle: { fontSize: 12, fontWeight: '900', color: '#facc15', marginBottom: 4 },
  modalJudgingText: { fontSize: 13, color: '#e2e8f0', lineHeight: 19 },
  factsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  factPill: {
    backgroundColor: '#131826',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
    minWidth: '45%',
  },
  factLabel: { fontSize: 9, color: '#64748b', fontWeight: '800', letterSpacing: 0.5, marginBottom: 2 },
  factValue: { fontSize: 13, fontWeight: '700', color: '#f8fafc' },
  officialLinkBtn: {
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.25)',
    marginBottom: 16,
  },
  officialLinkText: { color: '#8b5cf6', fontWeight: '700', fontSize: 13 },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 14,
  },
  dismissBtn: {
    flex: 1,
    backgroundColor: '#131826',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  dismissBtnText: { color: '#64748b', fontWeight: '700', fontSize: 12 },
  saveBtn: {
    flex: 1.3,
    backgroundColor: '#1e293b',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#8b5cf6',
  },
  saveBtnText: { color: '#8b5cf6', fontWeight: '800', fontSize: 12 },
  registerBtn: {
    flex: 1.5,
    backgroundColor: '#8b5cf6',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  registerBtnText: { color: '#fff', fontWeight: '800', fontSize: 12 },

  // ── Quick Add Actions & Modal ────────────────────────────
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  quickAddBtn: {
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    paddingVertical: 15,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#8b5cf6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickAddBtnText: { color: '#c084fc', fontWeight: '800', fontSize: 13 },
  pasteBoxCard: {
    backgroundColor: 'rgba(139, 92, 246, 0.08)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.25)',
    marginBottom: 16,
  },
  pasteBoxLabel: { color: '#c084fc', fontSize: 11, fontWeight: '800', marginBottom: 6 },
  pasteInput: {
    backgroundColor: '#0d111b',
    borderRadius: 10,
    padding: 10,
    color: '#f8fafc',
    fontSize: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
    minHeight: 70,
    textAlignVertical: 'top',
  },
  aiParseBtn: {
    backgroundColor: 'rgba(139, 92, 246, 0.2)',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#8b5cf6',
  },
  aiParseBtnText: { color: '#c084fc', fontSize: 11, fontWeight: '700' },
  inputGroup: { marginBottom: 14 },
  fieldLabel: { color: '#94a3b8', fontSize: 11, fontWeight: '700', marginBottom: 6 },
  fieldInput: {
    backgroundColor: '#0d111b',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  submitManualBtn: {
    backgroundColor: '#8b5cf6',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  submitManualBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
});
