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
  Platform,
  Modal,
  Linking,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getMessages, sendMessage, Message, generateFile } from '../lib/api';

const MODELS = [
  { id: '', label: 'Auto (Smart Routing)', desc: 'Automatically selects best model' },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini Flash Lite', desc: 'Cheap & Vision capable' },
  { id: 'google/gemini-2.5-flash', label: 'Gemini Flash', desc: 'Balanced reasoning & vision' },
  { id: 'deepseek/deepseek-chat-v3', label: 'DeepSeek v3', desc: 'Code & text powerhouse' },
  { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet', desc: 'Premium deep reasoning' },
  { id: 'openai/gpt-4o', label: 'GPT-4o', desc: 'OpenAI flagship model' },
];

const QUICK_PROMPTS = [
  '🌦️ Aaj ka mausam kaisa hai?',
  '🧠 Meri saved memory points batao',
  '🏆 Mere active hackathons check karo',
  '💡 Ek naye React Native feature ka plan banao',
];

export default function ChatScreen({ route, navigation }: any) {
  const insets = useSafeAreaInsets();
  const { sessionId, title, initialPersona = 'bob' } = route.params;
  const [persona, setPersona] = useState<'bob' | 'builder'>(initialPersona);
  const [selectedModel, setSelectedModel] = useState('');
  const [showModelPicker, setShowModelPicker] = useState(false);
  const [currentTitle, setCurrentTitle] = useState(title || 'Chat');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList>(null);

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
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);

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
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }

  // Parses special blocks like ```filespec, ```chart, ```mermaid, ```schedule, ```builder
  function renderMessageContent(content: string, isUser: boolean) {
    if (isUser) {
      return <Text style={styles.userText}>{content}</Text>;
    }

    const filespecMatch = content.match(/```filespec\s*\n([\s\S]*?)```/i);
    const scheduleMatch = content.match(/```schedule\s*\n([\s\S]*?)```/i);
    const chartMatch = content.match(/```chart\s*\n([\s\S]*?)```/i);

    let cleanText = content
      .replace(/```filespec[\s\S]*?```/gi, '')
      .replace(/```schedule[\s\S]*?```/gi, '')
      .replace(/```chart[\s\S]*?```/gi, '')
      .trim();

    return (
      <View style={{ gap: 8 }}>
        {cleanText ? <Text style={styles.botText} selectable>{cleanText}</Text> : null}

        {filespecMatch && (
          <FilespecCard specJson={filespecMatch[1]} />
        )}

        {scheduleMatch && (
          <ScheduleCard taskJson={scheduleMatch[1]} />
        )}

        {chartMatch && (
          <ChartCard chartJson={chartMatch[1]} />
        )}
      </View>
    );
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[
        styles.container,
        { paddingLeft: insets.left, paddingRight: insets.right },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Top Toolbar */}
      <View style={styles.topToolbar}>
        <View style={styles.personaSwitch}>
          <TouchableOpacity
            style={[styles.personaBtn, persona === 'bob' && styles.personaBtnActive]}
            onPress={() => setPersona('bob')}
          >
            <Text style={styles.personaIcon}>🧑</Text>
            <Text style={[styles.personaText, persona === 'bob' && styles.personaTextActive]}>
              Bob
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.personaBtn, persona === 'builder' && styles.personaBtnActive]}
            onPress={() => setPersona('builder')}
          >
            <Text style={styles.personaIcon}>🏗️</Text>
            <Text style={[styles.personaText, persona === 'builder' && styles.personaTextActive]}>
              Builder
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.modelPill}
          onPress={() => setShowModelPicker(true)}
        >
          <Text style={styles.modelPillText} numberOfLines={1}>
            {MODELS.find((m) => m.id === selectedModel)?.label.split(' ')[0] || 'Auto'} ▾
          </Text>
        </TouchableOpacity>
      </View>

      {/* Messages List */}
      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={[
          messages.length === 0
            ? { flexGrow: 1, justifyContent: 'center', padding: 20 }
            : { padding: 16, paddingBottom: 16 },
        ]}
        onContentSizeChange={() => {
          if (messages.length > 0) {
            listRef.current?.scrollToEnd({ animated: false });
          }
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <View style={styles.botIconCircle}>
              <Text style={styles.botIconText}>{persona === 'builder' ? '🏗️' : '🤖'}</Text>
            </View>
            <Text style={styles.emptyTitle}>
              {persona === 'builder' ? 'Bob the Builder Ready' : 'Bob is ready to help'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {persona === 'builder'
                ? 'Describe your project or app architecture to generate full prompt packs and codebase blueprints.'
                : 'Ask anything, manage memory, check hackathons, or plan your projects.'}
            </Text>
            <View style={styles.quickPromptsWrap}>
              {QUICK_PROMPTS.map((prompt, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.promptChip}
                  onPress={() => handleSend(prompt)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.promptChipText}>{prompt}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.bubbleRow,
              item.role === 'user' ? styles.rowRight : styles.rowLeft,
            ]}
          >
            {item.role === 'assistant' ? (
              <View style={styles.botAvatarBadge}>
                <Text style={styles.botAvatarText}>{persona === 'builder' ? '🏗️' : 'B'}</Text>
              </View>
            ) : null}
            <View
              style={[
                styles.bubble,
                item.role === 'user' ? styles.userBubble : styles.botBubble,
              ]}
            >
              {renderMessageContent(item.content, item.role === 'user')}
            </View>
          </View>
        )}
      />

      {sending && (
        <View style={styles.typingRow}>
          <ActivityIndicator size="small" color="#888" />
          <Text style={styles.typingText}>
            {persona === 'builder' ? 'Builder is architecting...' : 'Bob is thinking & typing...'}
          </Text>
        </View>
      )}

      {/* Input Row with Safe Area Dynamic Padding */}
      <View style={[styles.inputRow, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <TextInput
          style={styles.input}
          placeholder={persona === 'builder' ? 'Describe codebase or feature to build...' : 'Message Bob...'}
          placeholderTextColor="#666"
          value={input}
          onChangeText={setInput}
          multiline
          maxLength={8000}
        />
        <TouchableOpacity
          style={[
            styles.sendButton,
            (!input.trim() || sending) && styles.sendButtonDisabled,
          ]}
          onPress={() => handleSend()}
          disabled={sending || !input.trim()}
          activeOpacity={0.85}
        >
          <Text style={styles.sendText}>Send</Text>
        </TouchableOpacity>
      </View>

      {/* Model Picker Modal */}
      <Modal visible={showModelPicker} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowModelPicker(false)}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select Preferred Model</Text>
            <Text style={styles.modalSub}>Bob automatically switches to vision models if images are attached.</Text>
            {MODELS.map((m) => (
              <TouchableOpacity
                key={m.id}
                style={[
                  styles.modelOption,
                  selectedModel === m.id && styles.modelOptionSelected,
                ]}
                onPress={() => {
                  setSelectedModel(m.id);
                  setShowModelPicker(false);
                }}
              >
                <View>
                  <Text style={styles.modelOptionLabel}>{m.label}</Text>
                  <Text style={styles.modelOptionDesc}>{m.desc}</Text>
                </View>
                {selectedModel === m.id ? (
                  <Text style={{ color: '#3b82f6', fontWeight: '700' }}>✓</Text>
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

// ─────────────────────────────────────────────────────────
// SPECIAL RICH CARDS
// ─────────────────────────────────────────────────────────

function FilespecCard({ specJson }: { specJson: string }) {
  const [downloading, setDownloading] = useState(false);
  let spec: any = null;
  try {
    spec = JSON.parse(specJson);
  } catch {
    return null;
  }

  const format = spec.format || 'file';
  const filename = spec.filename || `document.${format}`;
  const icon = format === 'xlsx' ? '📊' : format === 'docx' ? '📝' : format === 'pdf' ? '📕' : '📽️';

  async function handleDownload() {
    setDownloading(true);
    try {
      const res = await generateFile(format, filename, spec);
      if (res.file?.url) {
        Linking.openURL(res.file.url);
      }
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not generate file');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <View style={styles.specCard}>
      <View style={styles.specHeader}>
        <Text style={{ fontSize: 24 }}>{icon}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.specTitle}>{filename}</Text>
          <Text style={styles.specSub}>{format.toUpperCase()} Document • Generated by Bob</Text>
        </View>
      </View>
      <TouchableOpacity
        style={styles.specBtn}
        onPress={handleDownload}
        disabled={downloading}
      >
        {downloading ? (
          <ActivityIndicator size="small" color="#000" />
        ) : (
          <Text style={styles.specBtnText}>⬇️ Generate & Download</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

function ScheduleCard({ taskJson }: { taskJson: string }) {
  let task: any = null;
  try {
    task = JSON.parse(taskJson);
  } catch {
    return null;
  }
  return (
    <View style={styles.scheduleCard}>
      <Text style={styles.scheduleIcon}>⏰ Scheduled Task Created</Text>
      <Text style={styles.scheduleTitle}>{task.title}</Text>
      <Text style={styles.scheduleTime}>
        Scheduled at: {new Date(task.scheduledAt).toLocaleString('en-IN')}
      </Text>
    </View>
  );
}

function ChartCard({ chartJson }: { chartJson: string }) {
  let chart: any = null;
  try {
    chart = JSON.parse(chartJson);
  } catch {
    return null;
  }
  return (
    <View style={styles.chartCard}>
      <Text style={styles.chartTitle}>📊 {chart.title || 'Data Chart'}</Text>
      <View style={styles.chartLabelsWrap}>
        {(chart.data?.labels || []).map((label: string, i: number) => {
          const val = chart.data?.datasets?.[0]?.data?.[i] ?? '--';
          return (
            <View key={i} style={styles.chartItemRow}>
              <Text style={styles.chartItemLabel}>{label}</Text>
              <Text style={styles.chartItemVal}>{val}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, backgroundColor: '#0b0b0f', justifyContent: 'center', alignItems: 'center' },
  topToolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#161622',
    backgroundColor: '#0d0d14',
  },
  personaSwitch: {
    flexDirection: 'row',
    backgroundColor: '#161622',
    borderRadius: 12,
    padding: 3,
  },
  personaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9,
    gap: 4,
  },
  personaBtnActive: { backgroundColor: '#28283a' },
  personaIcon: { fontSize: 13 },
  personaText: { color: '#888', fontSize: 12, fontWeight: '600' },
  personaTextActive: { color: '#fff' },
  modelPill: {
    backgroundColor: '#161622',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#242434',
  },
  modelPillText: { color: '#aaa', fontSize: 12, fontWeight: '500' },
  emptyWrap: { alignItems: 'center', paddingHorizontal: 10 },
  botIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: '#1a1a24',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#262634',
  },
  botIconText: { fontSize: 28 },
  emptyTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 6 },
  emptySubtitle: { color: '#888', fontSize: 13, textAlign: 'center', marginBottom: 24, lineHeight: 18 },
  quickPromptsWrap: { width: '100%', gap: 8 },
  promptChip: {
    backgroundColor: '#16161e',
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#252532',
  },
  promptChipText: { color: '#ddd', fontSize: 13, fontWeight: '500' },
  bubbleRow: { flexDirection: 'row', marginBottom: 12, alignItems: 'flex-end', gap: 8 },
  rowLeft: { justifyContent: 'flex-start' },
  rowRight: { justifyContent: 'flex-end' },
  botAvatarBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#262636',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  botAvatarText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  bubble: {
    maxWidth: '82%',
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 12,
  },
  userBubble: {
    backgroundColor: '#ffffff',
    borderBottomRightRadius: 4,
  },
  botBubble: {
    backgroundColor: '#171720',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#22222d',
  },
  userText: { fontSize: 15, color: '#000', lineHeight: 21 },
  botText: { fontSize: 15, color: '#e8e8ed', lineHeight: 22 },
  typingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 8,
    gap: 8,
  },
  typingText: { color: '#888', fontSize: 12 },
  inputRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#181822',
    alignItems: 'flex-end',
    backgroundColor: '#0e0e14',
  },
  input: {
    flex: 1,
    backgroundColor: '#181822',
    color: '#fff',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    maxHeight: 110,
    marginRight: 8,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#262634',
  },
  sendButton: {
    backgroundColor: '#fff',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: { opacity: 0.35 },
  sendText: { color: '#000', fontWeight: '700', fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#161622',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#262636',
  },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#fff', marginBottom: 4 },
  modalSub: { fontSize: 12, color: '#888', marginBottom: 16, lineHeight: 16 },
  modelOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#20202c',
  },
  modelOptionSelected: { backgroundColor: 'rgba(59, 130, 246, 0.08)' },
  modelOptionLabel: { fontSize: 14, fontWeight: '600', color: '#fff' },
  modelOptionDesc: { fontSize: 11, color: '#777', marginTop: 2 },
  specCard: {
    backgroundColor: '#1c1c28',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#2c2c3e',
    marginTop: 6,
  },
  specHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  specTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  specSub: { color: '#888', fontSize: 11, marginTop: 2 },
  specBtn: {
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  specBtnText: { color: '#000', fontWeight: '700', fontSize: 12 },
  scheduleCard: {
    backgroundColor: 'rgba(59, 130, 246, 0.12)',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.3)',
    marginTop: 6,
  },
  scheduleIcon: { color: '#60a5fa', fontSize: 12, fontWeight: '700' },
  scheduleTitle: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 4 },
  scheduleTime: { color: '#aaa', fontSize: 11, marginTop: 2 },
  chartCard: {
    backgroundColor: '#181824',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#242434',
    marginTop: 6,
  },
  chartTitle: { color: '#fff', fontSize: 13, fontWeight: '700', marginBottom: 8 },
  chartLabelsWrap: { gap: 6 },
  chartItemRow: { flexDirection: 'row', justifyContent: 'space-between' },
  chartItemLabel: { color: '#888', fontSize: 12 },
  chartItemVal: { color: '#4ade80', fontSize: 12, fontWeight: '700' },
});
