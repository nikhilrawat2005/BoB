import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path, Polyline } from 'react-native-svg';
import {
  askReelNode,
  deleteReelNode,
  getReelNodeDetail,
  ReelWebNodeDetail,
  updateReelNode,
} from '../lib/api';
import { formatDomainLabel, getDomainColor } from '../lib/reelWebUtils';
import MarkdownText from './MarkdownText';

type Props = {
  nodeId: string | null;
  onClose: () => void;
  onSelectNode: (nodeId: string) => void;
  onGraphChanged: () => void;
};

const STUDY_STATUSES: { key: 'new' | 'studying' | 'applied'; label: string }[] = [
  { key: 'new', label: 'Unread' },
  { key: 'studying', label: 'Studying' },
  { key: 'applied', label: 'Applied' },
];

export default function ReelNodeReaderModal({
  nodeId,
  onClose,
  onSelectNode,
  onGraphChanged,
}: Props) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<ReelWebNodeDetail | null>(null);
  const [notes, setNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSavedLabel, setNotesSavedLabel] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [copiedCodeIdx, setCopiedCodeIdx] = useState<number | null>(null);
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [askInput, setAskInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [askAnswer, setAskAnswer] = useState('');
  const notesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (notesTimerRef.current) {
        clearTimeout(notesTimerRef.current);
        notesTimerRef.current = null;
      }
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!nodeId) {
      setDetail(null);
      setError('');
      setAskAnswer('');
      setAskInput('');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setAskAnswer('');
    setExpandedSources({});
    getReelNodeDetail(nodeId)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setNotes(res.node?.userNotes || '');
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err.message || 'Failed to load study guide.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nodeId]);

  const node = detail?.node;
  const domainColor = getDomainColor(node?.domain);

  async function handleStatusChange(status: 'new' | 'studying' | 'applied') {
    if (!node || updatingStatus) return;
    setUpdatingStatus(true);
    try {
      const res = await updateReelNode(node.id, { studyStatus: status });
      setDetail((prev) => (prev ? { ...prev, node: res.node } : prev));
      onGraphChanged();
    } catch (err: any) {
      Alert.alert('Status Update Failed', err.message || 'Could not update study status.');
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleSaveNotes() {
    if (!node || savingNotes) return;
    setSavingNotes(true);
    setNotesSavedLabel('');
    try {
      const res = await updateReelNode(node.id, { userNotes: notes });
      setDetail((prev) => (prev ? { ...prev, node: res.node } : prev));
      setNotesSavedLabel('Saved');
      if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
      notesTimerRef.current = setTimeout(() => {
        notesTimerRef.current = null;
        setNotesSavedLabel('');
      }, 1800);
    } catch (err: any) {
      Alert.alert('Save Failed', err.message || 'Could not save notes.');
    } finally {
      setSavingNotes(false);
    }
  }

  function confirmDelete() {
    if (!node) return;
    Alert.alert(
      'Delete Node',
      `Delete "${node.label}" and its Mind Map links?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteReelNode(node.id);
              onGraphChanged();
              onClose();
            } catch (err: any) {
              Alert.alert('Delete Failed', err.message || 'Could not delete node.');
            }
          },
        },
      ]
    );
  }

  async function handleAskNode() {
    const q = askInput.trim();
    if (!node || !q || asking) return;
    setAsking(true);
    try {
      const res = await askReelNode(node.id, q);
      setAskAnswer(res.answer || '');
    } catch (err: any) {
      Alert.alert('Ask Failed', err.message || 'Could not get response.');
    } finally {
      setAsking(false);
    }
  }

  const neighbors = React.useMemo(() => {
    const seen = new Set<string>();
    const out = [];
    for (const nb of detail?.neighbors || []) {
      if (!nb?.id || seen.has(nb.id)) continue;
      seen.add(nb.id);
      out.push(nb);
    }
    return out;
  }, [detail?.neighbors]);

  const sources = detail?.sources || [];
  const keyConcepts = Array.isArray(node?.keyConcepts) ? node!.keyConcepts : [];
  const actionableSteps = Array.isArray(node?.actionableSteps) ? node!.actionableSteps : [];
  const codeSnippets = Array.isArray(node?.codeSnippets) ? node!.codeSnippets : [];
  const resources = Array.isArray(node?.resources) ? node!.resources : [];

  return (
    <Modal visible={Boolean(nodeId)} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[
          styles.container,
          { paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backBtn} onPress={onClose} activeOpacity={0.8}>
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <Polyline points="15 18 9 12 15 6" />
            </Svg>
            <Text style={styles.backText}>Map</Text>
          </TouchableOpacity>

          <View style={styles.headerCenter}>
            {node && (
              <View style={[styles.domainBadge, { backgroundColor: domainColor + '22', borderColor: domainColor + '55' }]}>
                <Text style={[styles.domainBadgeText, { color: domainColor }]}>
                  {formatDomainLabel(node.domain)}
                </Text>
              </View>
            )}
            <Text style={styles.headerTitle} numberOfLines={2}>
              {node?.label || 'Study Guide'}
            </Text>
            {node && (
              <Text style={styles.headerMeta}>
                {sources.length || node.reelCount || 0} reel(s) · {resources.length} repo/site(s) · {neighbors.length} link(s)
              </Text>
            )}
          </View>

          {node ? (
            <TouchableOpacity style={styles.deleteBtn} onPress={confirmDelete} activeOpacity={0.8}>
              <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#f43f5e" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Polyline points="3 6 5 6 21 6" />
                <Path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </Svg>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 34 }} />
          )}
        </View>

        {/* Study Status Row */}
        {node && (
          <View style={styles.statusRow}>
            <Text style={styles.statusLabel}>Status:</Text>
            <View style={styles.statusPills}>
              {STUDY_STATUSES.map((s) => {
                const active = (node.studyStatus || 'new') === s.key;
                return (
                  <TouchableOpacity
                    key={s.key}
                    style={[styles.statusPill, active && styles.statusPillActive]}
                    onPress={() => handleStatusChange(s.key)}
                    disabled={updatingStatus}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.statusPillText, active && styles.statusPillTextActive]}>
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Content */}
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#00f2fe" />
            <Text style={styles.loadingText}>Loading study guide...</Text>
          </View>
        ) : error ? (
          <View style={styles.center}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : node ? (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {/* Master Study Guide */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Master Study Guide</Text>
              <MarkdownText content={node.summary || 'No summary yet.'} />
            </View>

            {/* Main Points & Checklist (only if non-empty) */}
            {keyConcepts.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>
                  Main Points & Checklist ({keyConcepts.length})
                </Text>
                <View style={styles.pointsWrap}>
                  {keyConcepts.map((pt, idx) => (
                    <View key={idx} style={styles.pointRow}>
                      <View style={styles.pointNumBadge}>
                        <Text style={styles.pointNumText}>{idx + 1}</Text>
                      </View>
                      <Text style={styles.pointText}>{pt}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Actionable Steps */}
            {actionableSteps.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Actionable Steps</Text>
                <View style={{ gap: 6 }}>
                  {actionableSteps.map((step, idx) => (
                    <View key={idx} style={styles.stepRow}>
                      <Text style={styles.stepBullet}>▸</Text>
                      <Text style={styles.stepText}>{step}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Code & Commands */}
            {codeSnippets.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Code & Commands</Text>
                <View style={{ gap: 10 }}>
                  {codeSnippets.map((sn, idx) => (
                    <View key={idx} style={styles.codeCard}>
                      <View style={styles.codeHead}>
                        <Text style={styles.codeTitle} numberOfLines={1}>
                          {sn.label || 'Snippet'} ({sn.language || 'text'})
                        </Text>
                        <TouchableOpacity
                          style={styles.copyBtn}
                          onPress={async () => {
                            await Clipboard.setStringAsync(sn.code || '');
                            setCopiedCodeIdx(idx);
                            if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                            copyTimerRef.current = setTimeout(() => {
                              copyTimerRef.current = null;
                              setCopiedCodeIdx((cur) => (cur === idx ? null : cur));
                            }, 1500);
                          }}
                        >
                          <Text style={styles.copyBtnText}>
                            {copiedCodeIdx === idx ? 'Copied' : 'Copy'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.codeBody} selectable>
                        {sn.code}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Discovered GitHub Repos & Websites */}
            {resources.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Discovered GitHub Repos & Websites</Text>
                <View style={{ gap: 8 }}>
                  {resources.map((r, idx) => (
                    <TouchableOpacity
                      key={idx}
                      style={styles.resCard}
                      onPress={() => r.url && Linking.openURL(r.url).catch(() => {})}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.resTitle}>
                        {r.type === 'github' ? 'GitHub: ' : ''}
                        {r.title || r.url}
                      </Text>
                      <Text style={styles.resMeta} numberOfLines={1}>
                        {r.url}
                        {r.stars ? ` · ★ ${r.stars}` : ''}
                        {r.language ? ` · ${r.language}` : ''}
                      </Text>
                      {!!r.summary && <Text style={styles.resSummary}>{r.summary}</Text>}
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {/* Connected Topics */}
            {neighbors.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Connected Topics ({neighbors.length})</Text>
                <View style={styles.neighborsWrap}>
                  {neighbors.map((nb) => (
                    <TouchableOpacity
                      key={nb.id}
                      style={styles.neighborPill}
                      onPress={() => onSelectNode(nb.id)}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.neighborLabel}>{nb.label}</Text>
                      <Text style={styles.neighborRel}>
                        {' '}
                        ({String(nb.relation || 'related').replace(/_/g, ' ')})
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {/* Source Reels */}
            {sources.length > 0 && (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Source Reels ({sources.length})</Text>
                <View style={{ gap: 10 }}>
                  {sources.map((s) => {
                    const isOpen = Boolean(expandedSources[s.id]);
                    const hasOcr = Boolean(s.caption || s.transcript || s.frameNotes);
                    return (
                      <View key={s.id} style={styles.sourceCard}>
                        <View style={styles.sourceHead}>
                          <Text style={styles.sourceTitle} numberOfLines={2}>
                            {s.title || s.shortcode || 'Saved Reel'}
                          </Text>
                          {!!s.url && (
                            <TouchableOpacity
                              style={styles.openReelBtn}
                              onPress={() => Linking.openURL(s.url).catch(() => {})}
                            >
                              <Text style={styles.openReelText}>Open Reel ↗</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        <Text style={styles.sourceMeta}>
                          {s.author ? `@${s.author} · ` : ''}
                          {s.extractMethod || 'worker'} · media wiped
                        </Text>
                        {!!s.summary && <Text style={styles.sourceSummary}>{s.summary}</Text>}

                        {hasOcr && (
                          <View style={{ marginTop: 8 }}>
                            <TouchableOpacity
                              style={styles.ocrToggle}
                              onPress={() =>
                                setExpandedSources((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                              }
                            >
                              <Text style={styles.ocrToggleText}>
                                {isOpen ? 'Hide' : 'View'} Caption, Voice & Frame OCR
                              </Text>
                            </TouchableOpacity>
                            {isOpen && (
                              <View style={styles.ocrBox}>
                                {!!s.caption && (
                                  <Text style={styles.ocrText}>
                                    <Text style={styles.ocrBold}>Caption: </Text>
                                    {s.caption}
                                  </Text>
                                )}
                                {!!s.transcript && (
                                  <Text style={styles.ocrText}>
                                    <Text style={styles.ocrBold}>Voice: </Text>
                                    {s.transcript}
                                  </Text>
                                )}
                                {!!s.frameNotes && (
                                  <View style={{ marginTop: 4 }}>
                                    <Text style={styles.ocrBold}>Frames OCR:</Text>
                                    <MarkdownText content={s.frameNotes} />
                                  </View>
                                )}
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Personal Notes */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Personal Notes</Text>
              <TextInput
                style={styles.notesInput}
                value={notes}
                onChangeText={setNotes}
                placeholder="Write your implementation notes or reminders..."
                placeholderTextColor="#475569"
                multiline
                textAlignVertical="top"
              />
              <View style={styles.notesActions}>
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={handleSaveNotes}
                  disabled={savingNotes}
                  activeOpacity={0.8}
                >
                  {savingNotes ? (
                    <ActivityIndicator size="small" color="#00f2fe" />
                  ) : (
                    <Text style={styles.actionBtnText}>
                      {notesSavedLabel || 'Save Notes'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* Ask Bob on this Topic */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Ask Bob on {node.label}</Text>
              <View style={styles.askRow}>
                <TextInput
                  style={styles.askInput}
                  value={askInput}
                  onChangeText={setAskInput}
                  placeholder="e.g. Give me a mini project or quiz me..."
                  placeholderTextColor="#475569"
                  returnKeyType="send"
                  onSubmitEditing={handleAskNode}
                />
                <TouchableOpacity
                  style={[styles.askBtn, (!askInput.trim() || asking) && { opacity: 0.6 }]}
                  onPress={handleAskNode}
                  disabled={!askInput.trim() || asking}
                  activeOpacity={0.85}
                >
                  {asking ? (
                    <ActivityIndicator size="small" color="#040508" />
                  ) : (
                    <Text style={styles.askBtnText}>Ask</Text>
                  )}
                </TouchableOpacity>
              </View>
              {!!askAnswer && (
                <View style={styles.askAnswerBox}>
                  <MarkdownText content={askAnswer} />
                </View>
              )}
            </View>
          </ScrollView>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  loadingText: { color: '#38bdf8', marginTop: 12, fontSize: 13, fontWeight: '600' },
  errorText: { color: '#f43f5e', fontSize: 13, textAlign: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#151b2a',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  backText: { color: '#38bdf8', fontSize: 12.5, fontWeight: '700' },
  headerCenter: { flex: 1, gap: 2 },
  domainBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    marginBottom: 2,
  },
  domainBadgeText: { fontSize: 10, fontWeight: '800' },
  headerTitle: { color: '#f8fafc', fontSize: 16, fontWeight: '900' },
  headerMeta: { color: '#64748b', fontSize: 11 },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(244, 63, 94, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#151b2a',
  },
  statusLabel: { color: '#64748b', fontSize: 12, fontWeight: '700' },
  statusPills: { flexDirection: 'row', gap: 8, flex: 1 },
  statusPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  statusPillActive: {
    backgroundColor: 'rgba(0, 242, 254, 0.14)',
    borderColor: '#00f2fe',
  },
  statusPillText: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  statusPillTextActive: { color: '#00f2fe' },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 12, paddingBottom: 36 },
  sectionCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.14)',
    gap: 10,
  },
  sectionTitle: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  pointsWrap: { gap: 8 },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  pointNumBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0, 242, 254, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointNumText: { color: '#00f2fe', fontSize: 11, fontWeight: '800' },
  pointText: { flex: 1, color: '#e2e8f0', fontSize: 13, lineHeight: 19 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  stepBullet: { color: '#10b981', fontSize: 13, fontWeight: '800', marginTop: 1 },
  stepText: { flex: 1, color: '#cbd5e1', fontSize: 13, lineHeight: 19 },
  codeCard: {
    backgroundColor: '#060911',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    overflow: 'hidden',
  },
  codeHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    backgroundColor: '#131826',
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
    gap: 8,
  },
  codeTitle: { flex: 1, color: '#94a3b8', fontSize: 11.5, fontWeight: '700' },
  copyBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(0, 242, 254, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
  },
  copyBtnText: { color: '#00f2fe', fontSize: 11, fontWeight: '800' },
  codeBody: {
    fontFamily: 'monospace',
    color: '#e2e8f0',
    fontSize: 12,
    lineHeight: 17,
    padding: 10,
  },
  resCard: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  resTitle: { color: '#38bdf8', fontSize: 13, fontWeight: '800' },
  resMeta: { color: '#64748b', fontSize: 11 },
  resSummary: { color: '#cbd5e1', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  neighborsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  neighborPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  neighborLabel: { color: '#f8fafc', fontSize: 12, fontWeight: '700' },
  neighborRel: { color: '#64748b', fontSize: 11 },
  sourceCard: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  sourceHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  sourceTitle: { flex: 1, color: '#f8fafc', fontSize: 13, fontWeight: '800' },
  openReelBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
  openReelText: { color: '#38bdf8', fontSize: 11, fontWeight: '700' },
  sourceMeta: { color: '#64748b', fontSize: 11 },
  sourceSummary: { color: '#cbd5e1', fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  ocrToggle: { alignSelf: 'flex-start', paddingVertical: 4 },
  ocrToggleText: { color: '#00f2fe', fontSize: 11.5, fontWeight: '700' },
  ocrBox: {
    marginTop: 6,
    padding: 10,
    backgroundColor: '#080a10',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 6,
  },
  ocrText: { color: '#cbd5e1', fontSize: 12, lineHeight: 17 },
  ocrBold: { color: '#f8fafc', fontWeight: '800', fontSize: 12 },
  notesInput: {
    backgroundColor: '#131826',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    color: '#f8fafc',
    fontSize: 13,
    minHeight: 86,
    padding: 10,
  },
  notesActions: { flexDirection: 'row', justifyContent: 'flex-start' },
  actionBtn: {
    backgroundColor: 'rgba(0, 242, 254, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
    borderRadius: 9,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  actionBtnText: { color: '#00f2fe', fontSize: 12, fontWeight: '800' },
  askRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  askInput: {
    flex: 1,
    backgroundColor: '#131826',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    color: '#f8fafc',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  askBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  askBtnText: { color: '#040508', fontSize: 12.5, fontWeight: '900' },
  askAnswerBox: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.2)',
  },
});
