import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Image,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getHQSummary } from '../lib/api';

export default function HQScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const summary = await getHQSummary();
      setData(summary);
    } catch (e) {
      console.error('[HQScreen] Error loading summary:', e);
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
        <Text style={styles.loadingText}>Initializing Command Center...</Text>
      </View>
    );
  }

  const hackathons = data?.hackathons || { count: 0, active: 0, participating: 0 };
  const stalking = data?.stalking || { count: 0, ready: 0 };
  const routines = data?.routines || { count: 0, active: 0 };
  const factsCount = (data?.facts || []).length;
  const filesCount = (data?.files || []).length;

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
      {/* 1. Tactical Command Banner */}
      <View style={styles.banner}>
        <View style={styles.bannerHeaderRow}>
          <Image
            source={require('../../assets/icon.png')}
            style={styles.bannerLogo}
            resizeMode="cover"
          />
          <View style={{ flex: 1 }}>
            <View style={styles.bannerBadge}>
              <View style={styles.bannerPulse} />
              <Text style={styles.bannerBadgeText}>HQ CORE v2.5 • ONLINE</Text>
            </View>
            <Text style={styles.bannerTitle}>Autonomous Command HQ</Text>
            <Text style={styles.bannerSubtitle}>
              Centralized mission control — memories, SEO diagnostics, research radars & encrypted vaults.
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Grid of 10 Cyber Command Cards */}
      <View style={styles.grid}>
        {/* 1. SEO Studio */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(0, 242, 254, 0.25)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Seo')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🔍</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(0, 242, 254, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#00f2fe' }]}>Diagnostics</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>SEO Studio & Audit</Text>
          <Text style={styles.cardDescription}>
            Live TTFB latency, Next-Gen WebP, H1 NLP analysis & Gemini Action Plans.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#00f2fe' }]}>Audit Sites →</Text>
          </View>
        </TouchableOpacity>

        {/* 2. Deep Web Research */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(168, 85, 247, 0.25)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Research')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🔬</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(168, 85, 247, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#c084fc' }]}>Gemini AI</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Deep Research & Study</Text>
          <Text style={styles.cardDescription}>
            Web page deep crawling, tech stack extraction & high-yield study cheat-sheets.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#c084fc' }]}>Run Research →</Text>
          </View>
        </TouchableOpacity>

        {/* 3. Memory Hub */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Memory')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🧠</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(56, 189, 248, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#38bdf8' }]}>{factsCount} Saved</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Memory Hub</Text>
          <Text style={styles.cardDescription}>
            Domain-isolated memory points, developer habits & personal preferences.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Manage Memory →</Text>
          </View>
        </TouchableOpacity>

        {/* 4. Hackathons Workspace */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Hackathons')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🏆</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(234, 179, 8, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#facc15' }]}>
                {hackathons.active} Active
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Hackathons Workspace</Text>
          <Text style={styles.cardDescription}>
            Problem statements, prize tracking & dedicated workspace chat threads.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Open Workspace →</Text>
          </View>
        </TouchableOpacity>

        {/* 5. Stalker Intelligence */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Stalker')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🕵️</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(168, 85, 247, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#c084fc' }]}>
                {stalking.ready} Profiles
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Developer Dossier & Radar</Text>
          <Text style={styles.cardDescription}>
            Technical developer dossiers, GitHub commit velocity & professional intelligence.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Inspect Dossiers →</Text>
          </View>
        </TouchableOpacity>

        {/* 6. Bob the Builder */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(0, 242, 254, 0.3)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Builder')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🏗️</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(0, 242, 254, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#00f2fe' }]}>CTO Mode</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Bob the Builder</Text>
          <Text style={styles.cardDescription}>
            Principal Software Architect. Discuss tech stacks, design systems & schemas. Code generation on demand.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#00f2fe' }]}>Open Builder →</Text>
          </View>
        </TouchableOpacity>

        {/* 7. Keys Limit Health */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(0, 242, 254, 0.2)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Keys')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🔑</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(0, 242, 254, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#00f2fe' }]}>Dual-Pool</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Keys Limit & Quotas</Text>
          <Text style={styles.cardDescription}>
            OpenRouter burst pool + Google Gemini 11-key free quota meters.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#00f2fe' }]}>Check Health →</Text>
          </View>
        </TouchableOpacity>

        {/* 7. File Vault & Storage */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('FileVault')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>📁</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(56, 189, 248, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#38bdf8' }]}>
                {filesCount} Files
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>File Vault</Text>
          <Text style={styles.cardDescription}>
            Uploaded documents, OCR text, AI-readable storage & attachments.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Open Storage →</Text>
          </View>
        </TouchableOpacity>

        {/* 8. Routines Engine */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Routines')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>⏰</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(16, 185, 129, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#10b981' }]}>
                {routines.active} Active
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Routines Engine</Text>
          <Text style={styles.cardDescription}>
            Self-prompting recurring cron engine for scheduled background tasks.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Configure Routines →</Text>
          </View>
        </TouchableOpacity>

        {/* 9. Live Pulse */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('LivePulse')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>📈</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(244, 63, 94, 0.12)' }]}>
              <Text style={[styles.badgeText, { color: '#f43f5e' }]}>Realtime</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Live Pulse</Text>
          <Text style={styles.cardDescription}>
            Weather radar, breaking tech news feeds & financial stock quotes.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>View Live Pulse →</Text>
          </View>
        </TouchableOpacity>

        {/* 10. Secret Vault */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(244, 63, 94, 0.25)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('SecretVault')}
        >
          <View style={styles.cardHeader}>
            <View style={styles.cardIconWrap}>
              <Text style={styles.cardIcon}>🔒</Text>
            </View>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(244, 63, 94, 0.15)' }]}>
              <Text style={[styles.badgeText, { color: '#f43f5e' }]}>PIN Encrypted</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Secret Vault</Text>
          <Text style={styles.cardDescription}>
            Confidential encrypted notes & hidden private conversations.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#f43f5e' }]}>Enter Vault →</Text>
          </View>
        </TouchableOpacity>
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
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.2)',
    shadowColor: '#00f2fe',
    shadowOpacity: 0.15,
    shadowRadius: 12,
  },
  bannerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    marginBottom: 4,
  },
  bannerLogo: {
    width: 54,
    height: 54,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#00f2fe',
    overflow: 'hidden',
    shadowColor: '#00f2fe',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
    flexShrink: 0,
  },
  bannerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: 6,
  },
  bannerPulse: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00f2fe',
  },
  bannerBadgeText: { color: '#00f2fe', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  liveClock: { color: '#475569', fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  bannerTitle: { fontSize: 20, fontWeight: '900', color: '#f8fafc', marginBottom: 3 },
  bannerSubtitle: { fontSize: 12, color: '#64748b', lineHeight: 16 },
  grid: { gap: 12 },
  card: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#131826',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardIcon: { fontSize: 20 },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeText: { fontSize: 10, fontWeight: '800' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc', marginBottom: 3 },
  cardDescription: { fontSize: 12, color: '#64748b', lineHeight: 16, marginBottom: 12 },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cardActionText: { color: '#38bdf8', fontSize: 12, fontWeight: '700' },
});
