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
import Svg, { Circle, Line } from 'react-native-svg';
import { getHQSummary } from '../lib/api';
import { getCached, setCache } from '../lib/cache';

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

  const loadData = useCallback(async (forceRefresh = false) => {
    try {
      // 5-minute in-memory cache — prevents hammering Firestore on every screen focus
      const HQ_TTL = 5 * 60 * 1000;
      if (!forceRefresh) {
        const cached = getCached<any>('hq_summary', HQ_TTL);
        if (cached) {
          setData(cached);
          setLoading(false);
          setRefreshing(false);
          return;
        }
      }
      const summary = await getHQSummary(forceRefresh);
      setCache('hq_summary', summary);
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
        <ActivityIndicator size="large" color="#4f7df3" />
        <Text style={styles.loadingText}>Initializing Command Center...</Text>
      </View>
    );
  }

  const hackathons = data?.hackathons || { count: 0, active: 0, participating: 0 };
  const stalking = data?.stalking || { count: 0, ready: 0 };
  const reelWeb = data?.reelWeb || {
    nodesCount: 0,
    edgesCount: 0,
    reelsCount: 0,
    processingCount: 0,
    topNodes: [],
  };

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
            loadData(true); // force-bypass cache on manual pull-to-refresh
          }}
          tintColor="#4f7df3"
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
                : 'Centralized mission control — Hackathons, Developer Dossiers, Research Radars & Live Growth Tools.'}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Dynamic Cards Grid based on Active Persona */}
      {persona === 'bob' ? (
        /* ═════════════════ BOB AUTONOMOUS HQ CARDS ═════════════════ */
        <View style={styles.grid}>
          {/* 1. Hackathons Radar */}
          <TouchableOpacity
            style={[styles.card, { borderColor: '#222733' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('LivePulse')}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconWrap, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                <Text style={styles.cardIcon}>⚡</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                <Text style={[styles.badgeText, { color: '#93b4fa' }]}>
                  AI Radar
                </Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Hackathon Radar</Text>
            <Text style={styles.cardDescription}>
              Autonomous CSE discovery across Devpost, Unstop & Devfolio, plus instant Smart-Paste & tracking.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#93b4fa' }]}>Launch Radar →</Text>
            </View>
          </TouchableOpacity>

          {/* 2. Developer Dossier & Radar */}
          <TouchableOpacity
            style={[styles.card, { borderColor: '#222733' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Stalker')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardIconWrap}>
                <Text style={styles.cardIcon}>🕵️</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                <Text style={[styles.badgeText, { color: '#93b4fa' }]}>
                  {stalking.ready} Profiles
                </Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Developer Radar</Text>
            <Text style={styles.cardDescription}>
              Technical developer radar, GitHub commit velocity & professional intelligence.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#93b4fa' }]}>Inspect Profiles →</Text>
            </View>
          </TouchableOpacity>

          {/* 3. Deep Web Research */}
          <TouchableOpacity
            style={[styles.card, { borderColor: '#222733' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Research')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardIconWrap}>
                <Text style={styles.cardIcon}>🔬</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                <Text style={[styles.badgeText, { color: '#93b4fa' }]}>Gemini AI</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Deep Research & Study</Text>
            <Text style={styles.cardDescription}>
              Web page deep crawling, tech stack extraction & high-yield study cheat-sheets.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#93b4fa' }]}>Run Research →</Text>
            </View>
          </TouchableOpacity>


          {/* 5. Resume Builder */}
          <TouchableOpacity
            style={[styles.card, { borderColor: '#222733' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('Resume')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardIconWrap}>
                <Text style={styles.cardIcon}>📄</Text>
              </View>
              <View style={[styles.badgePill, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                <Text style={[styles.badgeText, { color: '#93b4fa' }]}>AI Architect</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Resume Builder</Text>
            <Text style={styles.cardDescription}>
              AI Resume Architect & ATS Scanner — optimize technical resumes, sync GitHub repos & track ATS scores.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#93b4fa' }]}>Open Workspace →</Text>
            </View>
          </TouchableOpacity>
        </View>
      ) : (
        /* ═════════════════ BUILDER HQ CARDS ═════════════════ */
        <View style={styles.grid}>
          {/* 1. Reel Knowledge Web */}
          <TouchableOpacity
            style={[styles.card, { borderColor: 'rgba(79, 125, 243, 0.25)' }]}
            activeOpacity={0.8}
            onPress={() => navigation.navigate('ReelWeb')}
          >
            <View style={styles.cardHeader}>
              <View style={[styles.cardIconWrap, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#6b93f8" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <Circle cx="12" cy="12" r="3" />
                  <Circle cx="4" cy="6" r="2" />
                  <Circle cx="20" cy="6" r="2" />
                  <Circle cx="4" cy="18" r="2" />
                  <Circle cx="20" cy="18" r="2" />
                  <Line x1="6" y1="7" x2="9.5" y2="10" />
                  <Line x1="18" y1="7" x2="14.5" y2="10" />
                  <Line x1="6" y1="17" x2="9.5" y2="14" />
                  <Line x1="18" y1="17" x2="14.5" y2="14" />
                </Svg>
              </View>
              <View style={styles.cardBadgesRow}>
                {Number(reelWeb.processingCount) > 0 ? (
                  <View style={[styles.badgePill, styles.processingBadgePill]}>
                    <View style={styles.processingDot} />
                    <Text style={[styles.badgeText, { color: '#93b4fa' }]}>
                      {reelWeb.processingCount} Processing
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.badgePill, { backgroundColor: 'rgba(79, 125, 243, 0.12)' }]}>
                    <Text style={[styles.badgeText, { color: '#93b4fa' }]}>
                      Mind Map
                    </Text>
                  </View>
                )}
              </View>
            </View>
            <Text style={styles.cardTitle}>Reel Knowledge Web</Text>
            <Text style={styles.cardDescription}>
              Turn shared Instagram tech reels into an interconnected Obsidian mind map — voice STT, frame OCR, GitHub repo research & Grand Chat.
            </Text>
            <View style={styles.reelStatsRow}>
              <View style={styles.reelStatPill}>
                <Text style={styles.reelStatText}>{reelWeb.nodesCount ?? 0} nodes</Text>
              </View>
              <View style={styles.reelStatPill}>
                <Text style={styles.reelStatText}>{reelWeb.edgesCount ?? 0} links</Text>
              </View>
              <View style={styles.reelStatPill}>
                <Text style={styles.reelStatText}>{reelWeb.reelsCount ?? 0} reels</Text>
              </View>
            </View>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#93b4fa' }]}>Open Reel Web →</Text>
            </View>
          </TouchableOpacity>

          {/* 2. SEO Studio */}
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
              Full website SEO audit, Core Web Vitals, Google SERP Preview, unified Issues diagnostic & AI Action Plan export.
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
  container: { flex: 1, backgroundColor: '#0b0d10' },
  content: { paddingTop: 14 },
  center: {
    flex: 1,
    backgroundColor: '#0b0d10',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#93b4fa', marginTop: 14, fontSize: 13, fontWeight: '600' },
  personaSwitchRow: {
    flexDirection: 'row',
    marginBottom: 14,
    backgroundColor: '#141820',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: '#222733',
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
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  switchIcon: { fontSize: 13 },
  switchLabel: { color: '#71717a', fontSize: 12, fontWeight: '600' },
  switchLabelActive: { color: '#93b4fa', fontWeight: '800' },
  banner: {
    backgroundColor: '#141820',
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#222733',
  },
  bannerBuilder: {
    borderColor: 'rgba(245, 158, 11, 0.25)',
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
    borderWidth: 1,
    borderColor: '#2d3444',
    overflow: 'hidden',
    flexShrink: 0,
  },
  bannerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: 6,
  },
  bannerBadgeBuilder: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
  },
  bannerPulse: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#4f7df3',
  },
  bannerBadgeText: { color: '#93b4fa', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  bannerTitle: { fontSize: 20, fontWeight: '900', color: '#f3f4f6', marginBottom: 3 },
  bannerSubtitle: { fontSize: 12, color: '#a1a1aa', lineHeight: 16 },
  grid: { gap: 12 },
  card: {
    backgroundColor: '#141820',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#222733',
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
    backgroundColor: '#1a1f29',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardIcon: { fontSize: 20 },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  cardBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  processingBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(79, 125, 243, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  processingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#4f7df3',
  },
  reelStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  reelStatPill: {
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: '#222733',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  reelStatText: {
    color: '#a1a1aa',
    fontSize: 11,
    fontWeight: '700',
  },
  badgeText: { fontSize: 10, fontWeight: '800' },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#f3f4f6', marginBottom: 3 },
  cardDescription: { fontSize: 12, color: '#a1a1aa', lineHeight: 16, marginBottom: 12 },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: '#222733',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cardActionText: { color: '#93b4fa', fontSize: 12, fontWeight: '700' },
});
