import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getKeysHealth, KeyItem, GeminiKeyItem } from '../lib/api';

export default function KeysScreen() {
  const insets = useSafeAreaInsets();
  const [openRouterKeys, setOpenRouterKeys] = useState<KeyItem[]>([]);
  const [openRouterActive, setOpenRouterActive] = useState(0);
  const [openRouterExhausted, setOpenRouterExhausted] = useState(0);

  const [geminiKeys, setGeminiKeys] = useState<GeminiKeyItem[]>([]);
  const [geminiActive, setGeminiActive] = useState(0);
  const [geminiTotalRequests, setGeminiTotalRequests] = useState(0);
  const [geminiCapacity, setGeminiCapacity] = useState(0);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const data = await getKeysHealth();
      const orKeys = (data.openRouter && data.openRouter.keys) || data.keys || [];
      setOpenRouterKeys(orKeys);
      setOpenRouterActive((data.openRouter && data.openRouter.activeCount) ?? data.activeCount ?? 0);
      setOpenRouterExhausted((data.openRouter && data.openRouter.exhaustedCount) ?? data.exhaustedCount ?? 0);

      if (data.gemini) {
        setGeminiKeys(data.gemini.keys || []);
        setGeminiActive(data.gemini.activeCount || 0);
        setGeminiTotalRequests(data.gemini.totalRequestsToday || 0);
        setGeminiCapacity(data.gemini.dailyCapacity || (data.gemini.totalKeys * 1000) || 11000);
      }
    } catch (e) {
      console.error('[KeysScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  if (loading && !openRouterKeys.length && !geminiKeys.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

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
      {/* ─────────────────────────────────────────────────── */}
      {/* 1. OPENROUTER REAL-TIME CHAT POOL */}
      {/* ─────────────────────────────────────────────────── */}
      <View style={styles.sectionHeaderWrap}>
        <Text style={styles.sectionTitle}>⚡ OpenRouter Real-Time Pool</Text>
        <Text style={styles.sectionSubtitle}>Interactive chat, Builder loops & streaming responses</Text>
      </View>

      <View style={styles.statsBar}>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#4ade80' }]}>{openRouterActive}</Text>
          <Text style={styles.statLabel}>Active Keys</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#f87171' }]}>{openRouterExhausted}</Text>
          <Text style={styles.statLabel}>Exhausted</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statValue}>{openRouterKeys.length}</Text>
          <Text style={styles.statLabel}>Total Pool</Text>
        </View>
      </View>

      <View style={styles.noticeBox}>
        <Text style={styles.noticeText}>
          ⚡ OpenRouter API rotation pool automatically balances LLM requests and fails over if rate limits are hit.
        </Text>
      </View>

      <View style={{ marginTop: 12 }}>
        {openRouterKeys.map((item) => {
          const isActive = item.status === 'active';
          return (
            <View key={`or-${item.index}`} style={styles.keyCard}>
              <View style={styles.keyTop}>
                <View style={styles.keyInfo}>
                  <Text style={styles.keyTitle}>Key #{item.index}</Text>
                  <Text style={styles.keySuffix}>...{item.keySuffix || 'sk-or-v1-****'}</Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: isActive
                        ? 'rgba(34, 197, 94, 0.15)'
                        : 'rgba(239, 68, 68, 0.15)',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: isActive ? '#4ade80' : '#f87171' },
                    ]}
                  >
                    {item.status ? item.status.toUpperCase() : 'ACTIVE'}
                  </Text>
                </View>
              </View>

              {item.tokensUsed != null && (
                <View style={styles.meterWrap}>
                  <View style={styles.meterTrack}>
                    <View
                      style={[
                        styles.meterFill,
                        {
                          width: `${Math.min(100, ((item.tokensUsed || 0) / (item.tokensLimit || 150000)) * 100)}%`,
                          backgroundColor: isActive ? '#3b82f6' : '#ef4444',
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.meterLabel}>
                    {(item.tokensUsed || 0).toLocaleString()} / {(item.tokensLimit || 150000).toLocaleString()} tokens
                  </Text>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {/* ─────────────────────────────────────────────────── */}
      {/* 2. GEMINI FREE ROTATING POOL (11 KEYS) */}
      {/* ─────────────────────────────────────────────────── */}
      <View style={[styles.sectionHeaderWrap, { marginTop: 32 }]}>
        <Text style={[styles.sectionTitle, { color: '#a78bfa' }]}>🆓 Google Gemini Free Rotating Pool</Text>
        <Text style={styles.sectionSubtitle}>Bursty tasks: SEO Audits, Deep Research, Hackathons, Stalker, Memory</Text>
      </View>

      <View style={styles.statsBar}>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#a78bfa' }]}>{geminiActive}</Text>
          <Text style={styles.statLabel}>Active Keys</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#38bdf8' }]}>{geminiTotalRequests}</Text>
          <Text style={styles.statLabel}>Reqs Today</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#fbbf24' }]}>{(geminiCapacity || 11000).toLocaleString()}</Text>
          <Text style={styles.statLabel}>Daily Cap</Text>
        </View>
      </View>

      <View style={[styles.noticeBox, { borderColor: 'rgba(168, 85, 247, 0.25)', backgroundColor: 'rgba(168, 85, 247, 0.08)' }]}>
        <Text style={[styles.noticeText, { color: '#d8b4fe' }]}>
          ✨ 11 Gemini Free Keys rotate round-robin with automatic 429 failover. If all keys exhaust, it seamlessly falls back to OpenRouter.
        </Text>
      </View>

      <View style={{ marginTop: 12 }}>
        {geminiKeys.map((item) => {
          const isActive = item.status === 'active';
          const isRateLimited = item.status === 'rate_limited';
          const requestsUsed = item.requestsToday || 0;
          const limit = item.dailyLimit || 1000;
          const percentage = Math.min(100, (requestsUsed / limit) * 100);

          return (
            <View key={`gemini-${item.index}`} style={styles.geminiCard}>
              <View style={styles.keyTop}>
                <View style={styles.keyInfo}>
                  <Text style={styles.keyTitle}>Gemini Key #{item.index}</Text>
                  <Text style={styles.keySuffix}>...{item.keySuffix || 'AIzaSy****'}</Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    {
                      backgroundColor: isActive
                        ? 'rgba(168, 85, 247, 0.15)'
                        : isRateLimited
                        ? 'rgba(234, 179, 8, 0.15)'
                        : 'rgba(239, 68, 68, 0.15)',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color: isActive
                          ? '#c084fc'
                          : isRateLimited
                          ? '#facc15'
                          : '#f87171',
                      },
                    ]}
                  >
                    {item.status ? item.status.toUpperCase() : 'ACTIVE'}
                  </Text>
                </View>
              </View>

              <View style={styles.meterWrap}>
                <View style={styles.meterTrack}>
                  <View
                    style={[
                      styles.meterFill,
                      {
                        width: `${Math.max(2, percentage)}%`,
                        backgroundColor: isActive ? '#a855f7' : '#eab308',
                      },
                    ]}
                  />
                </View>
                <Text style={styles.meterLabel}>
                  {requestsUsed.toLocaleString()} / {limit.toLocaleString()} reqs/day
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  sectionHeaderWrap: { marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: '#fff', letterSpacing: 0.2 },
  sectionSubtitle: { fontSize: 12, color: '#888', marginTop: 3 },
  statsBar: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  statPill: {
    flex: 1,
    backgroundColor: '#15151e',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#242432',
  },
  statValue: { fontSize: 20, fontWeight: '700', color: '#fff', marginBottom: 2 },
  statLabel: { fontSize: 11, color: '#888', fontWeight: '500' },
  noticeBox: {
    backgroundColor: 'rgba(59, 130, 246, 0.08)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.2)',
    marginBottom: 6,
  },
  noticeText: { color: '#93c5fd', fontSize: 12, lineHeight: 16 },
  keyCard: {
    backgroundColor: '#14141c',
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  geminiCard: {
    backgroundColor: '#161322',
    borderRadius: 14,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#2b2144',
  },
  keyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  keyInfo: { flex: 1 },
  keyTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  keySuffix: { color: '#888', fontSize: 12, fontFamily: 'monospace', marginTop: 2 },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: { fontSize: 10, fontWeight: '700' },
  meterWrap: { marginTop: 12 },
  meterTrack: {
    height: 6,
    backgroundColor: '#222230',
    borderRadius: 3,
    overflow: 'hidden',
  },
  meterFill: { height: 6, borderRadius: 3 },
  meterLabel: { color: '#888', fontSize: 11, marginTop: 6, textAlign: 'right' },
});
