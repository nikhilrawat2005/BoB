import React, { useCallback, useState } from 'react';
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
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getLivePulse,
  triggerHackathonDiscovery,
  saveDiscoveredHackathon,
  dismissDiscoveredHackathon,
  toggleHackathonDiscovery,
  DiscoveredHackathon,
  DiscoveryMeta,
} from '../lib/api';

// ── Platform badge styling ─────────────────────────────────
const PLATFORM_CONFIG: Record<string, { label: string; color: string }> = {
  devpost:  { label: 'Devpost',  color: '#003E54' },
  unstop:   { label: 'Unstop',   color: '#6c2bd9' },
  devfolio: { label: 'Devfolio', color: '#3770FF' },
};

const TAG_COLORS: Record<string, string> = {
  'AI/ML': '#f59e0b',
  'Web Dev': '#06b6d4',
  'DSA': '#a78bfa',
  'App Dev': '#34d399',
  'Automation': '#f97316',
};

function getTagColor(tag: string) {
  for (const key of Object.keys(TAG_COLORS)) {
    if (tag.toLowerCase().includes(key.toLowerCase())) return TAG_COLORS[key];
  }
  return '#64748b';
}

function formatDeadline(ts: number | null | undefined) {
  if (!ts) return null;
  const d = new Date(ts);
  const now = Date.now();
  const diff = ts - now;
  if (diff < 0) return 'Expired';
  const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
  if (days === 0) return 'Today!';
  if (days === 1) return '1 day left';
  if (days <= 7) return `${days} days left`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function formatNextRun(nextRunAt: number | undefined) {
  if (!nextRunAt) return null;
  const diff = nextRunAt - Date.now();
  if (diff <= 0) return 'Ready to scan';
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(hours / 24);
  if (days >= 1) return `Next auto-scan in ${days}d`;
  return `Next auto-scan in ${hours}h`;
}

export default function LivePulseScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();

  // ── Discovery state ────────────────────────────────────
  const [discoveryItems, setDiscoveryItems] = useState<DiscoveredHackathon[]>([]);
  const [discoveryMeta, setDiscoveryMeta] = useState<DiscoveryMeta>({});
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [toggling, setToggling] = useState(false);

  // ── Detail Modal state ─────────────────────────────────
  const [selectedItem, setSelectedItem] = useState<DiscoveredHackathon | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [actionLoading, setActionLoading] = useState<'save' | 'register' | 'dismiss' | null>(null);

  // ── Fetch Discovery Data from /api/live/pulse ──────────
  const loadDiscovery = useCallback(async () => {
    try {
      const res = await getLivePulse();
      setDiscoveryItems(res.hackathons || []);
      setDiscoveryMeta(res.meta || {});
      setStats(res.stats || null);
    } catch (e) {
      console.error('[LivePulseScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadDiscovery();
    }, [loadDiscovery])
  );

  // ── Manual scan trigger ────────────────────────────────
  async function handleScan() {
    setScanning(true);
    try {
      const result = await triggerHackathonDiscovery();
      if (result.skipped) {
        const nextInfo = formatNextRun(result.nextRunAt);
        Alert.alert('Already Up-to-Date', nextInfo || 'Next scan scheduled soon.');
      } else {
        Alert.alert('Scan Complete', `Found ${result.added || 0} new hackathons!`);
      }
      await loadDiscovery();
    } catch (e: any) {
      Alert.alert('Scan Failed', e.message || 'Could not scan platforms.');
    } finally {
      setScanning(false);
    }
  }

  // ── Toggle auto-scanning on / off ──────────────────────
  async function handleToggleDiscovery() {
    const isCurrentlyEnabled = discoveryMeta.enabled !== false;
    const nextState = !isCurrentlyEnabled;
    setToggling(true);
    try {
      await toggleHackathonDiscovery(nextState);
      setDiscoveryMeta((prev) => ({ ...prev, enabled: nextState }));
      Alert.alert(
        nextState ? 'Auto-Scan Resumed ▶️' : 'Auto-Scan Paused ⏸️',
        nextState
          ? 'Live Pulse ab har 4 din me CSE hackathons automatically scan karega.'
          : 'Auto-scan pause ho gaya hai. Ab background me scraper nahi chalega.'
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not update toggle.');
    } finally {
      setToggling(false);
    }
  }

  // ── Open / Close detail modal ──────────────────────────
  function openDetail(item: DiscoveredHackathon) {
    setSelectedItem(item);
    setModalVisible(true);
  }

  function closeModal() {
    setModalVisible(false);
    setSelectedItem(null);
    setActionLoading(null);
  }

  // ── Save or Register Hackathon ─────────────────────────
  async function handleSave(participating: boolean) {
    if (!selectedItem) return;
    setActionLoading(participating ? 'register' : 'save');
    try {
      await saveDiscoveredHackathon(selectedItem.id, participating);
      setDiscoveryItems((prev) => prev.filter((it) => it.id !== selectedItem.id));
      closeModal();
      Alert.alert(
        participating ? '🎉 Registered & Transferred!' : '✅ Saved to Workspace!',
        participating
          ? `"${selectedItem.title}" aapke Hackathons Workspace me participating status ke sath add ho gaya hai!`
          : `"${selectedItem.title}" aapki Hackathons list me save ho gaya.`
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not save hackathon.');
      setActionLoading(null);
    }
  }

  // ── Dismiss hackathon ──────────────────────────────────
  async function handleDismiss() {
    if (!selectedItem) return;
    setActionLoading('dismiss');
    try {
      await dismissDiscoveredHackathon(selectedItem.id);
      setDiscoveryItems((prev) => prev.filter((it) => it.id !== selectedItem.id));
      closeModal();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not dismiss.');
      setActionLoading(null);
    }
  }

  // ── Quick dismiss from list card ───────────────────────
  async function handleDismissCard(item: DiscoveredHackathon) {
    try {
      await dismissDiscoveredHackathon(item.id);
      setDiscoveryItems((prev) => prev.filter((it) => it.id !== item.id));
    } catch (e) {
      console.error('[LivePulseScreen] Dismiss error:', e);
    }
  }

  if (loading && !discoveryItems.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Initializing Hackathon Radar...</Text>
      </View>
    );
  }

  const nextRunLabel = formatNextRun(discoveryMeta.nextRunAt);
  const activeCount = discoveryItems.length;

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: insets.bottom + 40,
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadDiscovery();
            }}
            tintColor="#00f2fe"
          />
        }
      >
        {/* ── 1. Top Radar Stats Banner ────────────────────── */}
        <View style={styles.statsBanner}>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>CSE RADAR</Text>
            <Text style={[styles.statValue, { color: '#00f2fe' }]}>{activeCount}</Text>
            <Text style={styles.statSub}>Events Discovered</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>CYCLE</Text>
            <Text style={[styles.statValue, { color: '#a78bfa' }]}>4 Days</Text>
            <Text style={styles.statSub}>{discoveryMeta.enabled === false ? 'Paused' : 'Active'}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>TARGET</Text>
            <Text style={[styles.statValue, { color: '#facc15' }]}>CSE Only</Text>
            <Text style={styles.statSub}>Web / AI / DSA / Apps</Text>
          </View>
        </View>

        {/* ── 2. Primary Control Bar ──────────────────────── */}
        <View style={styles.controlCard}>
          <View style={styles.controlHeader}>
            <View>
              <Text style={styles.controlTitle}>Live Pulse Radar</Text>
              {nextRunLabel ? (
                <Text style={styles.controlSubtitle}>{nextRunLabel}</Text>
              ) : null}
            </View>
            <View style={styles.headerBtnGroup}>
              <TouchableOpacity
                style={[
                  styles.toggleBtn,
                  discoveryMeta.enabled === false ? styles.toggleBtnPaused : styles.toggleBtnActive,
                  toggling && { opacity: 0.6 }
                ]}
                onPress={handleToggleDiscovery}
                disabled={toggling}
                activeOpacity={0.8}
              >
                {toggling ? (
                  <ActivityIndicator size="small" color="#f8fafc" />
                ) : (
                  <Text style={styles.toggleBtnText}>
                    {discoveryMeta.enabled === false ? '▶ Resume' : '⏸ Pause'}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.scanBtn, scanning && { opacity: 0.6 }]}
                onPress={handleScan}
                disabled={scanning}
                activeOpacity={0.8}
              >
                {scanning ? (
                  <ActivityIndicator size="small" color="#040508" />
                ) : (
                  <Text style={styles.scanBtnText}>Scan 🔍</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Platform Pills */}
          <View style={styles.platformRow}>
            {['devpost', 'unstop', 'devfolio'].map((p) => (
              <View key={p} style={[styles.platformBadge, { backgroundColor: PLATFORM_CONFIG[p].color + '30' }]}>
                <Text style={[styles.platformBadgeText, { color: PLATFORM_CONFIG[p].color }]}>
                  {PLATFORM_CONFIG[p].label}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── 3. Hackathon Cards Stream ────────────────────── */}
        {discoveryItems.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyEmoji}>🏆</Text>
            <Text style={styles.emptyTitle}>No Pending Hackathons</Text>
            <Text style={styles.emptyText}>
              All caught up! Tap "Scan 🔍" above to discover new CSE hackathons from Devpost, Unstop & Devfolio.
            </Text>
          </View>
        ) : (
          <View style={styles.cardsList}>
            {discoveryItems.map((item) => {
              const pc = PLATFORM_CONFIG[item.platform] || { label: item.platform, color: '#64748b' };
              const deadlineLabel = formatDeadline(item.registrationDeadline);
              const deadlineUrgent = item.registrationDeadline && (item.registrationDeadline - Date.now()) < 3 * 24 * 3600000;

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.hackCard}
                  onPress={() => openDetail(item)}
                  activeOpacity={0.8}
                >
                  {/* Top Bar */}
                  <View style={styles.cardTopRow}>
                    <View style={[styles.discPlatformBadge, { backgroundColor: pc.color + '25' }]}>
                      <Text style={[styles.discPlatformText, { color: pc.color }]}>{pc.label}</Text>
                    </View>
                    {deadlineLabel && (
                      <View style={[styles.deadlinePill, deadlineUrgent ? styles.deadlinePillUrgent : undefined]}>
                        <Text style={[styles.deadlineText, deadlineUrgent ? { color: '#f43f5e' } : undefined]}>
                          ⏱ {deadlineLabel}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Title */}
                  <Text style={styles.cardTitle} numberOfLines={2}>{item.title}</Text>

                  {/* Summary Snippet */}
                  {item.summary ? (
                    <Text style={styles.cardSummarySnippet} numberOfLines={2}>
                      {item.summary}
                    </Text>
                  ) : null}

                  {/* Tech Tags */}
                  {item.tags && item.tags.length > 0 && (
                    <View style={styles.tagsRow}>
                      {item.tags.slice(0, 3).map((tag, ti) => (
                        <View key={ti} style={[styles.tag, { backgroundColor: getTagColor(tag) + '20' }]}>
                          <Text style={[styles.tagText, { color: getTagColor(tag) }]}>{tag}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Footer Actions */}
                  <View style={styles.cardFooter}>
                    {item.prize ? (
                      <Text style={styles.cardPrize}>💰 {item.prize}</Text>
                    ) : (
                      <Text style={styles.cardMode}>
                        {item.mode === 'online' ? '🌐 Online' : item.mode === 'offline' ? '📍 In-person' : '⚡ Open'}
                      </Text>
                    )}
                    <TouchableOpacity
                      onPress={() => handleDismissCard(item)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={styles.skipBtnText}>Dismiss ✕</Text>
                    </TouchableOpacity>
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
            {selectedItem && (
              <>
                {/* Modal header */}
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    {(() => {
                      const pc = PLATFORM_CONFIG[selectedItem.platform] || { label: selectedItem.platform, color: '#64748b' };
                      return (
                        <View style={[styles.discPlatformBadge, { backgroundColor: pc.color + '25', alignSelf: 'flex-start', marginBottom: 6 }]}>
                          <Text style={[styles.discPlatformText, { color: pc.color }]}>{pc.label}</Text>
                        </View>
                      );
                    })()}
                    <Text style={styles.modalTitle}>{selectedItem.title}</Text>
                  </View>
                  <TouchableOpacity onPress={closeModal} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <Text style={styles.modalClose}>✕</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                  {/* Tags */}
                  {selectedItem.tags && selectedItem.tags.length > 0 && (
                    <View style={[styles.tagsRow, { marginBottom: 14 }]}>
                      {selectedItem.tags.map((tag, ti) => (
                        <View key={ti} style={[styles.tag, { backgroundColor: getTagColor(tag) + '20' }]}>
                          <Text style={[styles.tagText, { color: getTagColor(tag) }]}>{tag}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {/* Summary */}
                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>📋 Summary</Text>
                    <Text style={styles.modalSectionText}>{selectedItem.summary}</Text>
                  </View>

                  {/* Facts grid */}
                  <View style={styles.factsGrid}>
                    {selectedItem.prize ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>PRIZE POOL</Text>
                        <Text style={styles.factValue}>💰 {selectedItem.prize}</Text>
                      </View>
                    ) : null}
                    {selectedItem.mode && selectedItem.mode !== 'unknown' ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>MODE</Text>
                        <Text style={styles.factValue}>
                          {selectedItem.mode === 'online' ? '🌐 Online' : selectedItem.mode === 'offline' ? '📍 In-person' : '🔀 Hybrid'}
                        </Text>
                      </View>
                    ) : null}
                    {selectedItem.teamSize && selectedItem.teamSize !== 'unknown' ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>TEAM SIZE</Text>
                        <Text style={styles.factValue}>👥 {selectedItem.teamSize}</Text>
                      </View>
                    ) : null}
                    {selectedItem.registrationDeadline ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>REG. DEADLINE</Text>
                        <Text style={[styles.factValue, { color: '#f59e0b' }]}>
                          ⏱ {formatDeadline(selectedItem.registrationDeadline)}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {/* Eligibility */}
                  {selectedItem.eligibility ? (
                    <View style={styles.modalSection}>
                      <Text style={styles.modalSectionTitle}>✅ Eligibility</Text>
                      <Text style={styles.modalSectionText}>{selectedItem.eligibility}</Text>
                    </View>
                  ) : null}

                  {/* Official Direct Register Link */}
                  <TouchableOpacity
                    style={styles.officialLinkBtn}
                    onPress={() => Linking.openURL(selectedItem.link)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.officialLinkText}>🔗 Visit Official Portal & Register ↗</Text>
                  </TouchableOpacity>
                </ScrollView>

                {/* Modal Action Buttons */}
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.dismissBtn, actionLoading === 'dismiss' && { opacity: 0.6 }]}
                    onPress={handleDismiss}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'dismiss' ? (
                      <ActivityIndicator size="small" color="#64748b" />
                    ) : (
                      <Text style={styles.dismissBtnText}>Dismiss ✕</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.saveBtn, actionLoading === 'save' && { opacity: 0.6 }]}
                    onPress={() => handleSave(false)}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'save' ? (
                      <ActivityIndicator size="small" color="#040508" />
                    ) : (
                      <Text style={styles.saveBtnText}>Save to List 📌</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.registerBtn, actionLoading === 'register' && { opacity: 0.6 }]}
                    onPress={() => handleSave(true)}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'register' ? (
                      <ActivityIndicator size="small" color="#040508" />
                    ) : (
                      <Text style={styles.registerBtnText}>I Registered 🎉</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  content: { paddingTop: 16 },
  center: {
    flex: 1,
    backgroundColor: '#040508',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#00f2fe', marginTop: 14, fontSize: 13, fontWeight: '600' },

  // 1. Stats Banner
  statsBanner: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  statBox: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.15)',
    alignItems: 'center',
  },
  statLabel: { fontSize: 9, color: '#64748b', fontWeight: '800', letterSpacing: 0.5 },
  statValue: { fontSize: 18, fontWeight: '900', marginTop: 4 },
  statSub: { fontSize: 9, color: '#475569', marginTop: 2, fontWeight: '600' },

  // 2. Control Card
  controlCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.25)',
    marginBottom: 14,
  },
  controlHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  controlTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  controlSubtitle: { fontSize: 10, color: '#64748b', fontWeight: '600', marginTop: 2 },
  headerBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toggleBtn: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleBtnActive: {
    backgroundColor: '#1e293b',
    borderColor: '#475569',
  },
  toggleBtnPaused: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    borderColor: '#f59e0b',
  },
  toggleBtnText: {
    color: '#f8fafc',
    fontWeight: '800',
    fontSize: 11,
  },
  scanBtn: {
    backgroundColor: '#8b5cf6',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minWidth: 64,
    alignItems: 'center',
  },
  scanBtnText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  platformRow: { flexDirection: 'row', gap: 6 },
  platformBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  platformBadgeText: { fontSize: 10, fontWeight: '700' },

  // 3. Hackathon Stream Cards
  cardsList: { gap: 12 },
  hackCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.18)',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  discPlatformBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
  },
  discPlatformText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.4 },
  deadlinePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  deadlinePillUrgent: {
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
  },
  deadlineText: { fontSize: 9, fontWeight: '700', color: '#f59e0b' },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', lineHeight: 21, marginBottom: 4 },
  cardSummarySnippet: { fontSize: 12, color: '#94a3b8', lineHeight: 17, marginBottom: 8 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 10 },
  tag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  tagText: { fontSize: 10, fontWeight: '700' },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 10,
  },
  cardPrize: { fontSize: 12, color: '#facc15', fontWeight: '700' },
  cardMode: { fontSize: 11, color: '#38bdf8', fontWeight: '600' },
  skipBtnText: { fontSize: 11, color: '#64748b', fontWeight: '600' },

  // Empty State
  emptyContainer: { alignItems: 'center', paddingVertical: 50 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc', marginBottom: 6 },
  emptyText: { fontSize: 12, color: '#64748b', textAlign: 'center', lineHeight: 18, paddingHorizontal: 24 },

  // 4. Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#0d111b',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.3)',
    maxHeight: '90%',
    paddingTop: 20,
    paddingHorizontal: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#f8fafc',
    lineHeight: 24,
    flex: 1,
  },
  modalClose: { fontSize: 18, color: '#64748b', fontWeight: '700', paddingTop: 2 },
  modalBody: { maxHeight: 380 },
  modalSection: { marginBottom: 16 },
  modalSectionTitle: { fontSize: 12, fontWeight: '800', color: '#8b5cf6', marginBottom: 6, letterSpacing: 0.5 },
  modalSectionText: { fontSize: 13, color: '#cbd5e1', lineHeight: 20 },
  factsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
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
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.2)',
    marginBottom: 16,
  },
  officialLinkText: { color: '#38bdf8', fontWeight: '700', fontSize: 13 },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 14,
  },
  dismissBtn: {
    flex: 1,
    backgroundColor: '#131826',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  dismissBtnText: { color: '#64748b', fontWeight: '700', fontSize: 12 },
  saveBtn: {
    flex: 1.4,
    backgroundColor: '#1e293b',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#38bdf8',
  },
  saveBtnText: { color: '#38bdf8', fontWeight: '800', fontSize: 12 },
  registerBtn: {
    flex: 1.6,
    backgroundColor: '#8b5cf6',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  registerBtnText: { color: '#fff', fontWeight: '800', fontSize: 12 },
});
