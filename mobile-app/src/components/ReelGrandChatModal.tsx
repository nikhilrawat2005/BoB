import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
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
import Svg, { Path } from 'react-native-svg';
import { askAcrossReelWeb } from '../lib/api';
import { formatDomainLabel } from '../lib/reelWebUtils';
import MarkdownText from './MarkdownText';

type ChatTurn = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  usedNodes?: { id: string; label: string; domain: string; reelCount?: number }[];
  isError?: boolean;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  onJumpToNode: (nodeId: string) => void;
};

const STARTER_PROMPTS = [
  {
    label: 'Security + Frontend launch checklist',
    question:
      'Mujhe ek naya project banana hai — security aur frontend polish dono ke liye mere Mind Map me kya-kya tools aur checklists hain?',
  },
  {
    label: 'Compare saved AI tools & repos',
    question:
      'Mere Mind Map me jitne bhi AI coding tools aur GitHub repos saved hain unka best comparison aur setup links do',
  },
  {
    label: 'Top actionable priorities to apply',
    question:
      'Mere pending/unread nodes me se sabse high-impact cheezein kaunsi hain jo aaj apply karni chahiye?',
  },
];

export default function ReelGrandChatModal({
  visible,
  onClose,
  onJumpToNode,
}: Props) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  async function handleSend(overrideText?: string) {
    const q = (overrideText ?? input).trim();
    if (!q || sending) return;
    if (!overrideText) setInput('');

    const historyPayload = turns
      .filter((t) => !t.isError)
      .map((t) => ({ role: t.role, content: t.content }));

    const userTurn: ChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: q,
    };
    setTurns((prev) => [...prev, userTurn]);
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res = await askAcrossReelWeb(q, historyPayload);
      const botTurn: ChatTurn = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.answer || 'No response.',
        usedNodes: Array.isArray(res.usedNodes) ? res.usedNodes : [],
      };
      setTurns((prev) => [...prev, botTurn]);
    } catch (err: any) {
      setTurns((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: err.message || 'Failed to query Mind Map.',
          isError: true,
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[
          styles.container,
          { paddingTop: insets.top, paddingBottom: insets.bottom },
        ]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.headerIcon}>
              <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="#00f2fe" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                <Path d="M8 10h8" />
                <Path d="M8 14h4" />
              </Svg>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Grand Mind-Map Mentor</Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                Searches all saved topic planets, repos & links
              </Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            {turns.length > 0 && (
              <TouchableOpacity
                style={styles.headerBtn}
                onPress={() => setTurns([])}
                activeOpacity={0.8}
              >
                <Text style={styles.headerBtnText}>Clear</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.headerBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={styles.headerBtnText}>Close ✕</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Messages */}
        <ScrollView
          ref={scrollRef}
          style={styles.messages}
          contentContainerStyle={styles.messagesContent}
          keyboardShouldPersistTaps="handled"
        >
          {turns.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>
                Ask anything across your entire Reel Mind Map
              </Text>
              <Text style={styles.emptySub}>
                Bob scans all saved topic planets and returns only the matching solutions, code snippets, GitHub repos & cited nodes.
              </Text>
              <View style={styles.chipsWrap}>
                {STARTER_PROMPTS.map((chip, idx) => (
                  <TouchableOpacity
                    key={idx}
                    style={styles.starterChip}
                    onPress={() => handleSend(chip.question)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.starterChipText}>{chip.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : (
            turns.map((turn) => {
              const isUser = turn.role === 'user';
              return (
                <View
                  key={turn.id}
                  style={[
                    styles.bubble,
                    isUser ? styles.userBubble : styles.assistantBubble,
                  ]}
                >
                  {isUser ? (
                    <Text style={styles.userText}>{turn.content}</Text>
                  ) : turn.isError ? (
                    <Text style={styles.errorText}>{turn.content}</Text>
                  ) : (
                    <>
                      <MarkdownText content={turn.content} />
                      {turn.usedNodes && turn.usedNodes.length > 0 && (
                        <View style={styles.citedWrap}>
                          <Text style={styles.citedLabel}>
                            Cited Source Nodes ({turn.usedNodes.length})
                          </Text>
                          <View style={styles.citedPills}>
                            {turn.usedNodes.map((n) => (
                              <TouchableOpacity
                                key={n.id}
                                style={styles.citedPill}
                                onPress={() => onJumpToNode(n.id)}
                                activeOpacity={0.8}
                              >
                                <Text style={styles.citedPillTitle}>{n.label}</Text>
                                <Text style={styles.citedPillDomain}>
                                  {' '}
                                  ({formatDomainLabel(n.domain)})
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </View>
                      )}
                    </>
                  )}
                </View>
              );
            })
          )}

          {sending && (
            <View style={[styles.bubble, styles.assistantBubble, styles.thinkingRow]}>
              <ActivityIndicator size="small" color="#00f2fe" />
              <Text style={styles.thinkingText}>
                Scanning all Mind Map nodes & resources...
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Input Bar */}
        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Describe your problem or ask across all nodes..."
            placeholderTextColor="#475569"
            multiline
            maxLength={2000}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!input.trim() || sending) && { opacity: 0.5 }]}
            onPress={() => handleSend()}
            disabled={!input.trim() || sending}
            activeOpacity={0.85}
          >
            <Text style={styles.sendBtnText}>Ask</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#151b2a',
  },
  headerLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(0, 242, 254, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#f8fafc', fontSize: 15, fontWeight: '900' },
  headerSub: { color: '#64748b', fontSize: 11 },
  headerActions: { flexDirection: 'row', gap: 6 },
  headerBtn: {
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  headerBtnText: { color: '#38bdf8', fontSize: 11.5, fontWeight: '700' },
  messages: { flex: 1 },
  messagesContent: { padding: 14, gap: 12, paddingBottom: 24 },
  emptyBox: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.16)',
    gap: 10,
    marginTop: 12,
  },
  emptyTitle: { color: '#f8fafc', fontSize: 16, fontWeight: '800' },
  emptySub: { color: '#94a3b8', fontSize: 13, lineHeight: 19 },
  chipsWrap: { gap: 8, marginTop: 4 },
  starterChip: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.28)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  starterChipText: { color: '#38bdf8', fontSize: 12.5, fontWeight: '700' },
  bubble: { borderRadius: 14, padding: 13 },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.35)',
  },
  assistantBubble: {
    alignSelf: 'stretch',
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.14)',
    gap: 10,
  },
  userText: { color: '#f8fafc', fontSize: 13.5, lineHeight: 19 },
  errorText: { color: '#f43f5e', fontSize: 13 },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thinkingText: { color: '#94a3b8', fontSize: 12.5 },
  citedWrap: {
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    paddingTop: 10,
    gap: 8,
  },
  citedLabel: { color: '#94a3b8', fontSize: 11.5, fontWeight: '800' },
  citedPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  citedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  citedPillTitle: { color: '#00f2fe', fontSize: 11.5, fontWeight: '700' },
  citedPillDomain: { color: '#64748b', fontSize: 10.5 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#080a10',
    borderTopWidth: 1,
    borderTopColor: '#151b2a',
  },
  input: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
    color: '#f8fafc',
    fontSize: 13.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    maxHeight: 100,
  },
  sendBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnText: { color: '#040508', fontSize: 13, fontWeight: '900' },
});
