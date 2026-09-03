import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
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
  getHackathonDiscovery,
  triggerHackathonDiscovery,
  saveDiscoveredHackathon,
  dismissDiscoveredHackathon,
  toggleHackathonDiscovery,
  DiscoveredHackathon,
  DiscoveryMeta,
} from '../lib/api';

// ── Platform badge config ──────────────────────────────────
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
  if (diff <= 0) return 'Ready to run';
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(hours / 24);
  if (days >= 1) return `Next scan in ${days}d`;
  return `Next scan in ${hours}h`;
}

export default function LivePulseScreen() {
  const insets = useSafeAreaInsets();

  // ── Live Pulse state ───────────────────────────────────
  const [data, setData] = useState<any>(null);
  const [city, setCity] = useState('New Delhi');
  const [cityInput, setCityInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // ── Discovery state ────────────────────────────────────
  const [discoveryItems, setDiscoveryItems] = useState<DiscoveredHackathon[]>([]);
  const [discoveryMeta, setDiscoveryMeta] = useState<DiscoveryMeta>({});
  const [discoveryLoading, setDiscoveryLoading] = useState(true);
  const [scanning, setScanning] = useState(false);

  // ── Detail Modal state ─────────────────────────────────
  const [selectedItem, setSelectedItem] = useState<DiscoveredHackathon | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [actionLoading, setActionLoading] = useState<'save' | 'register' | 'dismiss' | null>(null);

  // ── Load live pulse ────────────────────────────────────
  const loadData = useCallback(async (targetCity?: string) => {
    try {
      const pulse = await getLivePulse(targetCity || city);
      setData(pulse || {});
    } catch (e) {
      console.error('[LivePulseScreen] Load error:', e);
      setData((prev: any) => prev || {});
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [city]);

  // ── Load discovery cards ───────────────────────────────
  const loadDiscovery = useCallback(async () => {
    try {
      const res = await getHackathonDiscovery();
      setDiscoveryItems(res.items || []);
      setDiscoveryMeta(res.meta || {});
    } catch (e) {
      console.error('[LivePulseScreen] Discovery load error:', e);
    } finally {
      setDiscoveryLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
      loadDiscovery();
    }, [loadData, loadDiscovery])
  );

  function handleCitySearch() {
    if (!cityInput.trim()) return;
    const clean = cityInput.trim();
    setCity(clean);
    setLoading(true);
    loadData(clean);
  }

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

  // ── Toggle discovery auto-scanning ─────────────────────
  const [toggling, setToggling] = useState(false);

  async function handleToggleDiscovery() {
    const isCurrentlyEnabled = discoveryMeta.enabled !== false; // default true
    const nextState = !isCurrentlyEnabled;
    setToggling(true);
    try {
      await toggleHackathonDiscovery(nextState);
      setDiscoveryMeta((prev) => ({ ...prev, enabled: nextState }));
      Alert.alert(
        nextState ? 'Auto-Scan Resumed ▶️' : 'Auto-Scan Paused ⏸️',
        nextState
          ? 'Hackathon Discovery har 4 din me naye hackathons scan karega.'
          : 'Auto-scan pause ho gaya hai. Ab background me scan nahi chalega.'
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not update toggle.');
    } finally {
      setToggling(false);
    }
  }

  // ── Open detail modal ──────────────────────────────────
  function openDetail(item: DiscoveredHackathon) {
    setSelectedItem(item);
    setModalVisible(true);
  }

  function closeModal() {
    setModalVisible(false);
    setSelectedItem(null);
    setActionLoading(null);
  }

  // ── Save hackathon ─────────────────────────────────────
  async function handleSave(participating: boolean) {
    if (!selectedItem) return;
    setActionLoading(participating ? 'register' : 'save');
    try {
      await saveDiscoveredHackathon(selectedItem.id, participating);
      // Remove from local list
      setDiscoveryItems((prev) => prev.filter((it) => it.id !== selectedItem.id));
      closeModal();
      Alert.alert(
        participating ? '🎉 Registered & Added!' : '✅ Saved to List!',
        participating
          ? `"${selectedItem.title}" added to your Hackathons with participating status!`
          : `"${selectedItem.title}" saved to your Hackathons list.`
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

  // ── Dismiss from card directly ─────────────────────────
  async function handleDismissCard(item: DiscoveredHackathon) {
    try {
      await dismissDiscoveredHackathon(item.id);
      setDiscoveryItems((prev) => prev.filter((it) => it.id !== item.id));
    } catch (e) {
      console.error('[LivePulseScreen] Dismiss error:', e);
    }
  }

  // ── Loading state ──────────────────────────────────────
  if (loading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Fetching Realtime Live Radar...</Text>
      </View>
    );
  }

  const weather = data?.weather;
  const news = data?.news || [];
  const stocks = data?.stocks || [];
  const nextRunLabel = formatNextRun(discoveryMeta.nextRunAt);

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
              loadData();
              loadDiscovery();
            }}
            tintColor="#00f2fe"
          />
        }
      >
        {/* 1. Weather Radar Card */}
        <View style={styles.sectionCard}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🌦️</Text>
            <Text style={styles.cardTitle}>Global Atmosphere Radar</Text>
          </View>

          <View style={styles.searchRow}>
            <TextInput
              style={styles.cityInput}
              placeholder="Search location (e.g. Delhi, London)..."
              placeholderTextColor="#475569"
              value={cityInput}
              onChangeText={setCityInput}
              onSubmitEditing={handleCitySearch}
            />
            <TouchableOpacity
              style={styles.searchBtn}
              onPress={handleCitySearch}
              activeOpacity={0.8}
            >
              <Text style={styles.searchBtnText}>Locate ⚡</Text>
            </TouchableOpacity>
          </View>

          {weather ? (
            <View style={styles.weatherInfoBox}>
              <View style={styles.weatherTop}>
                <View>
                  <Text style={styles.cityName}>{weather.city || city}</Text>
                  <Text style={styles.weatherDesc}>{weather.condition || weather.description || 'Clear Sky'}</Text>
                </View>
                <Text style={styles.tempText}>{weather.temp ? `${weather.temp}°C` : '—'}</Text>
              </View>

              <View style={styles.weatherDetailsRow}>
                <View style={styles.weatherDetailPill}>
                  <Text style={styles.wLabel}>HUMIDITY</Text>
                  <Text style={styles.wVal}>{weather.humidity ? `${weather.humidity}%` : '—'}</Text>
                </View>
                <View style={styles.weatherDetailPill}>
                  <Text style={styles.wLabel}>WIND SPEED</Text>
                  <Text style={styles.wVal}>{weather.wind ? `${weather.wind} km/h` : '—'}</Text>
                </View>
                <View style={styles.weatherDetailPill}>
                  <Text style={styles.wLabel}>AIR QUALITY</Text>
                  <Text style={[styles.wVal, { color: '#10b981' }]}>{weather.aqi || 'Good'}</Text>
                </View>
              </View>
            </View>
          ) : (
            <Text style={styles.emptyText}>Weather data unavailable for this city.</Text>
          )}
        </View>

        {/* 2. Financial Markets & Crypto Tickers */}
        <View style={[styles.sectionCard, { marginTop: 14 }]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>📈</Text>
            <Text style={styles.cardTitle}>Market Pulse & Tickers</Text>
          </View>

          <View style={styles.stocksGrid}>
            {stocks.map((s: any, idx: number) => {
              const isPos = (s.change || 0) >= 0;
              return (
                <View key={idx} style={styles.stockItem}>
                  <Text style={styles.stockSymbol}>{s.symbol}</Text>
                  <Text style={styles.stockPrice}>{s.price}</Text>
                  <Text style={[styles.stockChange, { color: isPos ? '#10b981' : '#f43f5e' }]}>
                    {isPos ? `+${s.change}%` : `${s.change}%`}
                  </Text>
                </View>
              );
            })}
            {stocks.length === 0 && (
              <Text style={styles.emptyText}>Market tickers offline.</Text>
            )}
          </View>
        </View>

        {/* 3. Tech News Feed */}
        <View style={[styles.sectionCard, { marginTop: 14 }]}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>📰</Text>
            <Text style={styles.cardTitle}>Global Intelligence & Breaking Tech</Text>
          </View>

          <View style={styles.newsList}>
            {news.map((item: any, idx: number) => (
              <TouchableOpacity
                key={idx}
                style={styles.newsItem}
                onPress={() => item.url && Linking.openURL(item.url)}
                activeOpacity={0.75}
              >
                <Text style={styles.newsTitle} numberOfLines={2}>
                  {item.title}
                </Text>
                <View style={styles.newsMeta}>
                  <Text style={styles.newsSource}>{item.source || 'Tech Radar'}</Text>
                  {item.time ? <Text style={styles.newsTime}>• {item.time}</Text> : null}
                </View>
              </TouchableOpacity>
            ))}
            {news.length === 0 && (
              <Text style={styles.emptyText}>No breaking headlines in feed.</Text>
            )}
          </View>
        </View>

        {/* 4. Hackathon Discovery Radar */}
        <View style={[styles.sectionCard, styles.discoveryCard]}>
          {/* Header */}
          <View style={styles.discoveryHeader}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardIcon}>🏆</Text>
              <View>
                <Text style={styles.cardTitle}>Hackathon Discovery Radar</Text>
                {nextRunLabel ? (
                  <Text style={styles.discoverySubtitle}>{nextRunLabel} • CSE-only filter</Text>
                ) : null}
              </View>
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

          {/* Discovery platform badges */}
          <View style={styles.platformRow}>
            {['devpost', 'unstop', 'devfolio'].map((p) => (
              <View key={p} style={[styles.platformBadge, { backgroundColor: PLATFORM_CONFIG[p].color + '30' }]}>
                <Text style={[styles.platformBadgeText, { color: PLATFORM_CONFIG[p].color }]}>
                  {PLATFORM_CONFIG[p].label}
                </Text>
              </View>
            ))}
          </View>

          {/* Cards */}
          {discoveryLoading ? (
            <View style={styles.discoveryLoading}>
              <ActivityIndicator size="small" color="#00f2fe" />
              <Text style={styles.discoveryLoadingText}>Loading discovered hackathons...</Text>
            </View>
          ) : discoveryItems.length === 0 ? (
            <View style={styles.discoveryEmpty}>
              <Text style={styles.discoveryEmptyEmoji}>🚀</Text>
              <Text style={styles.discoveryEmptyTitle}>No New Hackathons</Text>
              <Text style={styles.discoveryEmptyText}>
                Tap "Scan" to discover CSE hackathons from Devpost, Unstop & Devfolio.
                {'\n'}Auto-scan runs every 4 days.
              </Text>
            </View>
          ) : (
            <View style={styles.discoveryList}>
              {discoveryItems.map((item) => {
                const pc = PLATFORM_CONFIG[item.platform] || { label: item.platform, color: '#64748b' };
                const deadlineLabel = formatDeadline(item.registrationDeadline);
                const deadlineUrgent = item.registrationDeadline && (item.registrationDeadline - Date.now()) < 3 * 24 * 3600000;

                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.discoveryItem}
                    onPress={() => openDetail(item)}
                    activeOpacity={0.8}
                  >
                    {/* Top row */}
                    <View style={styles.discoveryItemTop}>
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
                    <Text style={styles.discTitle} numberOfLines={2}>{item.title}</Text>

                    {/* Tags */}
                    {item.tags && item.tags.length > 0 && (
                      <View style={styles.tagsRow}>
                        {item.tags.slice(0, 3).map((tag, ti) => (
                          <View key={ti} style={[styles.tag, { backgroundColor: getTagColor(tag) + '20' }]}>
                            <Text style={[styles.tagText, { color: getTagColor(tag) }]}>{tag}</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Bottom row */}
                    <View style={styles.discFooter}>
                      {item.prize ? (
                        <Text style={styles.discPrize}>💰 {item.prize}</Text>
                      ) : <View />}
                      <TouchableOpacity
                        onPress={() => handleDismissCard(item)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={styles.discSkipText}>Skip ✕</Text>
                      </TouchableOpacity>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </View>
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
                    <Text style={styles.modalSectionTitle}>📋 About</Text>
                    <Text style={styles.modalSectionText}>{selectedItem.summary}</Text>
                  </View>

                  {/* Facts grid */}
                  <View style={styles.factsGrid}>
                    {selectedItem.prize ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>PRIZE</Text>
                        <Text style={styles.factValue}>💰 {selectedItem.prize}</Text>
                      </View>
                    ) : null}
                    {selectedItem.mode && selectedItem.mode !== 'unknown' ? (
                      <View style={styles.factPill}>
                        <Text style={styles.factLabel}>MODE</Text>
                        <Text style={styles.factValue}>
                          {selectedItem.mode === 'online' ? '🌐 Online' : selectedItem.mode === 'offline' ? '📍 Offline' : '🔀 Hybrid'}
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

                  {/* Official link */}
                  <TouchableOpacity
                    style={styles.officialLinkBtn}
                    onPress={() => Linking.openURL(selectedItem.link)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.officialLinkText}>🔗 Visit Official Page ↗</Text>
                  </TouchableOpacity>
                </ScrollView>

                {/* Action buttons */}
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[styles.dismissBtn, actionLoading === 'dismiss' && { opacity: 0.6 }]}
                    onPress={handleDismiss}
                    disabled={actionLoading !== null}
                  >
                    {actionLoading === 'dismiss' ? (
                      <ActivityIndicator size="small" color="#64748b" />
                    ) : (
                      <Text style={styles.dismissBtnText}>Skip ✕</Text>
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

  sectionCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
    marginTop: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  cardIcon: { fontSize: 20 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },

  // Weather
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  cityInput: {
    flex: 1,
    backgroundColor: '#080a10',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  searchBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchBtnText: { color: '#040508', fontWeight: '800', fontSize: 12 },
  weatherInfoBox: {
    backgroundColor: '#080a10',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#131826',
  },
  weatherTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  cityName: { fontSize: 18, fontWeight: '900', color: '#f8fafc' },
  weatherDesc: { fontSize: 12, color: '#38bdf8', marginTop: 2, fontWeight: '600' },
  tempText: { fontSize: 32, fontWeight: '900', color: '#00f2fe' },
  weatherDetailsRow: { flexDirection: 'row', gap: 8 },
  weatherDetailPill: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  wLabel: { fontSize: 9, color: '#64748b', fontWeight: '800', letterSpacing: 0.5 },
  wVal: { fontSize: 13, fontWeight: '800', color: '#f8fafc', marginTop: 2 },

  // Stocks
  stocksGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stockItem: {
    width: '48%',
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#131826',
  },
  stockSymbol: { fontSize: 12, fontWeight: '800', color: '#f8fafc' },
  stockPrice: { fontSize: 14, fontWeight: '700', color: '#cbd5e1', marginTop: 2 },
  stockChange: { fontSize: 11, fontWeight: '800', marginTop: 2 },

  // News
  newsList: { gap: 8 },
  newsItem: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#131826',
  },
  newsTitle: { fontSize: 13, fontWeight: '700', color: '#f8fafc', lineHeight: 18 },
  newsMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  newsSource: { fontSize: 10, color: '#38bdf8', fontWeight: '700' },
  newsTime: { fontSize: 10, color: '#64748b' },

  emptyText: { color: '#64748b', fontSize: 12, textAlign: 'center', paddingVertical: 10 },

  // ── Discovery section ──────────────────────────────────
  discoveryCard: {
    borderColor: 'rgba(139, 92, 246, 0.25)',
  },
  discoveryHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  discoverySubtitle: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    marginTop: 1,
  },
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

  platformRow: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  platformBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  platformBadgeText: { fontSize: 10, fontWeight: '700' },

  discoveryLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 20,
    justifyContent: 'center',
  },
  discoveryLoadingText: { color: '#64748b', fontSize: 12 },

  discoveryEmpty: { alignItems: 'center', paddingVertical: 28 },
  discoveryEmptyEmoji: { fontSize: 36, marginBottom: 8 },
  discoveryEmptyTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 4 },
  discoveryEmptyText: { fontSize: 12, color: '#64748b', textAlign: 'center', lineHeight: 18 },

  discoveryList: { gap: 10 },
  discoveryItem: {
    backgroundColor: '#080a10',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.15)',
  },
  discoveryItemTop: {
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
  discTitle: { fontSize: 14, fontWeight: '800', color: '#f8fafc', lineHeight: 20, marginBottom: 8 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  tag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 5,
  },
  tagText: { fontSize: 10, fontWeight: '700' },
  discFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 8,
  },
  discPrize: { fontSize: 11, color: '#facc15', fontWeight: '700' },
  discSkipText: { fontSize: 11, color: '#475569', fontWeight: '600' },

  // ── Modal ──────────────────────────────────────────────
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
