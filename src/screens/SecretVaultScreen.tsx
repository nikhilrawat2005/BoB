import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  FlatList,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  verifyVaultPIN,
  listSecretNotes,
  addSecretNote,
  getVaultMessages,
  sendVaultMessage,
  clearVaultMessages,
  Message,
} from '../lib/api';

export default function SecretVaultScreen() {
  const insets = useSafeAreaInsets();
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  // Vault Content States
  const [tab, setTab] = useState<'notes' | 'chat'>('notes');
  const [notes, setNotes] = useState<any[]>([]);
  const [newNote, setNewNote] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [loadingContent, setLoadingContent] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);

  function handleDigit(d: string) {
    if (pin.length < 4) {
      const nextPin = pin + d;
      setPin(nextPin);
      setError('');
      if (nextPin.length === 4) {
        verifyPIN(nextPin);
      }
    }
  }

  function handleBackspace() {
    setPin((prev) => prev.slice(0, -1));
    setError('');
  }

  async function verifyPIN(pinToTest: string) {
    setVerifying(true);
    setError('');
    try {
      const res = await verifyVaultPIN(pinToTest);
      if (res.success) {
        setUnlocked(true);
        loadVaultData();
      } else {
        setError('Incorrect security PIN. Access denied.');
        setPin('');
      }
    } catch (e: any) {
      setError(e.message || 'Verification failed. Try again.');
      setPin('');
    } finally {
      setVerifying(false);
    }
  }

  async function loadVaultData() {
    setLoadingContent(true);
    try {
      const [n, m] = await Promise.all([listSecretNotes(), getVaultMessages()]);
      setNotes(n);
      setMessages(m);
    } catch (e) {
      console.error('[Vault] Error loading content:', e);
    } finally {
      setLoadingContent(false);
    }
  }

  async function handleAddNote() {
    if (!newNote.trim()) return;
    try {
      const item = await addSecretNote(newNote.trim());
      setNotes((prev) => [item, ...prev]);
      setNewNote('');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to save secret note');
    }
  }

  async function handleSendVaultChat() {
    if (!chatInput.trim() || sendingMsg) return;
    const text = chatInput.trim();
    setChatInput('');
    setSendingMsg(true);

    const userMsg: Message = { role: 'user', content: text };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const res = await sendVaultMessage(text);
      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply }]);
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `⚠️ Error: ${e.message || 'Vault chat failure.'}` },
      ]);
    } finally {
      setSendingMsg(false);
    }
  }

  function confirmClearChat() {
    Alert.alert('Purge Stealth Chat', 'Erase all confidential conversation history from vault?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Purge',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearVaultMessages();
            setMessages([]);
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to clear chat');
          }
        },
      },
    ]);
  }

  // ── PIN KEYPAD SCREEN ──────────────────────────────────
  if (!unlocked) {
    return (
      <View
        style={[
          styles.container,
          styles.center,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom + 20,
            paddingLeft: insets.left + 24,
            paddingRight: insets.right + 24,
          },
        ]}
      >
        <View style={styles.lockIconWrap}>
          <Text style={styles.lockIcon}>🔒</Text>
        </View>

        <Text style={styles.pinTitle}>Encrypted Secret Vault</Text>
        <Text style={styles.pinSubtitle}>
          Enter your 4-digit master security PIN to decrypt vault notes.
        </Text>

        {/* PIN Indicators */}
        <View style={styles.pinDotsRow}>
          {[0, 1, 2, 3].map((idx) => {
            const isFilled = pin.length > idx;
            return (
              <View
                key={idx}
                style={[
                  styles.pinDot,
                  isFilled && styles.pinDotFilled,
                  error ? styles.pinDotError : null,
                ]}
              />
            );
          })}
        </View>

        {error ? <Text style={styles.errorText}>⚠️ {error}</Text> : null}
        {verifying ? (
          <ActivityIndicator color="#00f2fe" style={{ marginVertical: 10 }} />
        ) : null}

        {/* Numpad */}
        <View style={styles.numpad}>
          {[
            ['1', '2', '3'],
            ['4', '5', '6'],
            ['7', '8', '9'],
            ['', '0', '⌫'],
          ].map((row, rIdx) => (
            <View key={rIdx} style={styles.numpadRow}>
              {row.map((val, cIdx) => {
                if (!val) {
                  return <View key={cIdx} style={styles.numKeyEmpty} />;
                }
                const isBack = val === '⌫';
                return (
                  <TouchableOpacity
                    key={cIdx}
                    style={styles.numKey}
                    onPress={() => (isBack ? handleBackspace() : handleDigit(val))}
                    activeOpacity={0.7}
                    disabled={verifying}
                  >
                    <Text style={styles.numKeyText}>{val}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    );
  }

  // ── UNLOCKED VAULT CONTENT ─────────────────────────────
  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Vault Switch Tabs */}
      <View
        style={[
          styles.vaultTabsRow,
          {
            paddingLeft: insets.left + 16,
            paddingRight: insets.right + 16,
          },
        ]}
      >
        <TouchableOpacity
          style={[styles.vaultTab, tab === 'notes' && styles.vaultTabActive]}
          onPress={() => setTab('notes')}
        >
          <Text style={[styles.vaultTabText, tab === 'notes' && styles.vaultTabTextActive]}>
            🔒 Confidential Notes ({notes.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.vaultTab, tab === 'chat' && styles.vaultTabActive]}
          onPress={() => setTab('chat')}
        >
          <Text style={[styles.vaultTabText, tab === 'chat' && styles.vaultTabTextActive]}>
            💬 Stealth Chat
          </Text>
        </TouchableOpacity>
      </View>

      {loadingContent ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#00f2fe" />
          <Text style={styles.loadingText}>Decrypting vault data...</Text>
        </View>
      ) : tab === 'notes' ? (
        <View style={styles.tabContentWrap}>
          {/* Add Note Input */}
          <View style={styles.addNoteRow}>
            <TextInput
              style={styles.noteInput}
              placeholder="Store confidential password, secret key or note..."
              placeholderTextColor="#475569"
              value={newNote}
              onChangeText={setNewNote}
            />
            <TouchableOpacity
              style={[styles.addNoteBtn, !newNote.trim() && { opacity: 0.6 }]}
              onPress={handleAddNote}
              disabled={!newNote.trim()}
            >
              <Text style={styles.addNoteBtnText}>＋ Save</Text>
            </TouchableOpacity>
          </View>

          {/* Notes List */}
          <FlatList
            data={notes}
            keyExtractor={(_, i) => i.toString()}
            contentContainerStyle={[styles.notesList, { paddingBottom: insets.bottom + 40 }]}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={styles.emptyEmoji}>🔒</Text>
                <Text style={styles.emptyTitle}>Vault Empty</Text>
                <Text style={styles.emptySub}>Add encrypted confidential notes above.</Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={styles.noteCard}>
                <Text style={styles.noteText}>{item.text || item.content || item}</Text>
                {item.createdAt ? (
                  <Text style={styles.noteTime}>
                    {new Date(item.createdAt).toLocaleDateString()}
                  </Text>
                ) : null}
              </View>
            )}
          />
        </View>
      ) : (
        <View style={styles.tabContentWrap}>
          <View style={styles.chatHeaderBar}>
            <Text style={styles.chatHeaderSub}>End-to-End Encrypted Stealth Channel</Text>
            <TouchableOpacity onPress={confirmClearChat}>
              <Text style={styles.clearChatText}>Purge Chat</Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={messages}
            keyExtractor={(_, i) => i.toString()}
            contentContainerStyle={[styles.chatList, { paddingBottom: insets.bottom + 80 }]}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={styles.emptyEmoji}>💬</Text>
                <Text style={styles.emptyTitle}>Stealth Session Initialized</Text>
                <Text style={styles.emptySub}>All messages are isolated and encrypted in the vault.</Text>
              </View>
            }
            renderItem={({ item }) => {
              const isUser = item.role === 'user';
              return (
                <View style={[styles.msgRow, isUser ? styles.userRow : styles.assistantRow]}>
                  <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
                    <Text style={[styles.msgText, isUser ? styles.userMsgText : styles.assistantMsgText]}>
                      {item.content}
                    </Text>
                  </View>
                </View>
              );
            }}
          />

          {/* Chat Input */}
          <View
            style={[
              styles.chatInputRow,
              {
                paddingBottom: Math.max(insets.bottom, 12),
                paddingLeft: insets.left + 12,
                paddingRight: insets.right + 12,
              },
            ]}
          >
            <TextInput
              style={styles.chatTextInput}
              placeholder="Send confidential query..."
              placeholderTextColor="#475569"
              value={chatInput}
              onChangeText={setChatInput}
            />
            <TouchableOpacity
              style={[styles.chatSendBtn, (!chatInput.trim() || sendingMsg) && { opacity: 0.5 }]}
              onPress={handleSendVaultChat}
              disabled={!chatInput.trim() || sendingMsg}
            >
              {sendingMsg ? (
                <ActivityIndicator color="#040508" size="small" />
              ) : (
                <Text style={styles.chatSendText}>🚀</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: { justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#00f2fe', marginTop: 14, fontSize: 13, fontWeight: '600' },
  lockIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: '#0d111b',
    borderWidth: 1.5,
    borderColor: '#f43f5e',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#f43f5e',
    shadowOpacity: 0.35,
    shadowRadius: 16,
  },
  lockIcon: { fontSize: 32 },
  pinTitle: { fontSize: 22, fontWeight: '900', color: '#f8fafc', marginBottom: 4 },
  pinSubtitle: { fontSize: 12, color: '#64748b', textAlign: 'center', marginBottom: 24, maxWidth: 280 },
  pinDotsRow: { flexDirection: 'row', gap: 16, marginBottom: 24 },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#0d111b',
    borderWidth: 1.5,
    borderColor: '#1e293b',
  },
  pinDotFilled: {
    backgroundColor: '#00f2fe',
    borderColor: '#00f2fe',
    shadowColor: '#00f2fe',
    shadowOpacity: 0.6,
    shadowRadius: 8,
  },
  pinDotError: {
    backgroundColor: '#f43f5e',
    borderColor: '#f43f5e',
  },
  errorText: { color: '#f43f5e', fontSize: 12, fontWeight: '700', marginBottom: 12 },
  numpad: { width: 280, gap: 12 },
  numpadRow: { flexDirection: 'row', justifyContent: 'space-between' },
  numKey: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#0d111b',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  numKeyEmpty: { width: 72, height: 72 },
  numKeyText: { fontSize: 24, fontWeight: '700', color: '#f8fafc' },
  vaultTabsRow: {
    flexDirection: 'row',
    backgroundColor: '#080a10',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
    gap: 8,
  },
  vaultTab: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  vaultTabActive: {
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    borderColor: '#00f2fe',
  },
  vaultTabText: { color: '#64748b', fontSize: 12, fontWeight: '700' },
  vaultTabTextActive: { color: '#00f2fe' },
  tabContentWrap: { flex: 1 },
  addNoteRow: {
    flexDirection: 'row',
    padding: 16,
    gap: 8,
  },
  noteInput: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  addNoteBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addNoteBtnText: { color: '#040508', fontWeight: '800', fontSize: 12 },
  notesList: { paddingHorizontal: 16, gap: 10 },
  noteCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  noteText: { color: '#f8fafc', fontSize: 13, lineHeight: 18 },
  noteTime: { color: '#64748b', fontSize: 10, marginTop: 6 },
  chatHeaderBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
  },
  chatHeaderSub: { fontSize: 10, color: '#64748b', fontWeight: '700' },
  clearChatText: { color: '#f43f5e', fontSize: 11, fontWeight: '700' },
  chatList: { padding: 14 },
  msgRow: { flexDirection: 'row', marginBottom: 10 },
  userRow: { justifyContent: 'flex-end' },
  assistantRow: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '82%',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userBubble: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.35)',
  },
  assistantBubble: {
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  msgText: { fontSize: 13, lineHeight: 18 },
  userMsgText: { color: '#f8fafc' },
  assistantMsgText: { color: '#cbd5e1' },
  chatInputRow: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    backgroundColor: '#040508',
    paddingTop: 6,
    gap: 8,
  },
  chatTextInput: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  chatSendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#00f2fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatSendText: { fontSize: 15 },
  emptyWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
});
