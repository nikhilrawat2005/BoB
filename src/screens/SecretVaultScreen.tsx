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
        setError('Incorrect PIN. Try again.');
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

  async function handleSendVaultMsg() {
    if (!chatInput.trim() || sendingMsg) return;
    const text = chatInput.trim();
    setChatInput('');
    setSendingMsg(true);
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    try {
      const res = await sendVaultMessage(text);
      setMessages((prev) => [...prev, { role: 'assistant', content: res.reply }]);
    } catch (e: any) {
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: `⚠️ Error: ${e.message}` },
      ]);
    } finally {
      setSendingMsg(false);
    }
  }

  function handleWipeChat() {
    Alert.alert('Wipe Private Chat', 'Clear all secret vault chat history?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Wipe',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearVaultMessages();
            setMessages([]);
          } catch (e: any) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);
  }

  // 1. PIN Keypad Lock Screen
  if (!unlocked) {
    return (
      <View
        style={[
          styles.lockContainer,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom + 20,
            paddingLeft: insets.left + 30,
            paddingRight: insets.right + 30,
          },
        ]}
      >
        <View style={styles.lockIconCircle}>
          <Text style={{ fontSize: 36 }}>🔒</Text>
        </View>
        <Text style={styles.lockTitle}>Secret Vault</Text>
        <Text style={styles.lockSubtitle}>Enter 4-digit passcode to unlock</Text>

        {/* PIN Dots */}
        <View style={styles.dotsRow}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={[styles.dot, pin.length > i && styles.dotFilled]}
            />
          ))}
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        {verifying ? <ActivityIndicator color="#fff" style={{ marginVertical: 10 }} /> : null}

        {/* Numpad */}
        <View style={styles.numpad}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((d) => (
            <TouchableOpacity
              key={d}
              style={styles.numBtn}
              onPress={() => {
                if (d === 'C') setPin('');
                else if (d === '⌫') handleBackspace();
                else handleDigit(d);
              }}
              activeOpacity={0.7}
            >
              <Text style={styles.numText}>{d}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    );
  }

  // 2. Unlocked Vault View
  return (
    <KeyboardAvoidingView
      style={[
        styles.vaultContainer,
        { paddingLeft: insets.left, paddingRight: insets.right },
      ]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Header Bar */}
      <View style={styles.vaultHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 20 }}>🕵️</Text>
          <Text style={styles.vaultHeaderTitle}>Private Vault</Text>
          <View style={styles.encryptedPill}>
            <Text style={styles.encryptedPillText}>Encrypted</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.relockBtn}
          onPress={() => {
            setUnlocked(false);
            setPin('');
          }}
        >
          <Text style={styles.relockBtnText}>🔒 Lock</Text>
        </TouchableOpacity>
      </View>

      {/* Tabs */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'notes' && styles.tabBtnActive]}
          onPress={() => setTab('notes')}
        >
          <Text style={[styles.tabBtnText, tab === 'notes' && styles.tabBtnTextActive]}>
            📝 Secret Notes ({notes.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'chat' && styles.tabBtnActive]}
          onPress={() => setTab('chat')}
        >
          <Text style={[styles.tabBtnText, tab === 'chat' && styles.tabBtnTextActive]}>
            💬 Hidden Chat
          </Text>
        </TouchableOpacity>
      </View>

      {loadingContent ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : tab === 'notes' ? (
        // Notes Tab
        <View style={{ flex: 1 }}>
          <View style={styles.noteInputRow}>
            <TextInput
              style={styles.noteInput}
              placeholder="Add confidential note or secret..."
              placeholderTextColor="#666"
              value={newNote}
              onChangeText={setNewNote}
            />
            <TouchableOpacity style={styles.addNoteBtn} onPress={handleAddNote}>
              <Text style={styles.addNoteBtnText}>＋ Save</Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={notes}
            keyExtractor={(item, i) => item.id || String(i)}
            contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={{ fontSize: 32, marginBottom: 8 }}>🔒</Text>
                <Text style={{ color: '#888', fontSize: 13 }}>No secret notes stored yet.</Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={styles.noteCard}>
                <Text style={styles.noteText}>{item.noteText}</Text>
                <Text style={styles.noteDate}>
                  {item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
                </Text>
              </View>
            )}
          />
        </View>
      ) : (
        // Hidden Chat Tab
        <View style={{ flex: 1 }}>
          <View style={styles.wipeRow}>
            <Text style={styles.wipeHint}>Confidential chat isolated from normal history</Text>
            <TouchableOpacity onPress={handleWipeChat}>
              <Text style={styles.wipeText}>🗑️ Wipe Chat</Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={messages}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={{ padding: 16 }}
            renderItem={({ item }) => (
              <View
                style={[
                  styles.msgRow,
                  item.role === 'user' ? styles.msgRight : styles.msgLeft,
                ]}
              >
                <View
                  style={[
                    styles.msgBubble,
                    item.role === 'user' ? styles.userBubble : styles.botBubble,
                  ]}
                >
                  <Text style={item.role === 'user' ? styles.userMsgText : styles.botMsgText}>
                    {item.content}
                  </Text>
                </View>
              </View>
            )}
          />

          <View
            style={[
              styles.chatInputRow,
              { paddingBottom: Math.max(insets.bottom, 12) },
            ]}
          >
            <TextInput
              style={styles.chatInput}
              placeholder="Send encrypted message..."
              placeholderTextColor="#666"
              value={chatInput}
              onChangeText={setChatInput}
            />
            <TouchableOpacity
              style={[styles.sendBtn, (!chatInput.trim() || sendingMsg) && { opacity: 0.5 }]}
              onPress={handleSendVaultMsg}
              disabled={!chatInput.trim() || sendingMsg}
            >
              <Text style={styles.sendBtnText}>Send</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  lockContainer: {
    flex: 1,
    backgroundColor: '#0b0b0f',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 30,
  },
  lockIconCircle: {
    width: 70,
    height: 70,
    borderRadius: 24,
    backgroundColor: '#181822',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#242432',
  },
  lockTitle: { fontSize: 24, fontWeight: '700', color: '#fff', marginBottom: 4 },
  lockSubtitle: { fontSize: 13, color: '#888', marginBottom: 24 },
  dotsRow: { flexDirection: 'row', gap: 14, marginBottom: 28 },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#20202c',
    borderWidth: 1,
    borderColor: '#333',
  },
  dotFilled: { backgroundColor: '#ef4444', borderColor: '#ef4444' },
  errorText: { color: '#ff6b6b', fontSize: 13, marginBottom: 16 },
  numpad: {
    width: '100%',
    maxWidth: 280,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  numBtn: {
    width: '28%',
    aspectRatio: 1,
    backgroundColor: '#161620',
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#262634',
  },
  numText: { color: '#fff', fontSize: 22, fontWeight: '700' },
  vaultContainer: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  vaultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1a1a24',
  },
  vaultHeaderTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  encryptedPill: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  encryptedPillText: { color: '#ff6b6b', fontSize: 10, fontWeight: '700' },
  relockBtn: {
    backgroundColor: '#1c1c26',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  relockBtnText: { color: '#bbb', fontSize: 12, fontWeight: '600' },
  tabRow: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
    backgroundColor: '#101016',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: '#181822',
  },
  tabBtnActive: { backgroundColor: '#262638' },
  tabBtnText: { color: '#888', fontSize: 12, fontWeight: '600' },
  tabBtnTextActive: { color: '#fff' },
  noteInputRow: { flexDirection: 'row', padding: 16, gap: 8 },
  noteInput: {
    flex: 1,
    backgroundColor: '#14141c',
    color: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#222230',
  },
  addNoteBtn: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addNoteBtnText: { color: '#000', fontWeight: '700', fontSize: 13 },
  noteCard: {
    backgroundColor: '#14141c',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  noteText: { color: '#eee', fontSize: 14, lineHeight: 20 },
  noteDate: { color: '#666', fontSize: 10, marginTop: 8 },
  wipeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#161620',
  },
  wipeHint: { color: '#666', fontSize: 11 },
  wipeText: { color: '#ff6b6b', fontSize: 11, fontWeight: '600' },
  msgRow: { flexDirection: 'row', marginBottom: 10 },
  msgLeft: { justifyContent: 'flex-start' },
  msgRight: { justifyContent: 'flex-end' },
  msgBubble: { maxWidth: '80%', padding: 12, borderRadius: 14 },
  userBubble: { backgroundColor: '#fff', borderBottomRightRadius: 2 },
  botBubble: { backgroundColor: '#181824', borderBottomLeftRadius: 2 },
  userMsgText: { color: '#000', fontSize: 14 },
  botMsgText: { color: '#eee', fontSize: 14 },
  chatInputRow: {
    flexDirection: 'row',
    padding: 12,
    backgroundColor: '#101016',
    borderTopWidth: 1,
    borderTopColor: '#1c1c26',
    gap: 8,
  },
  chatInput: {
    flex: 1,
    backgroundColor: '#181824',
    color: '#fff',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13,
  },
  sendBtn: {
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnText: { color: '#000', fontWeight: '700', fontSize: 13 },
  emptyWrap: { alignItems: 'center', marginTop: 40 },
});
