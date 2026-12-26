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
import { StarDotsBg } from '../components/StarDotsBg';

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
    <View style={styles.root}>
      <StarDotsBg />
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
            tintColor="#ffffff"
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
            <Text style={[styles.switchCode, persona === 'bob' && styles.switchCodeActive]}>BOB</Text>
            <Text style={[styles.switchLabel, persona === 'bob' && styles.switchLabelActive]}>
              Bob HQ
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.switchTab, persona === 'builder' && styles.switchTabActive]}
            onPress={() => setPersona('builder')}
            activeOpacity={0.8}
          >
            <Text style={[styles.switchCode, persona === 'builder' && styles.switchCodeActive]}>BLD</Text>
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
          {/* 1. Hackathons Radar (White-Framed Space Box + Sky Blue Font Accent) */}
          <TouchableOpacity
            style={[styles.card, styles.cardWhiteFrame]}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('LivePulse')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardCodePill}>
                <Text style={[styles.cardCodeText, { color: '#ffffff' }]}>HCK</Text>
              </View>
              <View style={styles.badgePill}>
                <Text style={[styles.badgeText, { color: '#60a5fa' }]}>AI RADAR</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Hackathon Radar</Text>
            <Text style={styles.cardDescription}>
              Autonomous CSE discovery across Devpost, Unstop & Devfolio, plus instant Smart-Paste & tracking.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#60a5fa' }]}>LAUNCH RADAR →</Text>
            </View>
          </TouchableOpacity>

          {/* 2. Developer Dossier & Radar (White-Framed Space Box + Cyan Font Accent) */}
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('Stalker')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardCodePill}>
                <Text style={[styles.cardCodeText, { color: '#38bdf8' }]}>RAD</Text>
              </View>
              <View style={styles.badgePill}>
                <Text style={[styles.badgeText, { color: '#38bdf8' }]}>
                  {stalking.ready} PROFILES
                </Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Developer Radar</Text>
            <Text style={styles.cardDescription}>
              Technical developer radar, GitHub commit velocity & professional intelligence.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#38bdf8' }]}>INSPECT PROFILES →</Text>
            </View>
          </TouchableOpacity>

          {/* 3. Deep Web Research (White-Framed Space Box + Violet Font Accent) */}
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('Research')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardCodePill}>
                <Text style={[styles.cardCodeText, { color: '#c084fc' }]}>RES</Text>
              </View>
              <View style={styles.badgePill}>
                <Text style={[styles.badgeText, { color: '#c084fc' }]}>GEMINI AI</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Deep Research & Study</Text>
            <Text style={styles.cardDescription}>
              Web page deep crawling, tech stack extraction & high-yield study cheat-sheets.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#c084fc' }]}>RUN RESEARCH →</Text>
            </View>
          </TouchableOpacity>

          {/* 5. Resume Builder (White-Framed Space Box + Emerald Font Accent) */}
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('Resume')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardCodePill}>
                <Text style={[styles.cardCodeText, { color: '#34d399' }]}>ATS</Text>
              </View>
              <View style={styles.badgePill}>
                <Text style={[styles.badgeText, { color: '#34d399' }]}>AI ARCHITECT</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>Resume Builder</Text>
            <Text style={styles.cardDescription}>
              AI Resume Architect & ATS Scanner — optimize technical resumes, sync GitHub repos & track ATS scores.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#34d399' }]}>OPEN WORKSPACE →</Text>
            </View>
          </TouchableOpacity>
        </View>
      ) : (
        /* ═════════════════ BUILDER HQ CARDS ═════════════════ */
        <View style={styles.grid}>
          {/* 1. Reel Knowledge Web (White-Framed Space Box + Sky Blue Font Accent) */}
          <TouchableOpacity
            style={[styles.card, styles.cardWhiteFrame]}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('ReelWeb')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardCodePill}>
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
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
                    <Text style={[styles.badgeText, { color: '#60a5fa' }]}>
                      {reelWeb.processingCount} PROCESSING
                    </Text>
                  </View>
                ) : (
                  <View style={styles.badgePill}>
                    <Text style={[styles.badgeText, { color: '#60a5fa' }]}>MIND MAP</Text>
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
              <Text style={[styles.cardActionText, { color: '#60a5fa' }]}>OPEN REEL WEB →</Text>
            </View>
          </TouchableOpacity>

          {/* 2. SEO Studio (White-Framed Space Box + Amber Font Accent) */}
          <TouchableOpacity
            style={styles.card}
            activeOpacity={0.82}
            onPress={() => navigation.navigate('Seo')}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardCodePill}>
                <Text style={[styles.cardCodeText, { color: '#fbbf24' }]}>SEO</Text>
              </View>
              <View style={styles.badgePill}>
                <Text style={[styles.badgeText, { color: '#fbbf24' }]}>DIAGNOSTICS & AI</Text>
              </View>
            </View>
            <Text style={styles.cardTitle}>SEO Studio & Audit</Text>
            <Text style={styles.cardDescription}>
              Full website SEO audit, Core Web Vitals, Google SERP Preview, unified Issues diagnostic & AI Action Plan export.
            </Text>
            <View style={styles.cardFooter}>
              <Text style={[styles.cardActionText, { color: '#fbbf24' }]}>LAUNCH SEO STUDIO →</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { paddingTop: 14 },
  center: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#ffffff', marginTop: 14, fontSize: 13, fontWeight: '700', fontFamily: 'monospace' },
  personaSwitchRow: {
    flexDirection: 'row',
    marginBottom: 14,
    backgroundColor: 'rgba(6, 8, 12, 0.88)',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  switchTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 9,
    gap: 7,
  },
  switchTabActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  switchCode: { fontSize: 10, fontWeight: '800', fontFamily: 'monospace', color: '#94a3b8' },
  switchCodeActive: { color: '#60a5fa' },
  switchLabel: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  switchLabelActive: { color: '#ffffff', fontWeight: '800' },
  banner: {
    backgroundColor: 'rgba(4, 5, 9, 0.86)',
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
  },
  bannerBuilder: {
    borderColor: '#ffffff',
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
    borderColor: '#ffffff',
    overflow: 'hidden',
    flexShrink: 0,
  },
  bannerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 6,
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: 6,
  },
  bannerBadgeBuilder: {
    borderColor: 'rgba(251, 191, 36, 0.65)',
  },
  bannerPulse: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34d399',
  },
  bannerBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6, fontFamily: 'monospace' },
  bannerTitle: { fontSize: 20, fontWeight: '900', color: '#ffffff', marginBottom: 3, letterSpacing: -0.4 },
  bannerSubtitle: { fontSize: 12, color: '#cbd5e1', lineHeight: 16 },
  grid: { gap: 14 },
  card: {
    backgroundColor: 'rgba(4, 5, 9, 0.84)',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1.5,
    borderBottomWidth: 3.5,
    borderColor: 'rgba(255, 255, 255, 0.56)',
    borderBottomColor: 'rgba(255, 255, 255, 0.30)',
  },
  cardWhiteFrame: {
    borderColor: '#ffffff',
    borderBottomColor: 'rgba(255, 255, 255, 0.45)',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardCodePill: {
    minWidth: 44,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardCodeText: {
    fontSize: 11,
    fontWeight: '800',
    fontFamily: 'monospace',
    letterSpacing: 1,
  },
  badgePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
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
    backgroundColor: 'rgba(96, 165, 250, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  processingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#60a5fa',
  },
  reelStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 12,
  },
  reelStatPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  reelStatText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  badgeText: { fontSize: 10, fontWeight: '800', fontFamily: 'monospace', letterSpacing: 0.5 },
  cardTitle: { fontSize: 17, fontWeight: '800', color: '#ffffff', marginBottom: 4, letterSpacing: -0.3 },
  cardDescription: { fontSize: 12, color: '#cbd5e1', lineHeight: 17, marginBottom: 12 },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.2)',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cardActionText: { fontSize: 11, fontWeight: '800', fontFamily: 'monospace', letterSpacing: 0.5 },
});
