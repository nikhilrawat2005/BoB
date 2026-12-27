import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import Svg, { Circle, Line, Path, Polygon, Polyline } from 'react-native-svg';
import {
  deleteReelJob,
  getReelWebGraph,
  ingestReelUrls,
  pumpReelQueue,
  ReelWebEdge,
  ReelWebGraphResponse,
  ReelWebJob,
  ReelWebNode,
  reprocessReelSource,
  resetReelWebGraph,
  triggerReelMetadataFallback,
  uploadReelMp4Fallback,
} from '../lib/api';
import { clearCache } from '../lib/cache';
import {
  ACTIVE_REEL_JOB_STATUSES,
  computeCosmicGraphLayout,
  formatDomainLabel,
  formatElapsedLabel,
  getDomainColor,
  isNodeHub,
  jobDisplayTitle,
  nodeMatchesFilter,
  PositionedNode,
  RW_JOB_STAGES,
  stageIndexForStatus,
  WORKING_REEL_JOB_STATUSES,
} from '../lib/reelWebUtils';
import ReelCosmicMap from '../components/ReelCosmicMap';
import ReelNodeReaderModal from '../components/ReelNodeReaderModal';
import ReelGrandChatModal from '../components/ReelGrandChatModal';

const MAX_MP4_BYTES = 4.5 * 1024 * 1024;

type ExplorerMode = 'map' | 'list';

type TopicGroup = {
  key: string;
  hub: ReelWebNode | null;
  domain: string;
  children: ReelWebNode[];
};

function buildHierarchicalTopics(
  filteredNodes: ReelWebNode[],
  edges: ReelWebEdge[]
): TopicGroup[] {
  const hubs = filteredNodes.filter((n) => isNodeHub(n));
  const nonHubs = filteredNodes.filter((n) => !isNodeHub(n));
  const hubIds = new Set(hubs.map((h) => h.id));

  // Map each child node to a connected hub if present
  const childToHub = new Map<string, string>();
  for (const e of edges) {
    if (hubIds.has(e.toNodeId) && !hubIds.has(e.fromNodeId)) {
      if (!childToHub.has(e.fromNodeId)) childToHub.set(e.fromNodeId, e.toNodeId);
    } else if (hubIds.has(e.fromNodeId) && !hubIds.has(e.toNodeId)) {
      if (!childToHub.has(e.toNodeId)) childToHub.set(e.toNodeId, e.fromNodeId);
    }
  }

  const assignedChildren = new Set<string>();
  const groups: TopicGroup[] = [];

  for (const hub of hubs) {
    const hubDomain = String(hub.domain || 'general').toLowerCase();
    const children = nonHubs.filter((n) => {
      if (assignedChildren.has(n.id)) return false;
      const mappedHub = childToHub.get(n.id);
      if (mappedHub === hub.id) return true;
      if (!mappedHub && String(n.domain || 'general').toLowerCase() === hubDomain) {
        return true;
      }
      return false;
    });
    children.forEach((c) => assignedChildren.add(c.id));
    children.sort((a, b) => (b.reelCount || 0) - (a.reelCount || 0));
    groups.push({
      key: hub.id,
      hub,
      domain: hubDomain,
      children,
    });
  }

  const remaining = nonHubs.filter((n) => !assignedChildren.has(n.id));
  if (remaining.length > 0) {
    const byDom = new Map<string, ReelWebNode[]>();
    for (const n of remaining) {
      const dom = String(n.domain || 'general').toLowerCase();
      const arr = byDom.get(dom) || [];
      arr.push(n);
      byDom.set(dom, arr);
    }
    for (const [dom, list] of byDom.entries()) {
      list.sort((a, b) => (b.reelCount || 0) - (a.reelCount || 0));
      groups.push({
        key: `dom_${dom}`,
        hub: null,
        domain: dom,
        children: list,
      });
    }
  }

  return groups;
}

function studyStatusMeta(status?: string): { label: string; color: string } {
  if (status === 'applied') return { label: 'Applied', color: '#22c55e' };
  if (status === 'studying') return { label: 'Studying', color: '#f59e0b' };
  return { label: 'Unread', color: '#93b4fa' };
}

export default function ReelWebScreen({ route }: any) {
  const insets = useSafeAreaInsets();
  const [graph, setGraph] = useState<ReelWebGraphResponse>({
    nodes: [],
    edges: [],
    sources: [],
    jobs: [],
    stats: { nodesCount: 0, edgesCount: 0, reelsCount: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeHubId, setActiveHubId] = useState<string | null>(null);

  // Ingestion
  const [urlInput, setUrlInput] = useState('');
  const [forceReprocess, setForceReprocess] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMp4, setUploadingMp4] = useState(false);
  const [rebuildingLabel, setRebuildingLabel] = useState('');

  // Queue state
  const [queueCollapsed, setQueueCollapsed] = useState(false);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [optimisticJobs, setOptimisticJobs] = useState<ReelWebJob[]>([]);

  // Reflect incoming direct-share URLs immediately while App.tsx finishes POST /ingest
  useEffect(() => {
    const pending: string[] = Array.isArray(route?.params?.pendingUrls)
      ? route.params.pendingUrls
      : [];
    if (pending.length === 0) {
      setOptimisticJobs([]);
      return;
    }
    const nowIso = new Date().toISOString();
    setOptimisticJobs(
      pending.map((url, idx) => ({
        id: `optimistic_share_${idx}_${url}`,
        url,
        shortcode: url.split('/').filter(Boolean).pop() || 'Reel',
        status: 'queued',
        stepMessage: 'Captured from Instagram · Queuing with Bob...',
        createdAt: nowIso,
        updatedAt: nowIso,
      }))
    );
    setQueueCollapsed(false);
  }, [route?.params?.pendingUrls, route?.params?.refreshTs]);

  // Explorer & Modals
  const [explorerMode, setExplorerMode] = useState<ExplorerMode>('map');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDomain, setFilterDomain] = useState('all');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [readerNodeId, setReaderNodeId] = useState<string | null>(null);
  const [grandChatOpen, setGrandChatOpen] = useState(false);
  const [focusTrigger, setFocusTrigger] = useState<{ nodeId: string; ts: number } | null>(null);

  const prevPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const prevActiveCountRef = useRef(0);
  const loadingInFlightRef = useRef(false);
  const [isFocused, setIsFocused] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadGraph = useCallback(async () => {
    if (loadingInFlightRef.current) {
      setRefreshing(false);
      return;
    }
    loadingInFlightRef.current = true;
    try {
      const data = await getReelWebGraph();
      const normalized: ReelWebGraphResponse = {
        nodes: data?.nodes || [],
        edges: data?.edges || [],
        sources: data?.sources || [],
        jobs: data?.jobs || [],
        stats: data?.stats || {
          nodesCount: data?.nodes?.length || 0,
          edgesCount: data?.edges?.length || 0,
          reelsCount: data?.sources?.length || 0,
        },
      };
      setGraph(normalized);
      setLoadError(null);

      const activeNow = normalized.jobs.filter((j) =>
        ACTIVE_REEL_JOB_STATUSES.has(j.status)
      ).length;
      if (prevActiveCountRef.current > 0 && activeNow < prevActiveCountRef.current) {
        clearCache('hq_summary');
      }
      prevActiveCountRef.current = activeNow;
    } catch (err: any) {
      const msg = err?.message || 'Could not load Reel Knowledge Web.';
      console.error('[ReelWebScreen] Load error:', msg);
      setLoadError(msg);
    } finally {
      loadingInFlightRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      loadGraph();
      return () => {
        setIsFocused(false);
      };
    }, [loadGraph, route?.params?.refreshTs])
  );

  const hasActiveJobs = useMemo(
    () => (graph.jobs || []).some((j) => ACTIVE_REEL_JOB_STATUSES.has(j.status)),
    [graph.jobs]
  );

  useEffect(() => {
    if (!isFocused || !hasActiveJobs) return;
    const timer = setInterval(() => {
      loadGraph();
    }, 2800);
    return () => clearInterval(timer);
  }, [isFocused, hasActiveJobs, loadGraph]);

  const domainCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of graph.nodes) {
      const dom = String(n.domain || 'general').toLowerCase();
      map.set(dom, (map.get(dom) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [graph.nodes]);

  useEffect(() => {
    if (filterDomain !== 'all' && !domainCounts.some(([d]) => d === filterDomain)) {
      setFilterDomain('all');
    }
  }, [domainCounts, filterDomain]);

  const layout = useMemo(() => {
    const result = computeCosmicGraphLayout(graph.nodes, graph.edges, prevPosRef.current);
    const nextPos = new Map<string, { x: number; y: number }>();
    result.nodes.forEach((n) => nextPos.set(n.id, { x: n.x, y: n.y }));
    prevPosRef.current = nextPos;
    return result;
  }, [graph.nodes, graph.edges]);

  const filteredNodes = useMemo(
    () => graph.nodes.filter((n) => nodeMatchesFilter(n, filterDomain, searchTerm)),
    [graph.nodes, filterDomain, searchTerm]
  );

  const topicGroups = useMemo(
    () => buildHierarchicalTopics(filteredNodes, layout.edges),
    [filteredNodes, layout.edges]
  );

  const activeGroup = useMemo(
    () => (activeHubId ? topicGroups.find((g) => g.key === activeHubId) || null : null),
    [activeHubId, topicGroups]
  );

  useEffect(() => {
    if (activeHubId && !activeGroup) {
      setActiveHubId(null);
    }
  }, [activeHubId, activeGroup]);

  const subMapLayout = useMemo(() => {
    if (!activeGroup) return layout;
    const subNodesRaw = [
      ...(activeGroup.hub ? [activeGroup.hub] : []),
      ...activeGroup.children,
    ];
    const subSet = new Set(subNodesRaw.map((n) => n.id));
    const subEdgesRaw = graph.edges.filter(
      (e) => subSet.has(e.fromNodeId) && subSet.has(e.toNodeId)
    );
    return computeCosmicGraphLayout(subNodesRaw, subEdgesRaw, new Map());
  }, [activeGroup, graph.edges, layout]);

  async function handleIngestUrls() {
    const raw = urlInput.trim();
    if (!raw || submitting) return;

    const tokens = raw.split(/[\s,]+/).filter((t) => /instagram\.com|instagr\.am/i.test(t));
    const nowIso = new Date().toISOString();
    if (tokens.length > 0) {
      setOptimisticJobs(
        tokens.map((url, idx) => ({
          id: `optimistic_paste_${idx}_${Date.now()}`,
          url,
          shortcode: url.split('/').filter(Boolean).pop() || 'Reel',
          status: 'queued',
          stepMessage: 'Sending to Bob Stock Queue...',
          createdAt: nowIso,
          updatedAt: nowIso,
        }))
      );
      setQueueCollapsed(false);
    }

    setSubmitting(true);
    try {
      const res = await ingestReelUrls(raw, forceReprocess);
      setUrlInput('');
      setOptimisticJobs([]);
      clearCache('hq_summary');
      const jobs = res.jobs || [];
      const repoResults = res.repoResults || [];
      const websiteResults = res.websiteResults || [];
      const directResults = [...repoResults, ...websiteResults];
      const skipped = jobs.filter((j) => j.skippedDuplicate);
      if (skipped.length > 0 && skipped.length === jobs.length && directResults.length === 0) {
        const inQueue = skipped.filter((s) => s.reason === 'already_in_queue');
        if (inQueue.length === skipped.length) {
          Alert.alert(
            'Already in Stock Queue',
            `Already queued: ${inQueue.map((s) => s.shortcode || s.url).join(', ')}`
          );
        } else {
          Alert.alert(
            'Already in Mind Map',
            `Already mapped: ${skipped.map((s) => s.title || s.shortcode).join(', ')}. Toggle "Reprocess" to re-run.`
          );
        }
      } else if (skipped.length > 0 && jobs.length > 0) {
        Alert.alert(
          'Queued with Skips',
          `Added ${jobs.length - skipped.length} reel(s); skipped ${skipped.length} duplicate(s).`
        );
      }

      if (directResults.length > 0) {
        const added = directResults.filter((r) => r.status === 'added');
        const dupes = directResults.filter((r) => r.status === 'duplicate');
        const errs = directResults.filter((r) => r.status === 'error');
        const parts: string[] = [];
        if (added.length) {
          parts.push(added.map((r) => `Added ${r.repo || r.title || r.url} -> "${r.primaryNodeLabel || 'Mind Map'}"`).join('\n'));
        }
        if (dupes.length) {
          parts.push(dupes.map((r) => `${r.repo || r.title || r.url}: ${r.message || 'Already present in Mind Map.'}`).join('\n'));
        }
        if (errs.length) {
          parts.push(errs.map((r) => `${r.repo || r.url}: ${r.error}`).join('\n'));
        }
        if (parts.length) {
          Alert.alert(
            dupes.length && !added.length ? 'Already in Mind Map' : 'Mind Map Update',
            parts.join('\n\n')
          );
        }
      }
      await loadGraph();
    } catch (err: any) {
      setOptimisticJobs([]);
      Alert.alert('Queue Error', err.message || 'Could not queue reel(s).');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePickMp4(pendingJob?: { jobId?: string; url?: string }) {
    if (uploadingMp4) return;
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['video/mp4', 'video/quicktime', 'video/webm', 'video/*'],
      copyToCacheDirectory: true,
    });
    if (picked.canceled || !picked.assets?.[0]) return;

    const asset = picked.assets[0];
    let sizeBytes = typeof asset.size === 'number' ? asset.size : 0;
    if (!sizeBytes) {
      try {
        sizeBytes = new File(asset.uri).size;
      } catch {
        sizeBytes = 0;
      }
    }
    if (sizeBytes > MAX_MP4_BYTES) {
      Alert.alert(
        'File Too Large',
        'MP4 must be <= 4.5 MB for direct upload fallback.'
      );
      return;
    }

    setUploadingMp4(true);
    try {
      const res = await uploadReelMp4Fallback(
        {
          uri: asset.uri,
          name: asset.name || 'reel.mp4',
          mimeType: asset.mimeType || 'video/mp4',
          size: sizeBytes,
        },
        pendingJob
      );
      clearCache('hq_summary');
      await loadGraph();
      if (res?.linkedNodeIds?.[0]) {
        setSelectedNodeId(res.linkedNodeIds[0]);
        setReaderNodeId(res.linkedNodeIds[0]);
      }
    } catch (err: any) {
      Alert.alert('MP4 Upload Failed', err.message || 'Could not analyze uploaded MP4.');
    } finally {
      setUploadingMp4(false);
    }
  }

  function handleRebuildMindMap() {
    if (rebuildingLabel) return;
    const savedReelsCount = graph.sources?.length ?? 0;
    if (savedReelsCount === 0) {
      Alert.alert(
        'Nothing to Rebuild',
        'No saved reels are available yet. Add or sync a reel first before rebuilding the Mind Map.'
      );
      return;
    }
    Alert.alert(
      'Rebuild Mind Map?',
      `This will clear existing Mind Map nodes, links, study statuses, and custom node notes, then regenerate the graph from your ${savedReelsCount} saved reel(s). If any reel fails to reprocess, affected nodes may be missing until re-synced.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear & Rebuild',
          style: 'destructive',
          onPress: async () => {
            setRebuildingLabel('Resetting...');
            let resetSucceeded = false;
            try {
              const reset = await resetReelWebGraph();
              resetSucceeded = true;
              const sourceIds = Array.isArray(reset?.sourceIds) ? reset.sourceIds : [];
              const failed: { id: string; error: string }[] = [];
              let succeededCount = 0;

              for (let i = 0; i < sourceIds.length; i++) {
                const sid = sourceIds[i];
                setRebuildingLabel(`Rebuilding ${i + 1}/${sourceIds.length}...`);
                try {
                  await reprocessReelSource(sid);
                  succeededCount++;
                } catch (reelErr: any) {
                  failed.push({
                    id: sid,
                    error: reelErr?.message || 'Reprocess failed',
                  });
                }
              }

              setSelectedNodeId(null);
              setReaderNodeId(null);
              clearCache('hq_summary');
              await loadGraph();

              if (failed.length > 0) {
                Alert.alert(
                  'Rebuild Partially Completed',
                  `Rebuilt ${succeededCount} of ${sourceIds.length} reel(s), but ${failed.length} failed (${failed[0].error}). The Mind Map has been refreshed so you can inspect the current state and reprocess missing reels.`
                );
              }
            } catch (err: any) {
              if (resetSucceeded) {
                setSelectedNodeId(null);
                setReaderNodeId(null);
                clearCache('hq_summary');
                await loadGraph();
              }
              Alert.alert('Rebuild Failed', err?.message || 'Could not rebuild Mind Map.');
            } finally {
              setRebuildingLabel('');
            }
          },
        },
      ]
    );
  }

  async function handlePumpJob(jobId: string) {
    setBusyJobId(jobId);
    try {
      await pumpReelQueue();
      await loadGraph();
    } catch (err: any) {
      Alert.alert('Queue Error', err.message || 'Could not start next job.');
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleMetadataFallback(jobId: string) {
    setBusyJobId(jobId);
    try {
      await triggerReelMetadataFallback(jobId);
      clearCache('hq_summary');
      await loadGraph();
    } catch (err: any) {
      Alert.alert('Metadata Fallback Failed', err.message || 'Could not extract caption/thumbnail.');
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleDeleteJob(jobId: string) {
    setBusyJobId(jobId);
    try {
      await deleteReelJob(jobId);
      await pumpReelQueue().catch(() => {});
      await loadGraph();
    } catch (err: any) {
      Alert.alert('Delete Job Failed', err.message || 'Could not remove job.');
    } finally {
      setBusyJobId(null);
    }
  }

  const jobs = graph.jobs || [];
  const mergedJobs = useMemo(() => {
    if (optimisticJobs.length === 0) return jobs;
    const serverUrls = new Set(jobs.map((j) => j.url));
    const pendingOpt = optimisticJobs.filter((o) => !serverUrls.has(o.url));
    return [...pendingOpt, ...jobs];
  }, [optimisticJobs, jobs]);
  const workingCount = mergedJobs.filter((j) => WORKING_REEL_JOB_STATUSES.has(j.status)).length;
  const queuedCount = mergedJobs.filter((j) => j.status === 'queued').length;
  const visibleJobs = mergedJobs.slice(0, 20);

  const nodesCount = graph.stats?.nodesCount ?? graph.nodes.length;
  const edgesCount = graph.stats?.edgesCount ?? graph.edges.length;
  const reelsCount = graph.stats?.reelsCount ?? graph.sources.length;
  const usedReelsCount = graph.stats?.usedReelsCount ?? 0;
  const totalReelsProcessed = graph.stats?.totalReelsProcessed ?? (reelsCount + usedReelsCount);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#4f7df3" />
        <Text style={styles.loadingText}>Loading Reel Knowledge Web...</Text>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 32 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadGraph();
            }}
            tintColor="#4f7df3"
          />
        }
        keyboardShouldPersistTaps="handled"
      >
        {!!loadError && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText} numberOfLines={3}>
              {loadError}
            </Text>
            <TouchableOpacity
              style={styles.errorRetryBtn}
              onPress={() => {
                setRefreshing(true);
                loadGraph();
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.errorRetryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 1. Top Header & Quick Actions */}
        <View style={styles.topCard}>
          <View style={styles.countersRow}>
            <View style={styles.counterPill}>
              <Text style={styles.counterVal}>{nodesCount}</Text>
              <Text style={styles.counterLbl}>nodes</Text>
            </View>
            <View style={styles.counterPill}>
              <Text style={styles.counterVal}>{edgesCount}</Text>
              <Text style={styles.counterLbl}>links</Text>
            </View>
            <View style={styles.counterPill}>
              <Text style={styles.counterVal}>{reelsCount}</Text>
              <Text style={styles.counterLbl}>active</Text>
            </View>
            {usedReelsCount > 0 && (
              <>
                <View style={styles.counterPill}>
                  <Text style={styles.counterVal}>{usedReelsCount}</Text>
                  <Text style={styles.counterLbl}>used</Text>
                </View>
                <View style={styles.counterPill}>
                  <Text style={styles.counterVal}>{totalReelsProcessed}</Text>
                  <Text style={styles.counterLbl}>total</Text>
                </View>
              </>
            )}
            <View style={[styles.counterPill, styles.zeroMediaPill]}>
              <Text style={styles.zeroMediaText}>0 B media</Text>
            </View>
          </View>

          <View style={styles.topActionsRow}>
            <TouchableOpacity
              style={styles.grandChatBtn}
              onPress={() => setGrandChatOpen(true)}
              activeOpacity={0.85}
            >
              <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                <Path d="M8 10h8" />
                <Path d="M8 14h4" />
              </Svg>
              <Text style={styles.grandChatBtnText}>Ask Mind Map</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.headerActionBtn}
              onPress={() => {
                setRefreshing(true);
                loadGraph();
              }}
              activeOpacity={0.8}
            >
              <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#93b4fa" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <Polyline points="23 4 23 10 17 10" />
                <Polyline points="1 20 1 14 7 14" />
                <Path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </Svg>
              <Text style={styles.headerActionText}>Sync</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.headerActionBtn, !!rebuildingLabel && { opacity: 0.7 }]}
              onPress={handleRebuildMindMap}
              disabled={Boolean(rebuildingLabel)}
              activeOpacity={0.8}
            >
              {rebuildingLabel ? (
                <ActivityIndicator size="small" color="#93b4fa" />
              ) : (
                <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#93b4fa" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </Svg>
              )}
              <Text style={styles.headerActionText}>
                {rebuildingLabel || 'Rebuild'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* 2. Stock Queue Ingest Bar */}
        <View style={styles.ingestCard}>
          <Text style={styles.ingestTitle}>Add Reels, Repos or Websites</Text>
          <TextInput
            style={styles.urlInput}
            value={urlInput}
            onChangeText={setUrlInput}
            placeholder="Paste Instagram Reel URL(s), GitHub Repo URL(s), or Website URL(s)..."
            placeholderTextColor="#475569"
            autoCapitalize="none"
            autoCorrect={false}
            multiline
          />

          <View style={styles.ingestFooterRow}>
            <View style={styles.reprocessWrap}>
              <Switch
                value={forceReprocess}
                onValueChange={setForceReprocess}
                trackColor={{ false: '#222733', true: 'rgba(79, 125, 243, 0.4)' }}
                thumbColor={forceReprocess ? '#4f7df3' : '#71717a'}
              />
              <Text style={styles.reprocessText}>Reprocess</Text>
            </View>

            <View style={styles.ingestBtnsRow}>
              <TouchableOpacity
                style={[styles.mp4Btn, uploadingMp4 && { opacity: 0.6 }]}
                onPress={() => handlePickMp4()}
                disabled={uploadingMp4}
                activeOpacity={0.8}
              >
                {uploadingMp4 ? (
                  <ActivityIndicator size="small" color="#93b4fa" />
                ) : (
                  <Text style={styles.mp4BtnText}>Drop .mp4</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.extractBtn,
                  (!urlInput.trim() || submitting) && { opacity: 0.55 },
                ]}
                onPress={handleIngestUrls}
                disabled={!urlInput.trim() || submitting}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                      <Polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                    </Svg>
                    <Text style={styles.extractBtnText}>Extract & Map</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* 3. Live Stock Queue Strip */}
        {visibleJobs.length > 0 && (
          <View style={styles.queueWrap}>
            <TouchableOpacity
              style={styles.queueHeader}
              onPress={() => setQueueCollapsed((prev) => !prev)}
              activeOpacity={0.8}
            >
              <View style={styles.queueHeaderLeft}>
                <Text style={styles.queueTitle}>
                  Stock Queue ({visibleJobs.length})
                </Text>
                {(workingCount > 0 || queuedCount > 0) && (
                  <View style={styles.liveQueueBadge}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveQueueText}>
                      {workingCount > 0 ? 'Processing' : `${queuedCount} Queued`}
                    </Text>
                  </View>
                )}
              </View>
              <Text style={styles.queueCollapseText}>
                {queueCollapsed ? 'Show ▾' : 'Hide ▴'}
              </Text>
            </TouchableOpacity>

            {!queueCollapsed && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.jobsCarousel}
              >
                {visibleJobs.map((job: ReelWebJob) => {
                  const jobId = job.id || job.jobId || job.url;
                  const isOptimistic = String(jobId).startsWith('optimistic_');
                  const isDone = job.status === 'done';
                  const isBlocked = job.status === 'needs_mp4_fallback';
                  const isError = job.status === 'error';
                  const isQueuedOnly = job.status === 'queued';
                  const activeStage = stageIndexForStatus(job.status);
                  const elapsed = formatElapsedLabel(
                    job.createdAt,
                    job.updatedAt,
                    isDone || isBlocked || isError
                  );
                  const isBusy = busyJobId === jobId;

                  return (
                    <View
                      key={jobId}
                      style={[
                        styles.jobCard,
                        isDone && styles.jobCardDone,
                        isBlocked && styles.jobCardBlocked,
                        isError && styles.jobCardError,
                      ]}
                    >
                      <View style={styles.jobTopRow}>
                        <Text style={styles.jobTitle} numberOfLines={1}>
                          {jobDisplayTitle(job)}
                        </Text>
                        <View style={styles.jobStatusPill}>
                          <Text style={styles.jobStatusText}>
                            {job.status}
                            {elapsed ? ` · ${elapsed}` : ''}
                          </Text>
                        </View>
                      </View>

                      {!isBlocked && !isError && (
                        <View style={styles.stepperRow}>
                          {RW_JOB_STAGES.map((st, idx) => {
                            const doneStep = isDone || idx < activeStage;
                            const curStep = !isDone && idx === activeStage;
                            return (
                              <View key={st.key} style={styles.stepItem}>
                                <View
                                  style={[
                                    styles.stepBar,
                                    doneStep && styles.stepBarDone,
                                    curStep && styles.stepBarActive,
                                  ]}
                                />
                                <Text
                                  style={[
                                    styles.stepLabel,
                                    (doneStep || curStep) && styles.stepLabelActive,
                                  ]}
                                  numberOfLines={1}
                                >
                                  {st.label}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      )}

                      <Text style={styles.jobMessage} numberOfLines={2}>
                        {job.stepMessage || ''}
                        {isQueuedOnly && queuedCount > 1 ? ` (${queuedCount} in stock)` : ''}
                      </Text>

                      {!isOptimistic && (
                        <View style={styles.jobActionsRow}>
                          {isQueuedOnly && workingCount === 0 && (
                            <TouchableOpacity
                              style={styles.jobActionBtn}
                              onPress={() => handlePumpJob(jobId)}
                              disabled={isBusy}
                            >
                              <Text style={styles.jobActionText}>
                                {isBusy ? 'Starting...' : 'Start Next Now'}
                              </Text>
                            </TouchableOpacity>
                          )}
                          {isBlocked && (
                            <>
                              <TouchableOpacity
                                style={styles.jobActionBtn}
                                onPress={() => handlePickMp4({ jobId, url: job.url })}
                                disabled={uploadingMp4}
                              >
                                <Text style={styles.jobActionText}>Drop .mp4</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.jobActionBtn}
                                onPress={() => handleMetadataFallback(jobId)}
                                disabled={isBusy}
                              >
                                <Text style={styles.jobActionText}>
                                  {isBusy ? 'Analyzing...' : 'Caption Only'}
                                </Text>
                              </TouchableOpacity>
                            </>
                          )}
                          {isDone && job.linkedNodeIds?.[0] && (
                            <TouchableOpacity
                              style={[styles.jobActionBtn, styles.jobActionPrimary]}
                              onPress={() => {
                                const nid = job.linkedNodeIds![0];
                                setSelectedNodeId(nid);
                                setReaderNodeId(nid);
                              }}
                            >
                              <Text style={styles.jobActionPrimaryText}>Open Node</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity
                            style={styles.jobDelBtn}
                            onPress={() => handleDeleteJob(jobId)}
                            disabled={isBusy}
                          >
                            <Text style={styles.jobDelText}>✕</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </View>
        )}

        {/* 4. Mobile Explorer Switch + Search + Domain Filter Pills */}
        <View style={styles.explorerBar}>
          <View style={styles.modeSwitch}>
            <TouchableOpacity
              style={[styles.modeTab, explorerMode === 'map' && styles.modeTabActive]}
              onPress={() => setExplorerMode('map')}
              activeOpacity={0.85}
            >
              <Text
                style={[styles.modeTabText, explorerMode === 'map' && styles.modeTabTextActive]}
              >
                Cosmic Map
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modeTab, explorerMode === 'list' && styles.modeTabActive]}
              onPress={() => setExplorerMode('list')}
              activeOpacity={0.85}
            >
              <Text
                style={[styles.modeTabText, explorerMode === 'list' && styles.modeTabTextActive]}
              >
                Topics List ({filteredNodes.length})
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchWrap}>
            <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth={2}>
              <Circle cx="11" cy="11" r="8" />
              <Line x1="21" y1="21" x2="16.65" y2="16.65" />
            </Svg>
            <TextInput
              style={styles.searchInput}
              value={searchTerm}
              onChangeText={setSearchTerm}
              placeholder="Search nodes, tools, repos..."
              placeholderTextColor="#475569"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {Boolean(searchTerm) && (
              <TouchableOpacity onPress={() => setSearchTerm('')}>
                <Text style={styles.clearSearch}>✕</Text>
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.domainPillsRow}
          >
            <TouchableOpacity
              style={[styles.domainPill, filterDomain === 'all' && styles.domainPillActive]}
              onPress={() => setFilterDomain('all')}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.domainPillText,
                  filterDomain === 'all' && styles.domainPillTextActive,
                ]}
              >
                All ({graph.nodes.length})
              </Text>
            </TouchableOpacity>

            {domainCounts.map(([dom, count]) => {
              const active = filterDomain === dom;
              const col = getDomainColor(dom);
              return (
                <TouchableOpacity
                  key={dom}
                  style={[
                    styles.domainPill,
                    active && {
                      borderColor: col,
                      backgroundColor: col + '22',
                    },
                  ]}
                  onPress={() => setFilterDomain(dom)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.domainDot, { backgroundColor: col }]} />
                  <Text style={[styles.domainPillText, active && { color: '#f8fafc' }]}>
                    {formatDomainLabel(dom)} ({count})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* 5. Explorer Body: 2-Level Main Boxes -> Sub-Box Map OR Topics List */}
        {explorerMode === 'map' ? (
          activeGroup ? (
            <View style={{ gap: 10 }}>
              <View style={styles.drillHeader}>
                <TouchableOpacity
                  style={styles.drillBackBtn}
                  onPress={() => setActiveHubId(null)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.drillBackText}>← All Main Boxes</Text>
                </TouchableOpacity>
                <Text style={styles.drillTitle} numberOfLines={1}>
                  {activeGroup.hub?.label || formatDomainLabel(activeGroup.domain)} ({activeGroup.children.length})
                </Text>
                {activeGroup.hub && (
                  <TouchableOpacity
                    style={styles.drillReadBtn}
                    onPress={() => {
                      setSelectedNodeId(activeGroup.hub!.id);
                      setReaderNodeId(activeGroup.hub!.id);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.drillReadText}>Notes</Text>
                  </TouchableOpacity>
                )}
              </View>
              <ReelCosmicMap
                nodes={subMapLayout.nodes as PositionedNode[]}
                edges={subMapLayout.edges}
                filterDomain="all"
                searchTerm={searchTerm}
                selectedNodeId={selectedNodeId}
                focusTrigger={focusTrigger}
                onSelectNode={(nid) => setSelectedNodeId(nid)}
                onOpenNodeReader={(nid) => setReaderNodeId(nid)}
              />
            </View>
          ) : searchTerm.trim() ? (
            <ReelCosmicMap
              nodes={layout.nodes as PositionedNode[]}
              edges={layout.edges}
              filterDomain={filterDomain}
              searchTerm={searchTerm}
              selectedNodeId={selectedNodeId}
              focusTrigger={focusTrigger}
              onSelectNode={(nid) => setSelectedNodeId(nid)}
              onOpenNodeReader={(nid) => setReaderNodeId(nid)}
            />
          ) : topicGroups.length === 0 ? (
            <View style={styles.listEmptyCard}>
              <Text style={styles.listEmptyTitle}>Your Knowledge Map is empty</Text>
              <Text style={styles.listEmptySub}>
                Paste an Instagram Reel, GitHub Repo, or Website URL above to create your first Main Box.
              </Text>
            </View>
          ) : (
            <View style={styles.mainBoxGrid}>
              {topicGroups.map((grp) => {
                const domColor = getDomainColor(grp.domain);
                const title = grp.hub?.label || formatDomainLabel(grp.domain);
                const summary = String(grp.hub?.summary || '')
                  .replace(/[#*_`>]/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim();
                const resCount =
                  (grp.hub?.resources?.length || 0) +
                  grp.children.reduce((acc, c) => acc + (c.resources?.length || 0), 0);

                return (
                  <TouchableOpacity
                    key={grp.key}
                    style={[styles.mainBoxCard, { borderLeftColor: domColor, borderLeftWidth: 3 }]}
                    onPress={() => {
                      if (grp.children.length > 0) {
                        setActiveHubId(grp.key);
                      } else if (grp.hub) {
                        setSelectedNodeId(grp.hub.id);
                        setReaderNodeId(grp.hub.id);
                      }
                    }}
                    activeOpacity={0.85}
                  >
                    <View style={styles.mainBoxTop}>
                      <View style={[styles.hubTag, { borderColor: domColor + '66' }]}>
                        <Text style={[styles.hubTagText, { color: domColor }]}>
                          {formatDomainLabel(grp.domain)}
                        </Text>
                      </View>
                      <Text style={styles.mainBoxCount}>
                        {grp.children.length} sub-box{grp.children.length === 1 ? '' : 'es'}
                      </Text>
                    </View>
                    <Text style={styles.mainBoxTitle} numberOfLines={2}>
                      {title}
                    </Text>
                    {!!summary && (
                      <Text style={styles.mainBoxDesc} numberOfLines={2}>
                        {summary}
                      </Text>
                    )}
                    <View style={styles.mainBoxFoot}>
                      <Text style={styles.mainBoxMeta}>{resCount} link(s)</Text>
                      <Text style={[styles.mainBoxCta, { color: domColor }]}>
                        {grp.children.length > 0 ? 'Open Sub-Boxes →' : 'Open Notes →'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )
        ) : topicGroups.length === 0 ? (
          <View style={styles.listEmptyCard}>
            <Text style={styles.listEmptyTitle}>No matching topics</Text>
            <Text style={styles.listEmptySub}>
              {graph.nodes.length === 0
                ? 'Paste an Instagram Reel URL above to build your first Mind Map planet.'
                : 'Clear your search or domain filter to view all topics.'}
            </Text>
          </View>
        ) : (
          <View style={styles.topicsWrap}>
            {topicGroups.map((grp) => {
              const domColor = getDomainColor(grp.domain);
              return (
                <View key={grp.key} style={styles.topicGroupCard}>
                  {grp.hub ? (
                    <TouchableOpacity
                      style={styles.hubRow}
                      onPress={() => {
                        setSelectedNodeId(grp.hub!.id);
                        setReaderNodeId(grp.hub!.id);
                      }}
                      activeOpacity={0.82}
                    >
                      <View style={[styles.hubIconRing, { borderColor: domColor }]}>
                        <View style={[styles.hubIconCore, { backgroundColor: domColor }]} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.topicTitleRow}>
                          <Text style={styles.hubTitle} numberOfLines={1}>
                            {grp.hub.label}
                          </Text>
                          <View style={[styles.hubTag, { borderColor: domColor + '66' }]}>
                            <Text style={[styles.hubTagText, { color: domColor }]}>HUB</Text>
                          </View>
                        </View>
                        <Text style={styles.topicMeta}>
                          {formatDomainLabel(grp.hub.domain)} · {grp.hub.reelCount || 0} reel(s) ·{' '}
                          {(grp.hub.resources || []).length} link(s)
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          { borderColor: studyStatusMeta(grp.hub.studyStatus).color + '55' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: studyStatusMeta(grp.hub.studyStatus).color },
                          ]}
                        >
                          {studyStatusMeta(grp.hub.studyStatus).label}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.domainHeaderRow}>
                      <View style={[styles.domainDot, { backgroundColor: domColor }]} />
                      <Text style={styles.domainHeaderTitle}>
                        {formatDomainLabel(grp.domain)}
                      </Text>
                    </View>
                  )}

                  {grp.children.length > 0 && (
                    <View style={styles.childrenList}>
                      {grp.children.map((child) => {
                        const st = studyStatusMeta(child.studyStatus);
                        const col = getDomainColor(child.domain);
                        return (
                          <TouchableOpacity
                            key={child.id}
                            style={styles.childRow}
                            onPress={() => {
                              setSelectedNodeId(child.id);
                              setReaderNodeId(child.id);
                            }}
                            activeOpacity={0.82}
                          >
                            <View style={[styles.childDot, { backgroundColor: col }]} />
                            <View style={{ flex: 1 }}>
                              <Text style={styles.childTitle} numberOfLines={1}>
                                {child.label}
                              </Text>
                              <Text style={styles.topicMeta}>
                                {child.reelCount || 0} reel(s) · {(child.resources || []).length} repo/site(s)
                              </Text>
                            </View>
                            <View
                              style={[
                                styles.statusBadge,
                                { borderColor: st.color + '55' },
                              ]}
                            >
                              <Text style={[styles.statusBadgeText, { color: st.color }]}>
                                {st.label}
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Full-Screen Study Guide Reader Modal */}
      <ReelNodeReaderModal
        nodeId={readerNodeId}
        onClose={() => setReaderNodeId(null)}
        onSelectNode={(nid) => {
          setSelectedNodeId(nid);
          setReaderNodeId(nid);
          setFocusTrigger({ nodeId: nid, ts: Date.now() });
        }}
        onGraphChanged={() => {
          clearCache('hq_summary');
          loadGraph();
        }}
      />

      {/* Grand Mind-Map Chat Modal */}
      <ReelGrandChatModal
        visible={grandChatOpen}
        onClose={() => setGrandChatOpen(false)}
        onJumpToNode={(nid) => {
          setGrandChatOpen(false);
          setSelectedNodeId(nid);
          setFocusTrigger({ nodeId: nid, ts: Date.now() });
          setReaderNodeId(nid);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0b0d10' },
  content: { padding: 14, gap: 12 },
  center: {
    flex: 1,
    backgroundColor: '#0b0d10',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#93b4fa', marginTop: 12, fontSize: 13, fontWeight: '600' },

  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorBannerText: { flex: 1, color: '#fda4af', fontSize: 12, fontWeight: '600' },
  errorRetryBtn: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  errorRetryText: { color: '#fecdd3', fontSize: 11.5, fontWeight: '800' },

  topCard: {
    backgroundColor: '#141820',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#222733',
    gap: 10,
  },
  countersRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  counterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: '#222733',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  counterVal: { color: '#f3f4f6', fontSize: 12, fontWeight: '900' },
  counterLbl: { color: '#a1a1aa', fontSize: 11.5, fontWeight: '600' },
  zeroMediaPill: {
    borderColor: 'rgba(34, 197, 94, 0.28)',
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
  },
  zeroMediaText: { color: '#22c55e', fontSize: 11, fontWeight: '800' },
  topActionsRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  grandChatBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#4f7df3',
    borderRadius: 11,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  grandChatBtnText: { color: '#ffffff', fontSize: 12.5, fontWeight: '800' },
  headerActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: '#2d3444',
    borderRadius: 11,
    paddingVertical: 10,
    paddingHorizontal: 11,
  },
  headerActionText: { color: '#93b4fa', fontSize: 12, fontWeight: '800' },

  ingestCard: {
    backgroundColor: '#141820',
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: '#222733',
    gap: 10,
  },
  ingestTitle: { color: '#f3f4f6', fontSize: 13.5, fontWeight: '800' },
  urlInput: {
    backgroundColor: '#1a1f29',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#222733',
    color: '#f3f4f6',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 46,
    maxHeight: 92,
  },
  ingestFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  reprocessWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  reprocessText: { color: '#a1a1aa', fontSize: 12, fontWeight: '700' },
  ingestBtnsRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  mp4Btn: {
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: '#2d3444',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  mp4BtnText: { color: '#93b4fa', fontSize: 12, fontWeight: '800' },
  extractBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#4f7df3',
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  extractBtnText: { color: '#ffffff', fontSize: 12.5, fontWeight: '800' },

  queueWrap: {
    backgroundColor: '#141820',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#222733',
    gap: 10,
  },
  queueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  queueHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  queueTitle: { color: '#f3f4f6', fontSize: 13, fontWeight: '800' },
  liveQueueBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#4f7df3' },
  liveQueueText: { color: '#93b4fa', fontSize: 10.5, fontWeight: '800' },
  queueCollapseText: { color: '#93b4fa', fontSize: 11.5, fontWeight: '700' },
  jobsCarousel: { gap: 10, paddingRight: 4 },
  jobCard: {
    width: 276,
    backgroundColor: '#1a1f29',
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: '#222733',
    gap: 8,
  },
  jobCardDone: { borderColor: 'rgba(34, 197, 94, 0.35)' },
  jobCardBlocked: { borderColor: 'rgba(245, 158, 11, 0.35)' },
  jobCardError: { borderColor: 'rgba(239, 68, 68, 0.35)' },
  jobTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  jobTitle: { flex: 1, color: '#f3f4f6', fontSize: 12.5, fontWeight: '800' },
  jobStatusPill: {
    backgroundColor: '#0f1217',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  jobStatusText: { color: '#93b4fa', fontSize: 10, fontWeight: '700' },
  stepperRow: { flexDirection: 'row', gap: 4 },
  stepItem: { flex: 1, gap: 3, alignItems: 'center' },
  stepBar: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    backgroundColor: '#222733',
  },
  stepBarDone: { backgroundColor: '#22c55e' },
  stepBarActive: { backgroundColor: '#4f7df3' },
  stepLabel: { color: '#71717a', fontSize: 8.5, fontWeight: '700' },
  stepLabelActive: { color: '#e2e8f0' },
  jobMessage: { color: '#a1a1aa', fontSize: 11.5, lineHeight: 16 },
  jobActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  jobActionBtn: {
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  jobActionText: { color: '#93b4fa', fontSize: 11, fontWeight: '800' },
  jobActionPrimary: { backgroundColor: '#4f7df3', borderColor: '#4f7df3' },
  jobActionPrimaryText: { color: '#ffffff', fontSize: 11, fontWeight: '800' },
  jobDelBtn: { paddingHorizontal: 6, paddingVertical: 4 },
  jobDelText: { color: '#71717a', fontSize: 13, fontWeight: '800' },

  explorerBar: { gap: 10 },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: '#141820',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: '#222733',
  },
  modeTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: 'center',
  },
  modeTabActive: {
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  modeTabText: { color: '#71717a', fontSize: 12.5, fontWeight: '700' },
  modeTabTextActive: { color: '#93b4fa', fontWeight: '900' },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#141820',
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#222733',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: { flex: 1, color: '#f3f4f6', fontSize: 13, paddingVertical: 2 },
  clearSearch: { color: '#71717a', fontSize: 14, fontWeight: '700', paddingHorizontal: 4 },

  domainPillsRow: { gap: 6, paddingRight: 6 },
  domainPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#141820',
    borderWidth: 1,
    borderColor: '#222733',
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  domainPillActive: {
    borderColor: '#4f7df3',
    backgroundColor: 'rgba(79, 125, 243, 0.14)',
  },
  domainDot: { width: 7, height: 7, borderRadius: 4 },
  domainPillText: { color: '#a1a1aa', fontSize: 11.5, fontWeight: '700' },
  domainPillTextActive: { color: '#93b4fa' },

  listEmptyCard: {
    backgroundColor: '#141820',
    borderRadius: 16,
    padding: 28,
    borderWidth: 1,
    borderColor: '#222733',
    alignItems: 'center',
    gap: 6,
  },
  listEmptyTitle: { color: '#f3f4f6', fontSize: 15, fontWeight: '800' },
  listEmptySub: { color: '#71717a', fontSize: 12.5, textAlign: 'center', lineHeight: 18 },

  topicsWrap: { gap: 10 },
  topicGroupCard: {
    backgroundColor: '#141820',
    borderRadius: 15,
    padding: 12,
    borderWidth: 1,
    borderColor: '#222733',
    gap: 8,
  },
  hubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  hubIconRing: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubIconCore: { width: 12, height: 12, borderRadius: 6 },
  topicTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hubTitle: { color: '#f8fafc', fontSize: 14.5, fontWeight: '900', flexShrink: 1 },
  hubTag: {
    borderWidth: 1,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  hubTagText: { fontSize: 9, fontWeight: '900' },
  topicMeta: { color: '#64748b', fontSize: 11, marginTop: 2 },
  domainHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 2,
  },
  domainHeaderTitle: { color: '#cbd5e1', fontSize: 13, fontWeight: '800' },
  childrenList: {
    gap: 6,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: '#222733',
  },
  childRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1a1f29',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#222733',
  },
  childDot: { width: 8, height: 8, borderRadius: 4 },
  childTitle: { color: '#f3f4f6', fontSize: 13, fontWeight: '700' },
  statusBadge: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: '#0f1217',
  },
  statusBadgeText: { fontSize: 10, fontWeight: '800' },
  drillHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#141820',
    borderWidth: 1,
    borderColor: '#222733',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  drillBackBtn: {
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: '#2d3444',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  drillBackText: { color: '#93b4fa', fontSize: 12, fontWeight: '700' },
  drillTitle: { flex: 1, color: '#f3f4f6', fontSize: 13, fontWeight: '700' },
  drillReadBtn: {
    backgroundColor: 'rgba(79, 125, 243, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.4)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  drillReadText: { color: '#93b4fa', fontSize: 12, fontWeight: '700' },
  mainBoxGrid: { gap: 10 },
  mainBoxCard: {
    backgroundColor: '#141820',
    borderWidth: 1,
    borderColor: '#222733',
    borderRadius: 14,
    padding: 14,
    gap: 8,
  },
  mainBoxTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mainBoxCount: { color: '#94a3b8', fontSize: 11, fontWeight: '600' },
  mainBoxTitle: { color: '#f3f4f6', fontSize: 15, fontWeight: '700' },
  mainBoxDesc: { color: '#9ca3af', fontSize: 12.5, lineHeight: 18 },
  mainBoxFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#222733',
  },
  mainBoxMeta: { color: '#71717a', fontSize: 11.5 },
  mainBoxCta: { fontSize: 12, fontWeight: '700' },
});
