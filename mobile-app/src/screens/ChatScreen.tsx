import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Modal,
  Image,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getMessages, sendMessage, listAgentTasks, Message } from '../lib/api';

const MODELS = [
  { id: '', label: 'Auto (Smart Routing)', desc: 'Autonomous LLM switching' },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini Flash Lite', desc: 'Fast & Vision capable' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', desc: 'High-speed reasoning' },
  { id: 'deepseek/deepseek-chat-v3', label: 'DeepSeek v3', desc: 'Code & architecture specialist' },
  { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet', desc: 'Deep synthesis' },
  { id: 'openai/gpt-4o', label: 'GPT-4o Flagship', desc: 'Multimodal flagship' },
];

const BOB_QUICK_PROMPTS = [
  '/dump 1. Client SEO/GEO competitor plan 2. Trip planning',
  '/task Find cafes near Hauz Khas with phone numbers and excel + pdf',
  'Run deep SEO audit on a website',
  'Show my habits & memory profile',
];

const BUILDER_QUICK_PROMPTS = [
  'E-commerce app ke liye best color palette & stack suggest karo',
  'Next.js vs Vite/React architecture & DB design discuss karo',
  'Full-stack SaaS dashboard ka schema & auth flow plan karo',
  'Code generate karo — production ready files likho',
];

export default function ChatScreen({ route, navigation }: any) {
  const insets = useSafeAreaInsets();
  const { sessionId, title, initialPersona = 'bob' } = route.params;
  const [persona] = useState<'bob' | 'builder'>(initialPersona);
  const [selectedModel, setSelectedModel] = useState('');
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [currentTitle, setCurrentTitle] = useState(title || 'Chat');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const listRef = useRef<FlatList>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleScrollToEnd = useCallback((delay: number) => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      listRef.current?.scrollToEnd({ animated: true });
    }, delay);
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardVisible(true);
      setKeyboardHeight(e?.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardVisible(false);
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    navigation.setOptions({
      title: currentTitle,
    });
  }, [currentTitle, navigation]);

  const load = useCallback(async () => {
    try {
      const data = await getMessages(sessionId, persona);
      setMessages(data);
    } catch (e) {
      console.error('[ChatScreen] Load messages error:', e);
    } finally {
      setLoading(false);
    }
  }, [sessionId, persona]);

  const [activeQueueText, setActiveQueueText] = useState<string | null>(null);
  const [sessionTasks, setSessionTasks] = useState<any[]>([]);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pollQueue = useCallback(async () => {
    try {
      const tasks = await listAgentTasks();
      const nowMs = Date.now();
      const relevant = tasks.filter((t) => {
        const matches = t.sessionId === sessionId || t.deliveredSessionId === sessionId;
        if (!matches) return false;
        if (['queued', 'running', 'waiting_turn'].includes(t.status)) return true;
        const updatedMs = Date.parse(t.updatedAt || t.finishedAt || t.createdAt || '') || 0;
        return nowMs - updatedMs < 10 * 60 * 1000;
      });
      setSessionTasks(relevant.slice(0, 4));

      const active = tasks.filter((t) => ['queued', 'running', 'waiting_turn'].includes(t.status));
      if (active.length > 0) {
        const current = active.find((t) => t.status === 'running') || active[0];
        setActiveQueueText(`Queue: ${active.length} active (${current.title || current.mode})`);
        if (!pollTimerRef.current) {
          pollTimerRef.current = setInterval(pollQueue, 5000);
        }
      } else {
        setActiveQueueText(null);
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          load();
        }
      }
    } catch {}
  }, [load, sessionId]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      pollQueue();
    }, [load, pollQueue])
  );

  async function handleSend(textToSend?: string) {
    const text = (textToSend || input).trim();
    if (!text || sending) return;

    setInput('');
    setSending(true);

    const userMsg: Message = { role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);
    scheduleScrollToEnd(80);

    try {
      const res = await sendMessage(sessionId, text, selectedModel || undefined, persona);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: res.reply },
      ]);
      if (res.updatedTitle) {
        setCurrentTitle(res.updatedTitle);
      }
      if (res.batchQueued || res.taskQueued) {
        pollQueue();
        if (!pollTimerRef.current) {
          pollTimerRef.current = setInterval(pollQueue, 10000);
        }
      }
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `Error: ${e.message || 'Failed to send message.'}` },
      ]);
    } finally {
      setSending(false);
      scheduleScrollToEnd(100);
    }
  }

  const activeModelLabel = MODELS.find((m) => m.id === selectedModel)?.label || 'Auto (Smart Routing)';

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
    >
      {/* 1. Model & Persona Bar */}
      <View style={styles.topControlBar}>
        <TouchableOpacity
          style={styles.modelSelectPill}
          onPress={() => setShowModelPicker(true)}
          activeOpacity={0.8}
        >
          <Text style={styles.modelSelectText} numberOfLines={1}>
            {activeModelLabel}
          </Text>
          <Text style={styles.dropdownArrow}>▾</Text>
        </TouchableOpacity>

        <View style={styles.personaBadge}>
          <Text style={styles.personaBadgeText}>
            {persona === 'builder' ? 'BUILDER' : 'AUTONOMOUS'}
          </Text>
        </View>
      </View>

      {/* 2. Messages Stream */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#4f7df3" />
          <Text style={styles.loadingText}>Syncing conversation...</Text>
        </View>
      ) : (
        <FlatList
          ref={listRef}
          style={{ flex: 1 }}
          data={messages}
          keyExtractor={(item, index) => item.id || `chat-msg-${item.timestamp || item.createdAt || index}-${index}`}
          contentContainerStyle={[
            styles.messagesList,
            { paddingBottom: 16 },
          ]}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Image
                source={require('../../assets/icon.png')}
                style={styles.emptyOrb}
                resizeMode="cover"
              />
              <Text style={styles.emptyTitle}>
                {persona === 'builder' ? 'Bob the Builder Active' : 'Bob Core Initialized'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {persona === 'builder'
                  ? 'Principal Software Architect & Tech Co-Founder. Discuss tech stacks, design systems & schemas. Code generation triggers on explicit command.'
                  : 'Your autonomous agent with rotating Gemini & OpenRouter dual engines.'}
              </Text>

              {/* Quick Prompts */}
              <View style={styles.quickPromptsWrap}>
                {(persona === 'builder' ? BUILDER_QUICK_PROMPTS : BOB_QUICK_PROMPTS).map((p, idx) => (
                  <TouchableOpacity
                    key={idx}
                    style={styles.quickChip}
                    onPress={() => handleSend(p)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.quickChipText}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          }
          renderItem={({ item }) => {
            const isUser = item.role === 'user';
            return (
              <View style={[styles.msgRow, isUser ? styles.userRow : styles.assistantRow]}>
                {!isUser && (
                  <Image
                    source={require('../../assets/icon.png')}
                    style={styles.avatar}
                    resizeMode="cover"
                  />
                )}
                <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
                  <Text style={[styles.msgText, isUser ? styles.userMsgText : styles.assistantMsgText]}>
                    {item.content}
                  </Text>
                </View>
              </View>
            );
          }}
        />
      )}

      {/* 3. Input Bar */}
      <View
        style={[
          styles.inputContainer,
          {
            paddingBottom:
              Platform.OS === 'android' && keyboardHeight > 0
                ? keyboardHeight + 8
                : keyboardVisible
                  ? 8
                  : Math.max(insets.bottom, 12),
            paddingLeft: insets.left + 12,
            paddingRight: insets.right + 12,
          },
        ]}
      >
        {sessionTasks.length > 0 && (
          <View style={styles.taskProgressBox}>
            {sessionTasks.map((t, idx) => {
              const pct =
                typeof t.progress === 'number'
                  ? Math.max(0, Math.min(100, t.progress))
                  : t.status === 'done' || t.status === 'error'
                  ? 100
                  : t.status === 'running'
                  ? 45
                  : t.status === 'queued'
                  ? 15
                  : 5;
              const statusLabel =
                t.status === 'done'
                  ? 'Done'
                  : t.status === 'error'
                  ? 'Failed'
                  : t.status === 'running'
                  ? 'Running'
                  : t.status === 'waiting_turn'
                  ? 'Waiting Turn'
                  : 'Queued';
              return (
                <View key={t.taskId || t.id || idx} style={styles.taskProgressItem}>
                  <View style={styles.taskProgressHeader}>
                    <Text style={styles.taskProgressTitle} numberOfLines={1}>
                      {t.sessionTitle || t.title || 'Autonomous Task'}
                    </Text>
                    <Text style={styles.taskProgressPct}>
                      {statusLabel} · {pct}%
                    </Text>
                  </View>
                  <View style={styles.taskProgressTrack}>
                    <View
                      style={[
                        styles.taskProgressFill,
                        { width: `${pct}%` },
                        t.status === 'done' && { backgroundColor: '#10b981' },
                        t.status === 'error' && { backgroundColor: '#ef4444' },
                      ]}
                    />
                  </View>
                  {t.stepMessage ? (
                    <Text style={styles.taskProgressStep} numberOfLines={2}>
                      {t.stepMessage}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
        {persona === 'bob' && (
          <View style={styles.quickSlashRow}>
            <TouchableOpacity
              style={styles.quickSlashChip}
              onPress={() => setInput((prev) => `/dump ${prev.replace(/^\/(?:dump|morning|task|beast)\s*/i, '')}`)}
            >
              <Text style={styles.quickSlashCode}>/dump</Text>
              <Text style={styles.quickSlashSub}>Multi-Task</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickSlashChip}
              onPress={() => setInput((prev) => `/task ${prev.replace(/^\/(?:dump|morning|task|beast)\s*/i, '')}`)}
            >
              <Text style={styles.quickSlashCode}>/task</Text>
              <Text style={styles.quickSlashSub}>Deep Task</Text>
            </TouchableOpacity>
            {activeQueueText ? (
              <Text style={styles.queueBadgeText} numberOfLines={1}>{activeQueueText}</Text>
            ) : null}
          </View>
        )}
        <View style={styles.inputWrapper}>
          <TextInput
            style={styles.textInput}
            placeholder={persona === 'builder' ? 'Prompt Bob the Builder...' : 'Message Bob... (/dump or /task)'}
            placeholderTextColor="#475569"
            value={input}
            onChangeText={setInput}
            multiline
            maxLength={4000}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!input.trim() || sending) && styles.sendBtnDisabled]}
            onPress={() => handleSend()}
            disabled={!input.trim() || sending}
            activeOpacity={0.8}
          >
            {sending ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={[styles.sendIcon, { color: '#ffffff', fontWeight: '700' }]}>↑</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 4. Model Picker Modal */}
      <Modal
        visible={showModelPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowModelPicker(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowModelPicker(false)}
        >
          <View style={styles.modelPickerCard}>
            <Text style={styles.modelPickerTitle}>Select AI Model</Text>
            <Text style={styles.modelPickerSub}>
              Dual-engine routing handles fallbacks automatically.
            </Text>

            <View style={styles.modelsList}>
              {MODELS.map((m) => {
                const isSelected = selectedModel === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    style={[styles.modelOption, isSelected && styles.modelOptionSelected]}
                    onPress={() => {
                      setSelectedModel(m.id);
                      setShowModelPicker(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modelOptionLabel, isSelected && { color: '#93b4fa' }]}>
                        {m.label}
                      </Text>
                      <Text style={styles.modelOptionDesc}>{m.desc}</Text>
                    </View>
                    {isSelected && <Text style={styles.checkmark}>✓</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0d10' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#93b4fa', marginTop: 12, fontSize: 13 },
  topControlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#0f1217',
    borderBottomWidth: 1,
    borderBottomColor: '#222733',
  },
  modelSelectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141820',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#2d3444',
    gap: 6,
  },
  modelSelectText: { color: '#93b4fa', fontSize: 11, fontWeight: '700', maxWidth: 180 },
  dropdownArrow: { color: '#93b4fa', fontSize: 10 },
  personaBadge: {
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  personaBadgeText: { color: '#93b4fa', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  messagesList: {
    paddingHorizontal: 14,
    paddingTop: 14,
  },
  msgRow: {
    flexDirection: 'row',
    marginBottom: 12,
    alignItems: 'flex-start',
    gap: 8,
  },
  userRow: { justifyContent: 'flex-end' },
  assistantRow: { justifyContent: 'flex-start' },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2d3444',
    marginTop: 2,
    overflow: 'hidden',
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userBubble: {
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
    borderBottomRightRadius: 4,
  },
  assistantBubble: {
    backgroundColor: '#141820',
    borderWidth: 1,
    borderColor: '#222733',
    borderBottomLeftRadius: 4,
  },
  msgText: { fontSize: 14, lineHeight: 20 },
  userMsgText: { color: '#f3f4f6' },
  assistantMsgText: { color: '#e2e8f0' },
  inputContainer: {
    backgroundColor: '#0b0d10',
    paddingTop: 6,
  },
  quickSlashRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  quickSlashChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#222733',
    backgroundColor: '#141820',
  },
  quickSlashCode: {
    color: '#60a5fa',
    fontSize: 12,
    fontWeight: '700',
  },
  quickSlashSub: {
    color: '#94a3b8',
    fontSize: 11,
  },
  queueBadgeText: {
    flex: 1,
    textAlign: 'right',
    color: '#93c5fd',
    fontSize: 11,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#141820',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#222733',
    paddingHorizontal: 14,
    paddingVertical: 6,
    gap: 8,
  },
  textInput: {
    flex: 1,
    color: '#f3f4f6',
    fontSize: 14,
    maxHeight: 100,
    paddingTop: 8,
    paddingBottom: 8,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#4f7df3',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  sendBtnDisabled: {
    backgroundColor: '#1a1f29',
  },
  sendIcon: { fontSize: 16 },
  emptyContainer: {
    alignItems: 'center',
    paddingTop: 40,
    paddingHorizontal: 16,
  },
  emptyOrb: {
    width: 80,
    height: 80,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#2d3444',
    marginBottom: 14,
    overflow: 'hidden',
  },
  emptyOrbEmoji: { fontSize: 28 },
  emptyTitle: { fontSize: 18, fontWeight: '900', color: '#f3f4f6', marginBottom: 4 },
  emptySubtitle: { fontSize: 12, color: '#71717a', textAlign: 'center', lineHeight: 16, marginBottom: 24 },
  quickPromptsWrap: { gap: 8, width: '100%' },
  quickChip: {
    backgroundColor: '#141820',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#222733',
  },
  quickChipText: { color: '#93b4fa', fontSize: 12, fontWeight: '600' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  modelPickerCard: {
    backgroundColor: '#141820',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: '#222733',
  },
  modelPickerTitle: { fontSize: 17, fontWeight: '800', color: '#f3f4f6', marginBottom: 2 },
  modelPickerSub: { fontSize: 11, color: '#71717a', marginBottom: 16 },
  modelsList: { gap: 8 },
  modelOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1f29',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#222733',
  },
  modelOptionSelected: {
    borderColor: '#4f7df3',
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
  },
  modelOptionLabel: { fontSize: 13, fontWeight: '700', color: '#f3f4f6', marginBottom: 2 },
  modelOptionDesc: { fontSize: 11, color: '#71717a' },
  checkmark: { color: '#93b4fa', fontSize: 16, fontWeight: '900' },
  taskProgressBox: {
    backgroundColor: '#111827',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.35)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
    gap: 8,
  },
  taskProgressItem: { gap: 4 },
  taskProgressHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  taskProgressTitle: { flex: 1, color: '#f3f4f6', fontSize: 12, fontWeight: '700' },
  taskProgressPct: { color: '#93c5fd', fontSize: 11, fontWeight: '600' },
  taskProgressTrack: { height: 5, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  taskProgressFill: { height: '100%', borderRadius: 999, backgroundColor: '#4f7df3' },
  taskProgressStep: { color: '#9ca3af', fontSize: 11, lineHeight: 15 },
});
