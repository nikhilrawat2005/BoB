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
        <ActivityIndicator size="large" color="#4f7df3" />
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
          tintColor="#4f7df3"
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
            <Text style={[styles.statVal, { color: '#93b4fa', fontSize: 11 }]}>Midnight</Text>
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
      <View style={[styles.sectionCard, { borderColor: '#222733', marginTop: 14 }]}>
        <View style={styles.sectionHeader}>
          <View style={[styles.sectionIconWrap, { backgroundColor: '#1a1f29' }]}>
            <Text style={styles.sectionIcon}>🟣</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Block 3: Gemini Burst Bag</Text>
            <Text style={styles.sectionSub}>Bursty: SEO, Web Scrapers, Hackathons & Radar</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
            <Text style={[styles.statusPillText, { color: '#93b4fa' }]}>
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
            <Text style={[styles.statVal, { color: '#93b4fa' }]}>{gemini.totalRequestsToday || 0}</Text>
            <Text style={styles.statLbl}>USED TODAY</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#f59e0b' }]}>{geminiDailyCap.toLocaleString()}</Text>
            <Text style={styles.statLbl}>DAILY CAP</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={[styles.statVal, { color: '#22c55e', fontSize: 11 }]}>OpenRouter</Text>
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
                  <View style={[styles.miniDot, { backgroundColor: isOk ? '#6b93f8' : '#ef4444' }]} />
                </View>
                <Text style={[styles.keySuffixText, { color: '#93b4fa' }]}>…{gk.keySuffix || '****'}</Text>
                <Text style={styles.geminiReqText}>{reqs}/{limit} reqs</Text>
                <Text style={[styles.keyStatusText, { color: isOk ? '#6b93f8' : '#ef4444' }]}>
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
  container: { flex: 1, backgroundColor: '#0b0d10' },
  content: { paddingTop: 16 },
  center: {
    flex: 1,
    backgroundColor: '#0b0d10',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#93b4fa', marginTop: 14, fontSize: 13, fontWeight: '600' },
  banner: {
    backgroundColor: '#141820',
    borderRadius: 18,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#222733',
  },
  bannerBadge: {
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 8,
  },
  bannerBadgeText: { color: '#93b4fa', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  bannerTitle: { fontSize: 20, fontWeight: '900', color: '#f3f4f6', marginBottom: 4 },
  bannerSubtitle: { fontSize: 13, color: '#a1a1aa', lineHeight: 18 },
  sectionCard: {
    backgroundColor: '#141820',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#222733',
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 12 },
  sectionIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#1a1f29',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionIcon: { fontSize: 18 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#f3f4f6' },
  sectionSub: { fontSize: 12, color: '#71717a', marginTop: 2 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusPillText: { fontSize: 12, fontWeight: '700' },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: '#0f1217',
    borderRadius: 12,
    paddingVertical: 12,
    marginBottom: 14,
  },
  statBox: { flex: 1, alignItems: 'center' },
  statVal: { fontSize: 16, fontWeight: '900', color: '#f3f4f6', marginBottom: 2 },
  statLbl: { fontSize: 9, fontWeight: '800', color: '#71717a', letterSpacing: 0.5 },
  chipsHeading: { fontSize: 11, fontWeight: '800', color: '#71717a', marginBottom: 8, letterSpacing: 0.5 },
  chipsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  keyChip: {
    width: '48%',
    backgroundColor: '#1a1f29',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
  },
  keyChipOk: { borderColor: 'rgba(34, 197, 94, 0.25)' },
  keyChipBuilder: { borderColor: 'rgba(245, 158, 11, 0.25)' },
  keyChipBad: { borderColor: 'rgba(239, 68, 68, 0.25)' },
  geminiChipOk: { borderColor: 'rgba(79, 125, 243, 0.25)' },
  keyChipTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  keyIndexText: { fontSize: 11, fontWeight: '800', color: '#cbd5e1' },
  miniDot: { width: 6, height: 6, borderRadius: 3 },
  keySuffixText: { fontSize: 12, fontWeight: '700', color: '#a1a1aa', marginBottom: 4 },
  geminiReqText: { fontSize: 10, color: '#93b4fa', marginBottom: 2 },
  keyStatusText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  emptyQueueText: { fontSize: 12, color: '#71717a', fontStyle: 'italic', paddingVertical: 6 },
});
