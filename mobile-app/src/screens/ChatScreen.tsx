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
import { getMessages, sendMessage, Message } from '../lib/api';

const MODELS = [
  { id: '', label: '⚡ Auto (Smart Routing)', desc: 'Autonomous LLM switching' },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini Flash Lite', desc: 'Fast & Vision capable' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash', desc: 'High-speed reasoning' },
  { id: 'deepseek/deepseek-chat-v3', label: 'DeepSeek v3', desc: 'Code & architecture specialist' },
  { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet', desc: 'Deep synthesis' },
  { id: 'openai/gpt-4o', label: 'GPT-4o Flagship', desc: 'Multimodal flagship' },
];

const BOB_QUICK_PROMPTS = [
  '🔍 Run deep SEO audit on a website',
  '🧠 Show my habits & memory profile',
  '🏆 Inspect active hackathons and prizes',
  '🔬 Deep research on a tech topic',
];

const BUILDER_QUICK_PROMPTS = [
  '🎨 E-commerce app ke liye best color palette & stack suggest karo',
  '⚡ Next.js vs Vite/React architecture & DB design discuss karo',
  '🏗️ Full-stack SaaS dashboard ka schema & auth flow plan karo',
  '🚀 Code generate karo — production ready files likho',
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
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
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

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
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
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `⚠️ Error: ${e.message || 'Failed to send message.'}` },
      ]);
    } finally {
      setSending(false);
      scheduleScrollToEnd(100);
    }
  }

  const activeModelLabel = MODELS.find((m) => m.id === selectedModel)?.label || '⚡ Auto (Smart Routing)';

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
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
            {persona === 'builder' ? '🛠️ BUILDER' : '⚡ AUTONOMOUS'}
          </Text>
        </View>
      </View>

      {/* 2. Messages Stream */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#00f2fe" />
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
            paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 12),
            paddingLeft: insets.left + 12,
            paddingRight: insets.right + 12,
          },
        ]}
      >
        <View style={styles.inputWrapper}>
          <TextInput
            style={styles.textInput}
            placeholder={persona === 'builder' ? 'Prompt Bob the Builder...' : 'Message Bob...'}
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
              <ActivityIndicator color="#040508" size="small" />
            ) : (
              <Text style={styles.sendIcon}>🚀</Text>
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
                      <Text style={[styles.modelOptionLabel, isSelected && { color: '#00f2fe' }]}>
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
  container: { flex: 1, backgroundColor: '#040508' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#38bdf8', marginTop: 12, fontSize: 13 },
  topControlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
  },
  modelSelectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d111b',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    gap: 6,
  },
  modelSelectText: { color: '#38bdf8', fontSize: 11, fontWeight: '700', maxWidth: 180 },
  dropdownArrow: { color: '#38bdf8', fontSize: 10 },
  personaBadge: {
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.25)',
  },
  personaBadgeText: { color: '#00f2fe', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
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
    borderColor: 'rgba(0, 242, 254, 0.35)',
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
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.35)',
    borderBottomRightRadius: 4,
  },
  assistantBubble: {
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
    borderBottomLeftRadius: 4,
  },
  msgText: { fontSize: 14, lineHeight: 20 },
  userMsgText: { color: '#f8fafc' },
  assistantMsgText: { color: '#e2e8f0' },
  inputContainer: {
    backgroundColor: '#040508',
    paddingTop: 6,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#0d111b',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    gap: 8,
  },
  textInput: {
    flex: 1,
    color: '#f8fafc',
    fontSize: 14,
    maxHeight: 100,
    paddingTop: 8,
    paddingBottom: 8,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#00f2fe',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
    shadowColor: '#00f2fe',
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  sendBtnDisabled: {
    backgroundColor: '#1e293b',
    shadowOpacity: 0,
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
    borderWidth: 1.5,
    borderColor: '#00f2fe',
    marginBottom: 14,
    overflow: 'hidden',
    shadowColor: '#00f2fe',
    shadowOpacity: 0.4,
    shadowRadius: 20,
    elevation: 10,
  },
  emptyOrbEmoji: { fontSize: 28 },
  emptyTitle: { fontSize: 18, fontWeight: '900', color: '#f8fafc', marginBottom: 4 },
  emptySubtitle: { fontSize: 12, color: '#64748b', textAlign: 'center', lineHeight: 16, marginBottom: 24 },
  quickPromptsWrap: { gap: 8, width: '100%' },
  quickChip: {
    backgroundColor: '#0d111b',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.14)',
  },
  quickChipText: { color: '#38bdf8', fontSize: 12, fontWeight: '600' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  modelPickerCard: {
    backgroundColor: '#0d111b',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  modelPickerTitle: { fontSize: 17, fontWeight: '800', color: '#f8fafc', marginBottom: 2 },
  modelPickerSub: { fontSize: 11, color: '#64748b', marginBottom: 16 },
  modelsList: { gap: 8 },
  modelOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#131826',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  modelOptionSelected: {
    borderColor: '#00f2fe',
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
  },
  modelOptionLabel: { fontSize: 13, fontWeight: '700', color: '#f8fafc', marginBottom: 2 },
  modelOptionDesc: { fontSize: 11, color: '#64748b' },
  checkmark: { color: '#00f2fe', fontSize: 16, fontWeight: '900' },
});
