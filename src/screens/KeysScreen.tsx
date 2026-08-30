import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getKeysHealth, KeyItem, GeminiKeyItem, KeysHealthResponse } from '../lib/api';

export default function KeysScreen() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<KeysHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const res = await getKeysHealth();
      setData(res);
    } catch (e) {
      console.error('[KeysScreen] Error loading keys health:', e);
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

  if (loading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Reading dual-engine meters...</Text>
      </View>
    );
  }

  const or = data?.openRouter;
  const orKeys: KeyItem[] = or?.keys || data?.keys || [];
  const orActive = or?.activeCount ?? data?.activeCount ?? 0;
  const orExhausted = or?.exhaustedCount ?? data?.exhaustedCount ?? 0;
  const maxTokensPerKey = or?.maxTokensPerKey || 150000;

  const gemini = data?.gemini;
  const geminiKeys: GeminiKeyItem[] = gemini?.keys || [];
  const geminiActive = gemini?.activeCount ?? geminiKeys.filter((k) => k.status === 'active').length;
  const geminiTotalToday = gemini?.totalRequestsToday ?? 0;
  const geminiCapacity = gemini?.dailyCapacity ?? geminiKeys.length * 1000;

  return (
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
          }}
          tintColor="#00f2fe"
        />
      }
    >
      {/* 1. Header Banner */}
      <View style={styles.banner}>
        <View style={styles.bannerBadge}>
          <Text style={styles.bannerBadgeText}>⚡ DUAL-ENGINE QUOTA METERS</Text>
        </View>
        <Text style={styles.bannerTitle}>API Keys & Rate Intelligence</Text>
        <Text style={styles.bannerSubtitle}>
          Real-time credit health, auto-rotation cycles & zero-downtime Gemini-to-OpenRouter fallbacks.
        </Text>
      </View>

      {/* 2. OPENROUTER POOL SECTION */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionIconWrap}>
            <Text style={styles.sectionIcon}>⚡</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>OpenRouter Realtime Pool</Text>
            <Text style={styles.sectionSub}>Live Chat, Fast Streaming & Builder Loops</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: 'rgba(0, 242, 254, 0.12)' }]}>
            <Text style={[styles.statusPillText, { color: '#00f2fe' }]}>{orActive} Active</Text>
          </View>
        </View>

        {/* OR Stats Row */}
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{orKeys.length}</Text>
            <Text style={styles.statLbl}>TOTAL KEYS</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#10b981' }]}>{orActive}</Text>
            <Text style={styles.statLbl}>HEALTHY</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#f43f5e' }]}>{orExhausted}</Text>
            <Text style={styles.statLbl}>EXHAUSTED</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{(maxTokensPerKey / 1000).toFixed(0)}k</Text>
            <Text style={styles.statLbl}>BUDGET/KEY</Text>
          </View>
        </View>

        {/* OR Key Chips */}
        <Text style={styles.chipsHeading}>KEY POOL SLOTS ({orKeys.length}):</Text>
        <View style={styles.chipsGrid}>
          {orKeys.map((k) => {
            const isOk = k.status === 'active';
            return (
              <View
                key={k.index}
                style={[
                  styles.keyChip,
                  isOk ? styles.keyChipOk : styles.keyChipBad,
                ]}
              >
                <View style={styles.keyChipTop}>
                  <Text style={styles.keyIndexText}>KEY #{k.index}</Text>
                  <View style={[styles.miniDot, { backgroundColor: isOk ? '#00f2fe' : '#f43f5e' }]} />
                </View>
                <Text style={styles.keySuffixText}>…{k.keySuffix || '****'}</Text>
                <Text style={[styles.keyStatusText, { color: isOk ? '#00f2fe' : '#f43f5e' }]}>
                  {k.status.toUpperCase()}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* 3. GOOGLE GEMINI 11-KEY FREE POOL */}
      <View style={[styles.sectionCard, { borderColor: 'rgba(168, 85, 247, 0.25)', marginTop: 14 }]}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIconWrap, { backgroundColor: '#181126' }]}>
            <Text style={styles.sectionIcon}>🟣</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Google Gemini Free Pool</Text>
            <Text style={styles.sectionSub}>Bursty: SEO, Web Scrapers, Hackathons & Radar</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: 'rgba(168, 85, 247, 0.15)' }]}>
            <Text style={[styles.statusPillText, { color: '#c084fc' }]}>{geminiActive} / 11</Text>
          </View>
        </View>

        {/* Gemini Stats Row */}
        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{geminiKeys.length || 11}</Text>
            <Text style={styles.statLbl}>TOTAL KEYS</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#38bdf8' }]}>{geminiTotalToday}</Text>
            <Text style={styles.statLbl}>USED TODAY</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#facc15' }]}>{geminiCapacity.toLocaleString()}</Text>
            <Text style={styles.statLbl}>DAILY CAP</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#10b981', fontSize: 11 }]}>OpenRouter</Text>
            <Text style={styles.statLbl}>FAILOVER</Text>
          </View>
        </View>

        {/* Gemini Key Chips */}
        <Text style={styles.chipsHeading}>ROTATING SLOTS ({geminiKeys.length || 11}):</Text>
        <View style={styles.chipsGrid}>
          {geminiKeys.map((gk) => {
            const isOk = gk.status === 'active';
            const reqs = gk.requestsToday || 0;
            const limit = gk.dailyLimit || 1000;
            return (
              <View
                key={gk.index}
                style={[
                  styles.keyChip,
                  isOk ? styles.geminiChipOk : styles.keyChipBad,
                ]}
              >
                <View style={styles.keyChipTop}>
                  <Text style={styles.keyIndexText}>GEMINI #{gk.index}</Text>
                  <View style={[styles.miniDot, { backgroundColor: isOk ? '#c084fc' : '#f43f5e' }]} />
                </View>
                <Text style={[styles.keySuffixText, { color: '#c084fc' }]}>…{gk.keySuffix || '****'}</Text>
                <Text style={styles.geminiReqText}>{reqs}/{limit} reqs</Text>
                <Text style={[styles.keyStatusText, { color: isOk ? '#38bdf8' : '#f43f5e' }]}>
                  {gk.status.toUpperCase()}
                </Text>
              </View>
            );
          })}
        </View>
      </View>
    </ScrollView>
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
  loadingText: { color: '#38bdf8', marginTop: 14, fontSize: 13, fontWeight: '600' },
  banner: {
    backgroundColor: '#0d111b',
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.2)',
  },
  bannerBadge: {
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 8,
  },
  bannerBadgeText: { color: '#00f2fe', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  bannerTitle: { fontSize: 20, fontWeight: '900', color: '#f8fafc', marginBottom: 4 },
  bannerSubtitle: { fontSize: 12, color: '#64748b', lineHeight: 16 },
  sectionCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.14)',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  sectionIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#131826',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionIcon: { fontSize: 18 },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc' },
  sectionSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusPillText: { fontSize: 10, fontWeight: '800' },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: '#080a10',
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#131826',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statVal: { fontSize: 14, fontWeight: '800', color: '#f8fafc' },
  statLbl: { fontSize: 9, color: '#64748b', marginTop: 2, fontWeight: '700' },
  chipsHeading: { fontSize: 11, fontWeight: '800', color: '#475569', letterSpacing: 0.5, marginBottom: 8 },
  chipsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  keyChip: {
    width: '31%',
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#131826',
  },
  keyChipOk: {
    borderColor: 'rgba(0, 242, 254, 0.25)',
  },
  geminiChipOk: {
    borderColor: 'rgba(168, 85, 247, 0.25)',
  },
  keyChipBad: {
    borderColor: 'rgba(244, 63, 94, 0.25)',
    backgroundColor: 'rgba(244, 63, 94, 0.05)',
  },
  keyChipTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3,
  },
  keyIndexText: { fontSize: 9, fontWeight: '800', color: '#94a3b8' },
  miniDot: { width: 5, height: 5, borderRadius: 2.5 },
  keySuffixText: { fontSize: 11, fontWeight: '700', color: '#f8fafc', marginBottom: 2 },
  geminiReqText: { fontSize: 9, color: '#38bdf8', fontWeight: '700', marginBottom: 2 },
  keyStatusText: { fontSize: 9, fontWeight: '800' },
});
