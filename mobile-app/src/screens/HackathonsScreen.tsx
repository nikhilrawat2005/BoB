import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Modal,
  Alert,
  Animated,
  Easing,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  listHackathons,
  addHackathon,
  deleteHackathon,
  getHackathonDiscovery,
  triggerHackathonDiscovery,
  saveDiscoveredHackathon,
  dismissDiscoveredHackathon,
  HackathonItem,
  DiscoveredHackathon,
  DiscoveryMeta,
} from '../lib/api';
import { getCached, setCache, clearCache, clearCachePrefix } from '../lib/cache';

const PLATFORM_CONFIG: Record<string, { label: string; color: string }> = {
  devpost:  { label: 'Devpost',  color: '#6b93f8' },
  unstop:   { label: 'Unstop',   color: '#4f7df3' },
  devfolio: { label: 'Devfolio', color: '#93b4fa' },
};

const TAG_COLORS: Record<string, string> = {
  'AI/ML':       '#f59e0b',
  'Web Dev':     '#6b93f8',
  'DSA':         '#93b4fa',
  'App Dev':     '#22c55e',
  'Automation':  '#f59e0b',
  'Cloud':       '#6b93f8',
  'Open Source': '#22c55e',
  'Fintech':     '#4f7df3',
  'Healthcare':  '#22c55e',
};

function getTagColor(tag: string): string {
  return TAG_COLORS[tag] || '#93b4fa';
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
  if (days > 0) return `⏳ Auto-scan in ${days}d ${hours}h`;
  return `⏳ Auto-scan in ${hours}h`;
}

const SCAN_TIPS = [
  '🕸️  Crawling Devpost for open hackathons...',
  '🔎  Scanning Unstop — filtering CSE-only events...',
  '🛠️  Checking Devfolio for upcoming challenges...',
  '🤖  AI is parsing judging criteria & build scope...',
  '📊  Checking certificates & entry fee status...',
  '✅  Picking verified hackathons with zero duplicates...',
];

export default function HackathonsScreen() {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<'radar' | 'tracked'>('radar');

  const [discovered, setDiscovered] = useState<DiscoveredHackathon[]>([]);
  const [meta, setMeta] = useState<DiscoveryMeta>({});
  const [radarLoading, setRadarLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanTipIndex, setScanTipIndex] = useState(0);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [selectedItem, setSelectedItem] = useState<DiscoveredHackathon | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [actionLoading, setActionLoading] = useState<'save' | 'register' | 'dismiss' | null>(null);

  const [tracked, setTracked] = useState<HackathonItem[]>([]);
  const [trackedLoading, setTrackedLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [addTitle, setAddTitle] = useState('');
  const [addLink, setAddLink] = useState('');
  const [addPrize, setAddPrize] = useState('');
  const [adding, setAdding] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.03, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 900, useNativeDriver: true, easing: Easing.inOut(Easing.ease) }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  const loadAllData = useCallback(async (forceRefresh = false) => {
    try {
      // 5-minute in-memory cache — saves ~2 Firestore reads on every screen focus
      const HACK_TTL = 5 * 60 * 1000;
      if (!forceRefresh) {
        const cached = getCached<any>('hackathons_all', HACK_TTL);
        if (cached) {
          setDiscovered(cached.discovered);
          setMeta(cached.meta);
          setTracked(cached.tracked);
          setRadarLoading(false);
          setTrackedLoading(false);
          setRefreshing(false);
          return;
        }
      }
      // getLivePulse removed — getHackathonDiscovery already returns the same data
      const [discRes, trackedRes] = await Promise.all([
        getHackathonDiscovery().catch(() => ({ items: [], meta: {} })),
        listHackathons().catch(() => []),
      ]);
      const items = discRes.items || [];
      const metaInfo = discRes.meta || {};
      setDiscovered(items);
      setMeta(metaInfo);
      setTracked(trackedRes || []);
      setCache('hackathons_all', { discovered: items, meta: metaInfo, tracked: trackedRes || [] });
    } catch (e) {
      console.error('[HackathonsScreen] Load error:', e);
    } finally {
      setRadarLoading(false);
      setTrackedLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAllData();
    }, [loadAllData])
  );

  useEffect(() => {
    return () => {
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, []);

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

  async function handleFind() {
    setScanning(true);
    startScanTips();
    try {
      const result = await triggerHackathonDiscovery();
      clearCachePrefix('hackathons'); // fresh scan done — invalidate cached data
      await loadAllData(true);        // force-reload from Firestore
      if (!result.skipped) {
        const added = result.added ?? 0;
        if (added === 0) {
          Alert.alert('Scan Complete', 'All available CSE hackathons are already tracked with zero duplicates!');
        } else {
          Alert.alert('New Hackathons Found', `Found ${added} fresh CSE hackathons!`);
        }
      }
    } catch (e: any) {
      Alert.alert('Scan Failed', e.message || 'Could not scan platforms. Please check connection.');
    } finally {
      stopScanTips();
      setScanning(false);
    }
  }

  function openDetail(item: DiscoveredHackathon) {
    setSelectedItem(item);
    setModalVisible(true);
  }

  function closeModal() {
    setModalVisible(false);
    setSelectedItem(null);
    setActionLoading(null);
  }

  async function handleSaveDiscovered(participating: boolean) {
    if (!selectedItem) return;
    setActionLoading(participating ? 'register' : 'save');
    try {
      const saved = await saveDiscoveredHackathon(selectedItem.id, participating);
      setDiscovered((prev) => prev.filter((h) => h.id !== selectedItem.id));
      setTracked((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
      clearCachePrefix('hackathons');
      clearCachePrefix('live_pulse');
      clearCache('hq_summary');
      closeModal();
      Alert.alert(
        participating ? '🎉 Registered!' : '✅ Saved to Tracked!',
        `"${selectedItem.title}" has been saved to your tracked workspace.`
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not save.');
      setActionLoading(null);
    }
  }

  async function handleDismissDiscovered() {
    if (!selectedItem) return;
    setActionLoading('dismiss');
    try {
      await dismissDiscoveredHackathon(selectedItem.id);
      setDiscovered((prev) => prev.filter((h) => h.id !== selectedItem.id));
      clearCachePrefix('hackathons');
      clearCachePrefix('live_pulse');
      clearCache('hq_summary');
      closeModal();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not dismiss.');
      setActionLoading(null);
    }
  }

  async function handleAddManual() {
    if (!addTitle.trim()) {
      Alert.alert('Required', 'Please enter a hackathon name.');
      return;
    }
    setAdding(true);
    try {
      await addHackathon({
        title: addTitle.trim(),
        link: addLink.trim() || undefined,
        prize: addPrize.trim() || undefined,
        status: 'active',
        tracking: true,
      });
      setAddTitle('');
      setAddLink('');
      setAddPrize('');
      setShowAdd(false);
      clearCachePrefix('hackathons');
      clearCachePrefix('live_pulse');
      clearCache('hq_summary');
      await loadAllData(true);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add event');
    } finally {
      setAdding(false);
    }
  }

  function confirmDeleteTracked(id: string, name: string) {
    Alert.alert('Remove Hackathon', `Remove "${name}" from tracked workspace?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteHackathon(id);
            setTracked((prev) => prev.filter((h) => h.id !== id));
            clearCachePrefix('hackathons');
            clearCachePrefix('live_pulse');
            clearCache('hq_summary');
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to delete');
          }
        },
      },
    ]);
  }

  return (
    <View style={[styles.container, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      {/* 1. Header Navigation Bar */}
      <View style={styles.topTabBar}>
        <TouchableOpacity
          style={[styles.topTabBtn, activeTab === 'radar' && styles.topTabBtnActive]}
          onPress={() => setActiveTab('radar')}
          activeOpacity={0.8}
        >
          <Text style={[styles.topTabBtnText, activeTab === 'radar' && styles.topTabBtnTextActive]}>
            📡 Discovery Radar ({discovered.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.topTabBtn, activeTab === 'tracked' && styles.topTabBtnActive]}
          onPress={() => setActiveTab('tracked')}
          activeOpacity={0.8}
        >
          <Text style={[styles.topTabBtnText, activeTab === 'tracked' && styles.topTabBtnTextActive]}>
            📌 Tracked Events ({tracked.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* 2. TAB CONTENT: RADAR vs TRACKED */}
      {activeTab === 'radar' ? (
        <ScrollView
          style={styles.flexOne}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 30 }]}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAllData(true); }} tintColor="#4f7df3" />
          }
        >
          {/* Radar Hero Card */}
          <View style={styles.radarHero}>
            <View style={styles.radarHeroTop}>
              <View style={styles.liveRadarBadge}>
                <View style={styles.greenPulseDot} />
                <Text style={styles.liveRadarBadgeText}>CSE DEEP RADAR</Text>
              </View>
              <View style={styles.countdownBadge}>
                <Text style={styles.countdownBadgeText}>
                  {meta.nextRunAt ? formatNextRunCountdown(meta.nextRunAt) : '4-Day Auto Cycle'}
                </Text>
              </View>
            </View>
            <Text style={styles.radarHeroTitle}>Devpost · Unstop · Devfolio</Text>
            <Text style={styles.radarHeroDesc}>
              Deep AI scraper analyzes challenge problem statements (What to Build), prizes, judging criteria, certificates and format with permanent duplicate elimination.
            </Text>

            {/* Scan Trigger Button */}
            <Animated.View style={{ transform: [{ scale: scanning ? 1 : pulseAnim }], marginTop: 14 }}>
              <TouchableOpacity
                style={[styles.radarScanBtn, scanning && styles.radarScanBtnActive]}
                onPress={handleFind}
                disabled={scanning}
                activeOpacity={0.85}
              >
                {scanning ? (
                  <View style={styles.scanningWrap}>
                    <ActivityIndicator color="#ffffff" size="small" />
                    <Text style={styles.scanningTipText}>{SCAN_TIPS[scanTipIndex]}</Text>
                  </View>
                ) : (
                  <Text style={styles.radarScanBtnText}>⚡ Scan Fresh Hackathons Now</Text>
                )}
              </TouchableOpacity>
            </Animated.View>
          </View>

          {/* Discovery List */}
          {radarLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color="#4f7df3" size="large" />
              <Text style={styles.dimSubText}>Hydrating Hackathon Intelligence...</Text>
            </View>
          ) : discovered.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={{ fontSize: 32, marginBottom: 8 }}>🎯</Text>
              <Text style={styles.emptyTitle}>Radar is Ready</Text>
              <Text style={styles.emptySub}>
                Tap "Scan Fresh Hackathons Now" to crawl Devpost, Unstop & Devfolio for active CSE competitions.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 12, marginTop: 14 }}>
              {discovered.map((item) => {
                const pc = PLATFORM_CONFIG[item.platform] || { label: item.platform, color: '#64748b' };
                const deadlineLabel = formatDeadline(item.registrationDeadline);
                const isUrgent = deadlineLabel === 'Today!' || deadlineLabel === '1 day left';
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.discoveredCard}
                    activeOpacity={0.8}
                    onPress={() => openDetail(item)}
                  >
                    {/* Top strip */}
                    <View style={styles.cardHeaderRow}>
                      <View style={[styles.platformPill, { backgroundColor: pc.color + '22', borderColor: pc.color + '55' }]}>
                        <Text style={[styles.platformPillText, { color: pc.color }]}>{pc.label}</Text>
                      </View>
                      {deadlineLabel && (
                        <View style={[styles.deadlinePill, isUrgent && styles.deadlinePillUrgent]}>
                          <Text style={[styles.deadlinePillText, isUrgent && { color: '#f43f5e' }]}>
                            ⏱ {deadlineLabel}
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* Title */}
                    <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>

                    {/* What to Build highlight block */}
                    {item.whatToBuild ? (
                      <View style={styles.whatToBuildBox}>
                        <Text style={styles.whatToBuildLabel}>🛠️ WHAT TO BUILD:</Text>
                        <Text style={styles.whatToBuildText} numberOfLines={2}>{item.whatToBuild}</Text>
                      </View>
                    ) : item.summary ? (
                      <Text style={styles.cardSummaryText} numberOfLines={2}>{item.summary}</Text>
                    ) : null}

                    {/* Facts Strip */}
                    <View style={styles.factsRowStrip}>
                      <View style={styles.factItem}>
                        <Text style={styles.factItemLabel}>FORMAT</Text>
                        <Text style={styles.factItemVal} numberOfLines={1}>
                          {item.mode === 'offline' ? `📍 ${item.location || 'In-Person'}` : '🌐 Online'}
                        </Text>
                      </View>
                      <View style={styles.factItem}>
                        <Text style={styles.factItemLabel}>ENTRY</Text>
                        <Text style={[styles.factItemVal, (item.fee || 'Free').toLowerCase().includes('free') ? { color: '#4ade80' } : { color: '#f59e0b' }]} numberOfLines={1}>
                          {(item.fee || 'Free').toLowerCase().includes('free') ? '🟢 Free' : `💳 ${item.fee}`}
                        </Text>
                      </View>
                      <View style={styles.factItem}>
                        <Text style={styles.factItemLabel}>CERTIFICATE</Text>
                        <Text style={[styles.factItemVal, { color: item.hasCertificates !== false ? '#4ade80' : '#94a3b8' }]} numberOfLines={1}>
                          {item.hasCertificates !== false ? '📜 Yes' : 'No'}
                        </Text>
                      </View>
                    </View>

                    {/* Card Footer */}
                    <View style={styles.cardFooterRow}>
                      <Text style={styles.cardPrizeText} numberOfLines={1}>
                        💰 {(item.prize || 'Prizes & Recognition').replace(/<[^>]*>/g, '').trim()}
                      </Text>
                      <Text style={styles.viewDetailsText}>Inspect Facts →</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </ScrollView>
      ) : (
        /* ═════════════════ TAB: TRACKED EVENTS ═════════════════ */
        <View style={styles.flexOne}>
          {/* Tracked Action Bar */}
          <View style={styles.trackedStatsBar}>
            <View style={styles.trackedStatPill}>
              <Text style={styles.trackedStatLbl}>TRACKED EVENTS</Text>
              <Text style={[styles.trackedStatVal, { color: '#93b4fa' }]}>{tracked.length}</Text>
            </View>
            <TouchableOpacity
              style={styles.addTrackedTriggerBtn}
              onPress={() => setShowAdd(!showAdd)}
              activeOpacity={0.8}
            >
              <Text style={styles.addTrackedTriggerText}>{showAdd ? '✕ Close' : '＋ Add Event'}</Text>
            </TouchableOpacity>
          </View>

          {/* Add Drawer */}
          {showAdd && (
            <View style={styles.addDrawerCard}>
              <Text style={styles.addDrawerTitle}>Track Custom Competition</Text>
              <TextInput
                style={styles.drawerInput}
                placeholder="Hackathon Title *"
                placeholderTextColor="#64748b"
                value={addTitle}
                onChangeText={setAddTitle}
              />
              <TextInput
                style={styles.drawerInput}
                placeholder="Registration Portal Link (URL)"
                placeholderTextColor="#64748b"
                value={addLink}
                onChangeText={setAddLink}
                keyboardType="url"
              />
              <TextInput
                style={styles.drawerInput}
                placeholder="Prize Pool (e.g. $10,000 USD / INR 1,00,000)"
                placeholderTextColor="#64748b"
                value={addPrize}
                onChangeText={setAddPrize}
              />
              <TouchableOpacity
                style={[styles.saveManualBtn, adding && { opacity: 0.7 }]}
                onPress={handleAddManual}
                disabled={adding}
              >
                {adding ? <ActivityIndicator color="#040508" size="small" /> : <Text style={styles.saveManualBtnText}>Save to Tracked 🚀</Text>}
              </TouchableOpacity>
            </View>
          )}

          {/* Tracked FlatList */}
          <FlatList
            data={tracked}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[styles.trackedListContent, { paddingBottom: insets.bottom + 40 }]}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAllData(true); }} tintColor="#4f7df3" />
            }
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <Text style={{ fontSize: 32, marginBottom: 8 }}>🏆</Text>
                <Text style={styles.emptyTitle}>No Tracked Hackathons</Text>
                <Text style={styles.emptySub}>
                  Events saved from Discovery Radar or manually added will appear here for tracking.
                </Text>
              </View>
            }
            renderItem={({ item }) => {
              const isActive = item.status !== 'ended';
              return (
                <View style={styles.trackedItemCard}>
                  <View style={styles.trackedItemHeader}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.trackedItemTitle} numberOfLines={2}>{item.title}</Text>
                      {item.prize ? (
                        <Text style={styles.trackedItemPrize}>💰 {item.prize}</Text>
                      ) : null}
                    </View>
                    <View style={[styles.activeStatusBadge, { backgroundColor: isActive ? 'rgba(79, 125, 243, 0.12)' : 'rgba(100, 116, 139, 0.1)' }]}>
                      <Text style={[styles.activeStatusText, { color: isActive ? '#93b4fa' : '#71717a' }]}>
                        {isActive ? 'TRACKING' : 'ENDED'}
                      </Text>
                    </View>
                  </View>

                  {item.description ? (
                    <Text style={styles.trackedItemDesc} numberOfLines={2}>{item.description}</Text>
                  ) : null}

                  <View style={styles.trackedItemFooter}>
                    {item.link ? (
                      <TouchableOpacity style={styles.openPortalBtn} onPress={() => Linking.openURL(item.link!).catch(() => {})}>
                        <Text style={styles.openPortalBtnText}>Open Portal ↗</Text>
                      </TouchableOpacity>
                    ) : <View />}
                    <TouchableOpacity onPress={() => confirmDeleteTracked(item.id, item.title)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Text style={styles.removeTrackedText}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            }}
          />
        </View>
      )}

      {/* 3. Deep Fact Sheet Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={closeModal}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 20 }]}>
            {selectedItem && (
              <>
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    {(() => {
                      const pc = PLATFORM_CONFIG[selectedItem.platform] || { label: selectedItem.platform, color: '#64748b' };
                      return (
                        <View style={[styles.platformPill, { backgroundColor: pc.color + '25', borderColor: pc.color + '60', alignSelf: 'flex-start', marginBottom: 6 }]}>
                          <Text style={[styles.platformPillText, { color: pc.color }]}>{pc.label}</Text>
                        </View>
                      );
                    })()}
                    <Text style={styles.modalMainTitle}>{selectedItem.title}</Text>
                  </View>
                  <TouchableOpacity onPress={closeModal} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                    <Text style={styles.modalCloseIcon}>✕</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.modalScrollBody} showsVerticalScrollIndicator={false}>
                  {/* Tags */}
                  {selectedItem.tags && selectedItem.tags.length > 0 && (
                    <View style={[styles.tagsRow, { marginBottom: 12 }]}>
                      {selectedItem.tags.map((tag, ti) => (
                        <View key={ti} style={[styles.tagPill, { backgroundColor: getTagColor(tag) + '20' }]}>
                          <Text style={[styles.tagPillText, { color: getTagColor(tag) }]}>{tag}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* What to Build Detailed Section */}
                  {selectedItem.whatToBuild ? (
                    <View style={styles.modalSectionCardHighlight}>
                      <Text style={styles.modalSectionHighlightTitle}>🛠️ WHAT TO BUILD (PROBLEM STATEMENT)</Text>
                      <Text style={styles.modalSectionHighlightText}>{selectedItem.whatToBuild}</Text>
                    </View>
                  ) : null}

                  {/* Summary */}
                  {selectedItem.summary ? (
                    <View style={styles.modalSectionCard}>
                      <Text style={styles.modalSectionTitle}>📋 About the Challenge</Text>
                      <Text style={styles.modalSectionBody}>{selectedItem.summary}</Text>
                    </View>
                  ) : null}

                  {/* Key Facts Grid */}
                  <View style={styles.modalFactsGrid}>
                    <View style={styles.modalFactBox}>
                      <Text style={styles.modalFactBoxLbl}>PRIZE POOL</Text>
                      <Text style={[styles.modalFactBoxVal, { color: '#facc15' }]}>
                        💰 {(selectedItem.prize || 'Prizes & Swag').replace(/<[^>]*>/g, '').trim()}
                      </Text>
                    </View>
                    <View style={styles.modalFactBox}>
                      <Text style={styles.modalFactBoxLbl}>ENTRY FEE</Text>
                      <Text style={[styles.modalFactBoxVal, (selectedItem.fee || 'Free').toLowerCase().includes('free') ? { color: '#4ade80' } : { color: '#f59e0b' }]}>
                        {(selectedItem.fee || 'Free').toLowerCase().includes('free') ? '🟢 Free Entry' : `💳 ${selectedItem.fee}`}
                      </Text>
                    </View>
                    <View style={styles.modalFactBox}>
                      <Text style={styles.modalFactBoxLbl}>CERTIFICATE</Text>
                      <Text style={[styles.modalFactBoxVal, { color: selectedItem.hasCertificates !== false ? '#4ade80' : '#94a3b8' }]}>
                        📜 {selectedItem.certificatesInfo || (selectedItem.hasCertificates !== false ? 'Yes (Verified)' : 'No')}
                      </Text>
                    </View>
                    <View style={styles.modalFactBox}>
                      <Text style={styles.modalFactBoxLbl}>FORMAT & VENUE</Text>
                      <Text style={styles.modalFactBoxVal}>
                        {selectedItem.mode === 'offline' ? `📍 ${selectedItem.location || 'In-Person'}` : '🌐 Online Virtual'}
                      </Text>
                    </View>
                    {selectedItem.registrationDeadline ? (
                      <View style={styles.modalFactBox}>
                        <Text style={styles.modalFactBoxLbl}>DEADLINE</Text>
                        <Text style={[styles.modalFactBoxVal, { color: '#f59e0b' }]}>
                          ⏱ {formatDeadline(selectedItem.registrationDeadline)}
                        </Text>
                      </View>
                    ) : null}
                    {selectedItem.teamSize ? (
                      <View style={styles.modalFactBox}>
                        <Text style={styles.modalFactBoxLbl}>TEAM SIZE</Text>
                        <Text style={styles.modalFactBoxVal}>👥 {selectedItem.teamSize}</Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Judging & Prize Basis */}
                  {selectedItem.prizeBasis ? (
                    <View style={styles.modalJudgingBox}>
                      <Text style={styles.modalJudgingTitle}>⚖️ Judging Criteria & Evaluation</Text>
                      <Text style={styles.modalJudgingText}>{selectedItem.prizeBasis}</Text>
                    </View>
                  ) : null}

                  {/* Official Portal Button */}
                  <TouchableOpacity
                    style={styles.openExternalPortalBtn}
                    onPress={() => Linking.openURL(selectedItem.link).catch(() => {})}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.openExternalPortalText}>🔗 Open Official Registration Portal ↗</Text>
                  </TouchableOpacity>
                </ScrollView>

                {/* Modal Footer Actions */}
                <View style={styles.modalActionButtonsRow}>
                  <TouchableOpacity
                    style={[styles.dismissActionBtn, actionLoading === 'dismiss' && { opacity: 0.6 }]}
                    onPress={handleDismissDiscovered}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'dismiss' ? <ActivityIndicator size="small" color="#64748b" /> : <Text style={styles.dismissActionBtnText}>Dismiss</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.saveActionBtn, actionLoading === 'save' && { opacity: 0.6 }]}
                    onPress={() => handleSaveDiscovered(false)}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'save' ? <ActivityIndicator size="small" color="#ffffff" /> : <Text style={styles.saveActionBtnText}>Save to Tracked 📌</Text>}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0d10' },
  flexOne: { flex: 1 },
  scrollContent: { padding: 16 },
  centerBox: { padding: 40, alignItems: 'center', justifyContent: 'center' },
  dimSubText: { color: '#a1a1aa', fontSize: 13, marginTop: 10, fontWeight: '600' },

  // Top Tab Navigation
  topTabBar: {
    flexDirection: 'row',
    backgroundColor: '#0f1217',
    borderBottomWidth: 1,
    borderBottomColor: '#222733',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  topTabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: '#141820',
    borderWidth: 1,
    borderColor: '#222733',
  },
  topTabBtnActive: {
    backgroundColor: '#1a1f29',
    borderColor: '#4f7df3',
  },
  topTabBtnText: {
    fontSize: 12,
    color: '#a1a1aa',
    fontWeight: '700',
  },
  topTabBtnTextActive: {
    color: '#f3f4f6',
    fontWeight: '800',
  },

  // Radar Hero
  radarHero: {
    backgroundColor: '#141820',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#222733',
    marginBottom: 4,
  },
  radarHeroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  liveRadarBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
  },
  greenPulseDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#22c55e',
  },
  liveRadarBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#93b4fa',
    letterSpacing: 0.5,
  },
  countdownBadge: {
    backgroundColor: '#1a1f29',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#222733',
  },
  countdownBadgeText: {
    fontSize: 10,
    color: '#93b4fa',
    fontWeight: '700',
  },
  radarHeroTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#f3f4f6',
    marginBottom: 4,
  },
  radarHeroDesc: {
    fontSize: 11.5,
    color: '#a1a1aa',
    lineHeight: 16,
  },
  radarScanBtn: {
    backgroundColor: '#4f7df3',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarScanBtnActive: {
    backgroundColor: '#3f6be0',
  },
  radarScanBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  scanningWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  scanningTipText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: '600',
    flexShrink: 1,
  },

  // Discovered Card
  discoveredCard: {
    backgroundColor: '#141820',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#222733',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  platformPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    borderWidth: 1,
  },
  platformPillText: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  deadlinePill: {
    backgroundColor: '#1a1f29',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  deadlinePillUrgent: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
  },
  deadlinePillText: {
    fontSize: 10,
    color: '#f59e0b',
    fontWeight: '700',
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#f3f4f6',
    marginBottom: 6,
    lineHeight: 19,
  },
  whatToBuildBox: {
    backgroundColor: 'rgba(79, 125, 243, 0.08)',
    borderLeftWidth: 3,
    borderLeftColor: '#4f7df3',
    borderRadius: 6,
    padding: 8,
    marginBottom: 8,
  },
  whatToBuildLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#93b4fa',
    marginBottom: 2,
    letterSpacing: 0.4,
  },
  whatToBuildText: {
    fontSize: 11.5,
    color: '#e2e8f0',
    lineHeight: 15,
  },
  cardSummaryText: {
    fontSize: 11.5,
    color: '#a1a1aa',
    marginBottom: 8,
    lineHeight: 15,
  },
  factsRowStrip: {
    flexDirection: 'row',
    backgroundColor: '#0f1217',
    borderRadius: 8,
    padding: 8,
    gap: 6,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#222733',
  },
  factItem: {
    flex: 1,
  },
  factItemLabel: {
    fontSize: 8.5,
    color: '#71717a',
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  factItemVal: {
    fontSize: 11,
    color: '#f3f4f6',
    fontWeight: '700',
    marginTop: 2,
  },
  cardFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#222733',
  },
  cardPrizeText: {
    fontSize: 12,
    color: '#f59e0b',
    fontWeight: '800',
    flex: 1,
  },
  viewDetailsText: {
    fontSize: 11,
    color: '#93b4fa',
    fontWeight: '700',
  },

  // Empty state
  emptyCard: {
    backgroundColor: '#141820',
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    marginTop: 20,
    borderWidth: 1,
    borderColor: '#222733',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#f3f4f6',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 12,
    color: '#a1a1aa',
    textAlign: 'center',
    lineHeight: 17,
  },

  // Tracked Tab Styles
  trackedStatsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0f1217',
    borderBottomWidth: 1,
    borderBottomColor: '#222733',
  },
  trackedStatPill: {
    backgroundColor: '#141820',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#222733',
  },
  trackedStatLbl: {
    fontSize: 8.5,
    color: '#71717a',
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  trackedStatVal: {
    fontSize: 14,
    fontWeight: '900',
    marginTop: 1,
  },
  addTrackedTriggerBtn: {
    backgroundColor: '#4f7df3',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  addTrackedTriggerText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: '800',
  },
  addDrawerCard: {
    backgroundColor: '#141820',
    margin: 14,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
    gap: 8,
  },
  addDrawerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#f3f4f6',
    marginBottom: 2,
  },
  drawerInput: {
    backgroundColor: '#1a1f29',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: '#f3f4f6',
    fontSize: 12,
    borderWidth: 1,
    borderColor: '#222733',
  },
  saveManualBtn: {
    backgroundColor: '#4f7df3',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    marginTop: 4,
  },
  saveManualBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  trackedListContent: {
    padding: 16,
    gap: 12,
  },
  trackedItemCard: {
    backgroundColor: '#141820',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#222733',
  },
  trackedItemHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 6,
  },
  trackedItemTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#f3f4f6',
    marginBottom: 2,
  },
  trackedItemPrize: {
    fontSize: 12,
    color: '#f59e0b',
    fontWeight: '700',
  },
  activeStatusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  activeStatusText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  trackedItemDesc: {
    fontSize: 11.5,
    color: '#a1a1aa',
    lineHeight: 16,
    marginBottom: 8,
  },
  trackedItemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#222733',
  },
  openPortalBtn: {
    backgroundColor: '#1a1f29',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  openPortalBtnText: {
    color: '#93b4fa',
    fontSize: 11,
    fontWeight: '700',
  },
  removeTrackedText: {
    color: '#ef4444',
    fontSize: 11,
    fontWeight: '700',
  },

  // Modal Sheet
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#141820',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    padding: 18,
    borderTopWidth: 1,
    borderColor: '#222733',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  modalMainTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#f3f4f6',
    lineHeight: 22,
  },
  modalCloseIcon: {
    fontSize: 18,
    color: '#71717a',
    padding: 4,
  },
  modalScrollBody: {
    maxHeight: 460,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  tagPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  modalSectionCardHighlight: {
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    borderLeftWidth: 4,
    borderLeftColor: '#4f7df3',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  modalSectionHighlightTitle: {
    fontSize: 10.5,
    fontWeight: '900',
    color: '#93b4fa',
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  modalSectionHighlightText: {
    fontSize: 12,
    color: '#f3f4f6',
    lineHeight: 18,
  },
  modalSectionCard: {
    backgroundColor: '#1a1f29',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  modalSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#a1a1aa',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  modalSectionBody: {
    fontSize: 12,
    color: '#e2e8f0',
    lineHeight: 17,
  },
  modalFactsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  modalFactBox: {
    width: '48%',
    backgroundColor: '#1a1f29',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: '#222733',
  },
  modalFactBoxLbl: {
    fontSize: 8.5,
    color: '#71717a',
    fontWeight: '800',
  },
  modalFactBoxVal: {
    fontSize: 11.5,
    color: '#f3f4f6',
    fontWeight: '700',
    marginTop: 2,
  },
  modalJudgingBox: {
    backgroundColor: '#1a1f29',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
    borderLeftWidth: 3,
    borderLeftColor: '#f59e0b',
  },
  modalJudgingTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#fbbf24',
    marginBottom: 4,
  },
  modalJudgingText: {
    fontSize: 11.5,
    color: '#e2e8f0',
    lineHeight: 16,
  },
  openExternalPortalBtn: {
    backgroundColor: '#1a1f29',
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  openExternalPortalText: {
    color: '#93b4fa',
    fontSize: 12,
    fontWeight: '800',
  },
  modalActionButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#222733',
  },
  dismissActionBtn: {
    flex: 1,
    backgroundColor: '#1a1f29',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2d3444',
  },
  dismissActionBtnText: {
    color: '#a1a1aa',
    fontSize: 12,
    fontWeight: '700',
  },
  saveActionBtn: {
    flex: 2,
    backgroundColor: '#4f7df3',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  saveActionBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
});

