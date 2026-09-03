import React, { useCallback, useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Image,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getHQSummary } from '../lib/api';

export default function HQScreen({ route, navigation }: any) {
  const insets = useSafeAreaInsets();
  const initialPersona = route?.params?.initialPersona || 'bob';
  const [persona, setPersona] = useState<'bob' | 'builder'>(initialPersona);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (route?.params?.initialPersona) {
      setPersona(route.params.initialPersona);
    }
  }, [route?.params?.initialPersona]);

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
      {/* 1. Persona Dual-Track HQ Switcher */}
      <View style={styles.personaSwitchRow}>
        <TouchableOpacity
          style={[styles.switchTab, persona === 'bob' && styles.switchTabActive]}
          onPress={() => setPersona('bob')}
          activeOpacity={0.8}
        >
          <Text style={styles.switchIcon}>⚡</Text>
          <Text style={[styles.switchLabel, persona === 'bob' && styles.switchLabelActive]}>
            Bob HQ
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.switchTab, persona === 'builder' && styles.switchTabActive]}
          onPress={() => setPersona('builder')}
          activeOpacity={0.8}
        >
          <Text style={styles.switchIcon}>🏗️</Text>
          <Text style={[styles.switchLabel, persona === 'builder' && styles.switchLabelActive]}>
            Builder HQ
          </Text>
        </TouchableOpacity>
      </View>

      {/* 2. Tactical Command Banner */}
      <View style={[styles.banner, persona === 'builder' && styles.bannerBuilder]}>
        <View style={styles.bannerHeaderRow}>
          <Image
            source={require('../../assets/icon.png')}
            style={[styles.bannerLogo, persona === 'builder' && { borderColor: '#f59e0b' }]}
            resizeMode="cover"
          />
          <View style={{ flex: 1 }}>
            <View style={[styles.bannerBadge, persona === 'builder' && styles.bannerBadgeBuilder]}>
              <View style={[styles.bannerPulse, persona === 'builder' && { backgroundColor: '#f59e0b' }]} />
              <Text style={[styles.bannerBadgeText, persona === 'builder' && { color: '#f59e0b' }]}>
                {persona === 'builder' ? 'BUILDER CORE • ONLINE' : 'HQ CORE v2.5 • ONLINE'}
              </Text>
            </View>
            <Text style={styles.bannerTitle}>
              {persona === 'builder' ? 'Builder Command HQ' : 'Autonomous Command HQ'}
            </Text>
            <Text style={styles.bannerSubtitle}>
              {persona === 'builder'
                ? 'Builder workspace — dedicated development tools, SEO diagnostics & software architecture.'
                : 'Centralized mission control — Hackathons, Developer Dossiers, Research Radars & Encrypted Vaults.'}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Dynamic Cards Grid based on Active Persona */}
      {persona === 'bob' ? (
        /* ═════════════════ BOB AUTONOMOUS HQ CARDS ═════════════════ */
        <View style={styles.grid}>
          {/* 1. Hackathons Workspace */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(234, 179, 8, 0.25)' }]}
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
              <Text style={[styles.cardActionText, { color: '#facc15' }]}>Open Workspace →</Text>
            </View>
          </TouchableOpacity>

          {/* 2. Developer Dossier & Radar */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(168, 85, 247, 0.25)' }]}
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
            <Text style={styles.cardTitle}>Developer Radar</Text>
            <Text style={styles.cardDescription}>
              Technical developer radar, GitHub commit velocity & professional intelligence.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#c084fc' }]}>Inspect Profiles →</Text>
            </View>
          </TouchableOpacity>

          {/* 3. Deep Web Research */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(56, 189, 248, 0.25)' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Research')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardIconWrap}>
                <Text style={styles.cardIcon}>🔬</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(56, 189, 248, 0.12)' }]}>
                <Text style={[styles.badgeText, { color: '#38bdf8' }]}>Gemini AI</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Deep Research & Study</Text>
            <Text style={styles.cardDescription}>
              Web page deep crawling, tech stack extraction & high-yield study cheat-sheets.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#38bdf8' }]}>Run Research →</Text>
            </View>
          </TouchableOpacity>

          {/* 4. Secret Vault */}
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

          {/* 5. Live Pulse — Hackathon Radar */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(139, 92, 246, 0.3)' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('LivePulse')}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconWrap, { backgroundColor: 'rgba(139, 92, 246, 0.15)' }]}>
                <Text style={styles.cardIcon}>⚡</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(139, 92, 246, 0.15)' }]}>
                <Text style={[styles.badgeText, { color: '#c084fc' }]}>Live Radar</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Live Pulse (Hackathons)</Text>
            <Text style={styles.cardDescription}>
              Autonomous CSE hackathons discovery from Devpost, Unstop & Devfolio with 4-day cycle radar.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#c084fc' }]}>Launch Discovery Hub →</Text>
            </View>
          </TouchableOpacity>

          {/* 6. Resume Builder */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(56, 189, 248, 0.25)' }]}
            activeOpacity={0.8}
            onPress={() => Alert.alert('Resume Builder', '📄 Resume Builder workspace is ready for development! You can configure your ATS templates and profile here.')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardIconWrap}>
                <Text style={styles.cardIcon}>📄</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(56, 189, 248, 0.12)' }]}>
                <Text style={[styles.badgeText, { color: '#38bdf8' }]}>Workspace</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Resume Builder</Text>
            <Text style={styles.cardDescription}>
              AI Resume Architect & ATS Scanner — optimize technical resumes for high shortlist probability.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#38bdf8' }]}>Open Workspace →</Text>
            </View>
          </TouchableOpacity>
        </View>
      ) : (
        /* ═════════════════ BUILDER HQ CARDS ═════════════════ */
        <View style={styles.grid}>
          {/* 1. SEO Studio */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(245, 158, 11, 0.35)' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Seo')}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconWrap, { backgroundColor: 'rgba(245, 158, 11, 0.12)' }]}>
                <Text style={styles.cardIcon}>🔍</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(245, 158, 11, 0.15)' }]}>
                <Text style={[styles.badgeText, { color: '#f59e0b' }]}>Diagnostics & AI</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>SEO Studio & Audit</Text>
            <Text style={styles.cardDescription}>
              Complete website SEO audit, Core Web Vitals, Google SERP Preview, Gemini Action Plans & SEO Assistant Chat.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#f59e0b' }]}>Launch SEO Studio →</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  content: { paddingTop: 14 },
  center: {
    flex: 1,
    backgroundColor: '#040508',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#38bdf8', marginTop: 14, fontSize: 13, fontWeight: '600' },
  personaSwitchRow: {
    flexDirection: 'row',
    marginBottom: 14,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  switchTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
    gap: 6,
  },
  switchTabActive: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  switchIcon: { fontSize: 13 },
  switchLabel: { color: '#64748b', fontSize: 12, fontWeight: '600' },
  switchLabelActive: { color: '#00f2fe', fontWeight: '800' },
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
  bannerBuilder: {
    borderColor: 'rgba(245, 158, 11, 0.25)',
    shadowColor: '#f59e0b',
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
  bannerBadgeBuilder: {
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
  },
  bannerPulse: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00f2fe',
  },
  bannerBadgeText: { color: '#00f2fe', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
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
