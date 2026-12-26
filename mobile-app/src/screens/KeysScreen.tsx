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
import { getKeysHealth, GeminiKeyItem, KeysHealthResponse, QueueKeyItem } from '../lib/api';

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
        <Text style={styles.loadingText}>Loading 3-Block Key Bags...</Text>
      </View>
    );
  }

  const bob = data?.bobBag || { name: 'BOB', totalKeys: 0, queueACount: 0, queueBCount: 0, queueA: [], queueB: [] };
  const builder = data?.builderBag || { name: 'BUILDER', totalKeys: 0, queueACount: 0, queueBCount: 0, queueA: [], queueB: [] };
  const gemini = data?.geminiBag || data?.gemini || { keys: [], totalKeys: 0, activeCount: 0, totalRequestsToday: 0, dailyCapacity: 0 };
  const geminiKeys: GeminiKeyItem[] = gemini.keys || [];
  const geminiTotalKeys = gemini.totalKeys ?? geminiKeys.length;
  const geminiActiveCount = gemini.activeCount ?? geminiKeys.filter((k) => k.status === 'active').length;
  const geminiDailyCap = gemini.dailyCapacity ?? 0;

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
          <Text style={styles.bannerBadgeText}>⚡ 3-BLOCK DUAL-QUEUE ARCHITECTURE</Text>
        </View>
        <Text style={styles.bannerTitle}>Key Bags & Queue Intelligence</Text>
        <Text style={styles.bannerSubtitle}>
          Bob Chat Bag · Builder Bag · Gemini Burst Bag. Active Queue A ⇄ Rest Queue B rotation with automatic Midnight quota reset.
        </Text>
      </View>

      {/* 2. BLOCK 1: BOB KEY BAG */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionIconWrap}>
            <Text style={styles.sectionIcon}>🤖</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Block 1: Bob Key Bag</Text>
            <Text style={styles.sectionSub}>Live Chat, User Sessions & Fast Streaming</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: 'rgba(59, 130, 246, 0.15)' }]}>
            <Text style={[styles.statusPillText, { color: '#60a5fa' }]}>{bob.queueACount} Active</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{bob.totalKeys}</Text>
            <Text style={styles.statLbl}>TOTAL IN BAG</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#10b981' }]}>{bob.queueACount}</Text>
            <Text style={styles.statLbl}>QUEUE A (WORK)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#f43f5e' }]}>{bob.queueBCount}</Text>
            <Text style={styles.statLbl}>QUEUE B (REST)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#38bdf8', fontSize: 11 }]}>Midnight</Text>
            <Text style={styles.statLbl}>AUTO-RESET</Text>
          </View>
        </View>

        <Text style={styles.chipsHeading}>QUEUE A — WORKING KEYS ({bob.queueA.length}):</Text>
        <View style={styles.chipsGrid}>
          {bob.queueA.length ? bob.queueA.map((k, i) => (
            <View key={k.keyId || i} style={[styles.keyChip, styles.keyChipOk]}>
              <View style={styles.keyChipTop}>
                <Text style={styles.keyIndexText}>{k.keyId || `KEY #${i+1}`}</Text>
                <View style={[styles.miniDot, { backgroundColor: '#10b981' }]} />
              </View>
              <Text style={styles.keySuffixText}>…{k.last4 || '****'}</Text>
              <Text style={[styles.keyStatusText, { color: '#10b981' }]}>READY</Text>
            </View>
          )) : (
            <Text style={styles.emptyQueueText}>No keys in Queue A (recovering in Queue B)</Text>
          )}
        </View>
      </View>

      {/* 3. BLOCK 2: BUILDER KEY BAG */}
      <View style={[styles.sectionCard, { borderColor: 'rgba(245, 158, 11, 0.25)', marginTop: 14 }]}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIconWrap, { backgroundColor: '#201808' }]}>
            <Text style={styles.sectionIcon}>🏗️</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Block 2: Builder Key Bag</Text>
            <Text style={styles.sectionSub}>Builder Architecture, Tool Loops & Planning</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: 'rgba(245, 158, 11, 0.15)' }]}>
            <Text style={[styles.statusPillText, { color: '#fbbf24' }]}>{builder.queueACount} Active</Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{builder.totalKeys}</Text>
            <Text style={styles.statLbl}>TOTAL IN BAG</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#10b981' }]}>{builder.queueACount}</Text>
            <Text style={styles.statLbl}>QUEUE A (WORK)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#f43f5e' }]}>{builder.queueBCount}</Text>
            <Text style={styles.statLbl}>QUEUE B (REST)</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#fbbf24', fontSize: 11 }]}>Dedicated</Text>
            <Text style={styles.statLbl}>ISOLATION</Text>
          </View>
        </View>

        <Text style={styles.chipsHeading}>QUEUE A — WORKING KEYS ({builder.queueA.length}):</Text>
        <View style={styles.chipsGrid}>
          {builder.queueA.length ? builder.queueA.map((k, i) => (
            <View key={k.keyId || i} style={[styles.keyChip, styles.keyChipBuilder]}>
              <View style={styles.keyChipTop}>
                <Text style={styles.keyIndexText}>{k.keyId || `KEY #${i+1}`}</Text>
                <View style={[styles.miniDot, { backgroundColor: '#fbbf24' }]} />
              </View>
              <Text style={styles.keySuffixText}>…{k.last4 || '****'}</Text>
              <Text style={[styles.keyStatusText, { color: '#fbbf24' }]}>READY</Text>
            </View>
          )) : (
            <Text style={styles.emptyQueueText}>No keys in Queue A</Text>
          )}
        </View>
      </View>

      {/* 4. BLOCK 3: GEMINI BURST BAG */}
      <View style={[styles.sectionCard, { borderColor: 'rgba(168, 85, 247, 0.25)', marginTop: 14 }]}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIconWrap, { backgroundColor: '#181126' }]}>
            <Text style={styles.sectionIcon}>🟣</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Block 3: Gemini Burst Bag</Text>
            <Text style={styles.sectionSub}>Bursty: SEO, Web Scrapers, Hackathons & Radar</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: 'rgba(168, 85, 247, 0.15)' }]}>
            <Text style={[styles.statusPillText, { color: '#c084fc' }]}>
              {geminiActiveCount} / {geminiTotalKeys}
            </Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statBox}>
            <Text style={styles.statVal}>{geminiTotalKeys}</Text>
            <Text style={styles.statLbl}>TOTAL KEYS</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#38bdf8' }]}>{gemini.totalRequestsToday || 0}</Text>
            <Text style={styles.statLbl}>USED TODAY</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#facc15' }]}>{geminiDailyCap.toLocaleString()}</Text>
            <Text style={styles.statLbl}>DAILY CAP</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#10b981', fontSize: 11 }]}>OpenRouter</Text>
            <Text style={styles.statLbl}>FAILOVER</Text>
          </View>
        </View>

        <Text style={styles.chipsHeading}>
          ROTATING {geminiTotalKeys}-SLOT BURST POOL ({geminiKeys.length}):
        </Text>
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
  bannerSubtitle: { fontSize: 13, color: '#94a3b8', lineHeight: 18 },
  sectionCard: {
    backgroundColor: '#090d16',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.2)',
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 12 },
  sectionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#081e28',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionIcon: { fontSize: 18 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  sectionSub: { fontSize: 12, color: '#64748b', marginTop: 2 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusPillText: { fontSize: 12, fontWeight: '700' },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: '#040711',
    borderRadius: 12,
    paddingVertical: 12,
    marginBottom: 14,
  },
  statBox: { flex: 1, alignItems: 'center' },
  statVal: { fontSize: 16, fontWeight: '900', color: '#f8fafc', marginBottom: 2 },
  statLbl: { fontSize: 9, fontWeight: '800', color: '#475569', letterSpacing: 0.5 },
  chipsHeading: { fontSize: 11, fontWeight: '800', color: '#64748b', marginBottom: 8, letterSpacing: 0.5 },
  chipsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  keyChip: {
    width: '48%',
    backgroundColor: '#0b101d',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
  },
  keyChipOk: { borderColor: 'rgba(16, 185, 129, 0.3)' },
  keyChipBuilder: { borderColor: 'rgba(245, 158, 11, 0.3)' },
  keyChipBad: { borderColor: 'rgba(244, 63, 94, 0.3)' },
  geminiChipOk: { borderColor: 'rgba(168, 85, 247, 0.3)' },
  keyChipTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  keyIndexText: { fontSize: 11, fontWeight: '800', color: '#cbd5e1' },
  miniDot: { width: 6, height: 6, borderRadius: 3 },
  keySuffixText: { fontSize: 12, fontWeight: '700', color: '#94a3b8', marginBottom: 4 },
  geminiReqText: { fontSize: 10, color: '#38bdf8', marginBottom: 2 },
  keyStatusText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  emptyQueueText: { fontSize: 12, color: '#64748b', fontStyle: 'italic', paddingVertical: 6 },
});
