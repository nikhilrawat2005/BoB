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
import { getAuth } from 'firebase/auth';
import { getHQSummary } from '../lib/api';

export default function HQScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const user = getAuth().currentUser;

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
        <ActivityIndicator size="large" color="#fff" />
        <Text style={styles.loadingText}>Loading Bob HQ...</Text>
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
          paddingLeft: insets.left + 20,
          paddingRight: insets.right + 20,
        },
      ]}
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
      {/* Top Banner */}
      <View style={styles.banner}>
        <View style={styles.bannerBadge}>
          <Text style={styles.bannerBadgeText}>⚡ HQ CORE ONLINE</Text>
        </View>
        <Text style={styles.bannerTitle}>🏠 Bob HQ Dashboard</Text>
        <Text style={styles.bannerSubtitle}>
          Interconnected headquarters — all your domains, memories, and workspaces in one unified view.
        </Text>
      </View>

      {/* Grid of HQ Cards */}
      <View style={styles.grid}>
        {/* 1. Memory Hub */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Memory')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🧠</Text>
            <View style={styles.badgePill}>
              <Text style={styles.badgeText}>{factsCount} Saved</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Memory Hub</Text>
          <Text style={styles.cardDescription}>
            Domain-isolated memory points, habits & personal preferences.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Manage Memory →</Text>
          </View>
        </TouchableOpacity>

        {/* 2. Hackathons Workspace */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Hackathons')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🏆</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(234, 179, 8, 0.15)' }]}>
              <Text style={[styles.badgeText, { color: '#eab308' }]}>
                {hackathons.active} Active
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Hackathons</Text>
          <Text style={styles.cardDescription}>
            Problem statements, knowledge panels & dedicated hackathon chats.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Open Workspace →</Text>
          </View>
        </TouchableOpacity>

        {/* 3. Stalking Intelligence */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Stalker')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🕵️</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(168, 85, 247, 0.15)' }]}>
              <Text style={[styles.badgeText, { color: '#c084fc' }]}>
                {stalking.ready} Profiles
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Stalker Intelligence</Text>
          <Text style={styles.cardDescription}>
            Deep-dive profile cards, LinkedIn & GitHub intelligence analysis.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Inspect Profiles →</Text>
          </View>
        </TouchableOpacity>

        {/* 4. File Vault & Storage */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('FileVault')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>📁</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(59, 130, 246, 0.15)' }]}>
              <Text style={[styles.badgeText, { color: '#60a5fa' }]}>
                {filesCount} Files
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>File Vault</Text>
          <Text style={styles.cardDescription}>
            Uploaded documents, OCR text, AI-readable storage & downloads.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Open Storage →</Text>
          </View>
        </TouchableOpacity>

        {/* 5. Routines Engine */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Routines')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>⏰</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(34, 197, 94, 0.15)' }]}>
              <Text style={[styles.badgeText, { color: '#4ade80' }]}>
                {routines.active} Active
              </Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Routines Engine</Text>
          <Text style={styles.cardDescription}>
            Self-prompting recurring engine for scheduled updates & tasks.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Configure Routines →</Text>
          </View>
        </TouchableOpacity>

        {/* 6. Live Pulse */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('LivePulse')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>📈</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(239, 68, 68, 0.15)' }]}>
              <Text style={[styles.badgeText, { color: '#f87171' }]}>Realtime</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Live Pulse</Text>
          <Text style={styles.cardDescription}>
            Weather forecasts, breaking news headlines & stock quotes.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>View Live Data →</Text>
          </View>
        </TouchableOpacity>

        {/* 7. Keys Limit */}
        <TouchableOpacity
          style={styles.card}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Keys')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🔑</Text>
            <View style={styles.badgePill}>
              <Text style={styles.badgeText}>API Health</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Keys Limit</Text>
          <Text style={styles.cardDescription}>
            OpenRouter key health, auto-rotations & exhausted meters.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={styles.cardActionText}>Check Keys →</Text>
          </View>
        </TouchableOpacity>

        {/* 8. Secret Vault */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(239, 68, 68, 0.3)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('SecretVault')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🔒</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(239, 68, 68, 0.2)' }]}>
              <Text style={[styles.badgeText, { color: '#ff6b6b' }]}>PIN Locked</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Secret Vault</Text>
          <Text style={styles.cardDescription}>
            Encrypted confidential notes & hidden private conversations.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#ff6b6b' }]}>Enter Vault →</Text>
          </View>
        </TouchableOpacity>

        {/* 9. SEO Studio */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(59, 130, 246, 0.3)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Seo')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🔍</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(59, 130, 246, 0.2)' }]}>
              <Text style={[styles.badgeText, { color: '#60a5fa' }]}>Diagnostics</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>SEO Studio</Text>
          <Text style={styles.cardDescription}>
            Full technical SEO audits, TTFB latency, Next-Gen WebP, H1 NLP & Schema Rich Snippets.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#60a5fa' }]}>Audit Sites →</Text>
          </View>
        </TouchableOpacity>

        {/* 10. Deep Web Research */}
        <TouchableOpacity
          style={[styles.card, { borderColor: 'rgba(168, 85, 247, 0.3)' }]}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Research')}
        >
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🔬</Text>
            <View style={[styles.badgePill, { backgroundColor: 'rgba(168, 85, 247, 0.2)' }]}>
              <Text style={[styles.badgeText, { color: '#c084fc' }]}>Gemini AI</Text>
            </View>
          </View>
          <Text style={styles.cardTitle}>Deep Research</Text>
          <Text style={styles.cardDescription}>
            Multi-source web crawling, tech architecture extraction & high-yield exam study notes.
          </Text>
          <View style={styles.cardFooter}>
            <Text style={[styles.cardActionText, { color: '#c084fc' }]}>Start Research →</Text>
          </View>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  content: { paddingTop: 20 },
  center: {
    flex: 1,
    backgroundColor: '#0b0b0f',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#888', marginTop: 14, fontSize: 13 },
  banner: {
    backgroundColor: '#16161f',
    borderRadius: 18,
    padding: 20,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#242432',
  },
  bannerBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 10,
  },
  bannerBadgeText: { color: '#aaa', fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  bannerTitle: { fontSize: 24, fontWeight: '700', color: '#fff', marginBottom: 6 },
  bannerSubtitle: { fontSize: 13, color: '#888', lineHeight: 18 },
  grid: { gap: 14 },
  card: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardIcon: { fontSize: 26 },
  badgePill: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  cardTitle: { fontSize: 17, fontWeight: '700', color: '#fff', marginBottom: 4 },
  cardDescription: { fontSize: 12, color: '#777', lineHeight: 17, marginBottom: 12 },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: '#1c1c28',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cardActionText: { color: '#3b82f6', fontSize: 12, fontWeight: '600' },
});
