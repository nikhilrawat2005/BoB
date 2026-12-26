import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet,
  ActivityIndicator, KeyboardAvoidingView, Keyboard, Platform, ScrollView, Image, Alert,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  listBuilderSessions, getBuilderMessages, sendBuilderMessage,
  deleteBuilderSession, BuilderSession, BuilderMessage,
} from "../lib/api";

const QUICK_PROMPTS = [
  "Ek SaaS app ka UI design system suggest karo — colors, fonts, spacing",
  "Backend architecture: Node.js + Firebase vs Supabase — compare karo",
  "React Native app ka project structure plan karo",
  "Auth system design: JWT vs Firebase Auth — pros/cons",
  "Database schema design karo for a social app",
  "Tech stack comparison: Next.js vs Vite + React",
];

export default function BuilderScreen() {
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  const scheduleScrollToEnd = useCallback((delay: number) => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      listRef.current?.scrollToEnd({ animated: true });
    }, delay);
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, []);

  const [view, setView] = useState<"sessions" | "chat">("sessions");
  const [sessions, setSessions] = useState<BuilderSession[]>([]);
  const [currentSession, setCurrentSession] = useState<BuilderSession | null>(null);
  const [messages, setMessages] = useState<BuilderMessage[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [projectSaved, setProjectSaved] = useState(false);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");

  const loadSessions = useCallback(async () => {
    try {
      const data = await listBuilderSessions();
      setSessions(data);
    } catch (e) { console.error("[Builder] load sessions:", e); }
    finally { setLoadingSessions(false); }
  }, []);

  useFocusEffect(useCallback(() => { loadSessions(); }, [loadSessions]));

  async function openSession(session: BuilderSession) {
    setCurrentSession(session); setView("chat"); setLoadingMessages(true);
    setMessages([]); setNotes([]); setProjectSaved(false);
    try {
      const data = await getBuilderMessages(session.id);
      setMessages(data.messages || []); setNotes(data.notes || []);
      setProjectSaved(!!(data.project && data.project.files && data.project.files.length > 0));
    } catch (e) { console.error("[Builder] load messages:", e); }
    finally { setLoadingMessages(false); }
  }

  function startNewSession() {
    setCurrentSession(null); setMessages([]); setNotes([]); setProjectSaved(false); setView("chat");
  }

  async function handleDelete(sessionId: string) {
    Alert.alert("Delete Session", "Yeh session delete karna chahte ho?", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try {
          await deleteBuilderSession(sessionId);
          setSessions(prev => prev.filter(s => s.id !== sessionId));
          if (currentSession?.id === sessionId) { setCurrentSession(null); setMessages([]); setView("sessions"); }
        } catch (e) { console.error("[Builder] delete:", e); }
      }},
    ]);
  }

  async function handleSend(text?: string) {
    const msg = (text || input).trim();
    if (!msg || sending) return;
    setInput(""); setSending(true);
    const userMsg: BuilderMessage = { role: "user", content: msg, sender: "user", createdAt: Date.now() };
    setMessages(prev => [...prev, userMsg]);
    scheduleScrollToEnd(100);
    try {
      const data = await sendBuilderMessage(msg, currentSession?.id);
      if (!currentSession || currentSession.id !== data.sessionId) {
        const newS: BuilderSession = { id: data.sessionId, title: data.title };
        setCurrentSession(newS);
        setSessions(prev => { const ex = prev.find(s => s.id === data.sessionId); return ex ? prev.map(s => s.id === data.sessionId ? { ...s, title: data.title } : s) : [newS, ...prev]; });
      }
      const asst: BuilderMessage = { role: "assistant", content: data.reply, sender: "builder", createdAt: Date.now() };
      setMessages(prev => [...prev, asst]);
      if (data.notesSaved && data.notesSaved > 0) getBuilderMessages(data.sessionId).then(d => setNotes(d.notes || [])).catch(() => {});
      if (data.projectSaved) setProjectSaved(true);
    } catch (e: any) {
      setMessages(prev => [...prev, { role: "assistant", content: "Error: " + e.message, sender: "builder", createdAt: Date.now() }]);
    } finally {
      setSending(false);
      scheduleScrollToEnd(150);
    }
  }

  if (view === "sessions") {
    return (
      <View style={[styles.container, { paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <View style={styles.headerLeft}>
            <Image source={require("../../assets/icon.png")} style={styles.headerLogo} resizeMode="cover" />
            <View>
              <Text style={styles.headerTitle}>Bob the Builder</Text>
              <Text style={styles.headerSub}>Principal Software Architect</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.newBtn} onPress={startNewSession} activeOpacity={0.8}>
            <Text style={styles.newBtnText}>+ New</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.phaseBanner}>
          <Text style={styles.phaseLabel}>Phase 1: Consultation Mode (Default)</Text>
          <Text style={styles.phaseText}>Discuss ideas, tech stacks, design systems, schemas. No code generation yet.</Text>
          <Text style={[styles.phaseLabel, { marginTop: 6, color: "#93b4fa" }]}>Phase 2: Code Generation Mode</Text>
          <Text style={styles.phaseText}>"start building" / "files banao" bolne pe full codebase generate hoga.</Text>
        </View>
        {loadingSessions ? (
          <View style={styles.center}><ActivityIndicator size="large" color="#4f7df3" /></View>
        ) : sessions.length === 0 ? (
          <View style={styles.emptyState}>
            <Image source={require("../../assets/icon.png")} style={styles.emptyLogo} resizeMode="cover" />
            <Text style={styles.emptyTitle}>No Builder Sessions</Text>
            <Text style={styles.emptySub}>Start architecting your next project with Bob</Text>
            <TouchableOpacity style={styles.startBtn} onPress={startNewSession} activeOpacity={0.8}>
              <Text style={styles.startBtnText}>Start Architecting</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={sessions}
            keyExtractor={s => s.id}
            contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24 }}
            ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.sessionCard} onPress={() => openSession(item)} activeOpacity={0.8}>
                <View style={styles.sessionLeft}>
                  <Text style={styles.sessionIcon}>🏗️</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sessionTitle} numberOfLines={1}>{item.title || "New Project"}</Text>
                    {item.projectType ? <Text style={styles.sessionType}>{item.projectType}</Text> : null}
                  </View>
                </View>
                <TouchableOpacity onPress={() => handleDelete(item.id)} style={styles.delBtn}>
                  <Text style={styles.delBtnText}>x</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            )}
          />
        )}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={[styles.chatHeader, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity onPress={() => { setView("sessions"); loadSessions(); }} style={styles.backBtn}>
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.chatTitle} numberOfLines={1}>{currentSession?.title || "New Project"}</Text>
          <Text style={styles.chatSub}>Bob the Builder - CTO Mode</Text>
        </View>
        {projectSaved && <View style={styles.savedBadge}><Text style={styles.savedText}>Files Saved</Text></View>}
      </View>

      {notes.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.notesBar} contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}>
          {notes.map((n, i) => <View key={i} style={styles.noteChip}><Text style={styles.noteChipText}>📌 {n}</Text></View>)}
        </ScrollView>
      )}

      {loadingMessages ? (
        <View style={styles.center}><ActivityIndicator size="large" color="#4f7df3" /></View>
      ) : (
        <FlatList
          ref={listRef}
          style={{ flex: 1 }}
          data={messages}
          keyExtractor={(item, i) => `builder-msg-${item.createdAt ?? "na"}-${i}`}
          contentContainerStyle={[styles.msgList, { paddingBottom: 16 }]}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View style={styles.emptyChat}>
              <Image source={require("../../assets/icon.png")} style={styles.emptyChatLogo} resizeMode="cover" />
              <Text style={styles.emptyChatTitle}>Bob the Builder Ready</Text>
              <Text style={styles.emptyChatSub}>Principal Architect mode. Discuss ideas first — code generation on explicit command only.</Text>
              <View style={styles.qpWrap}>
                {QUICK_PROMPTS.map((p, i) => (
                  <TouchableOpacity key={i} style={styles.qpChip} onPress={() => handleSend(p)} activeOpacity={0.75}>
                    <Text style={styles.qpText}>{p}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          }
          renderItem={({ item }) => {
            const isUser = item.role === "user";
            return (
              <View style={[styles.msgRow, isUser ? styles.userRow : styles.asstRow]}>
                {!isUser && <Image source={require("../../assets/icon.png")} style={styles.avatar} resizeMode="cover" />}
                <View style={[styles.bubble, isUser ? styles.userBubble : styles.asstBubble]}>
                  {!isUser && <Text style={styles.senderLabel}>Builder</Text>}
                  <Text style={[styles.msgText, isUser ? styles.userText : styles.asstText]}>{item.content}</Text>
                </View>
              </View>
            );
          }}
        />
      )}

      {sending && (
        <View style={styles.typingBar}>
          <ActivityIndicator size="small" color="#4f7df3" />
          <Text style={styles.typingText}>Bob the Builder is thinking...</Text>
        </View>
      )}

      <View style={[styles.inputWrap, { paddingBottom: keyboardVisible ? 8 : Math.max(insets.bottom, 12), paddingLeft: insets.left + 12, paddingRight: insets.right + 12 }]}>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            placeholder="Discuss your project with Bob..."
            placeholderTextColor="#475569"
            value={input}
            onChangeText={setInput}
            multiline
            maxLength={4000}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!input.trim() || sending) && styles.sendBtnOff]}
            onPress={() => handleSend()}
            disabled={!input.trim() || sending}
            activeOpacity={0.8}
          >
            <Text style={styles.sendIcon}>↑</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.hint}>Say "start building" or "files banao" to generate code</Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0b0d10" },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#222733" },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  headerLogo: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: "#2d3444", overflow: "hidden" },
  headerTitle: { fontSize: 17, fontWeight: "900", color: "#f3f4f6" },
  headerSub: { fontSize: 11, color: "#71717a", marginTop: 1 },
  newBtn: { backgroundColor: "rgba(79, 125, 243, 0.12)", paddingHorizontal: 14, paddingVertical: 7, borderRadius: 10, borderWidth: 1, borderColor: "rgba(79, 125, 243, 0.25)" },
  newBtnText: { color: "#93b4fa", fontSize: 13, fontWeight: "800" },
  phaseBanner: { margin: 16, backgroundColor: "#141820", borderRadius: 12, padding: 12, borderWidth: 1, borderColor: "#222733" },
  phaseLabel: { color: "#6b93f8", fontSize: 11, fontWeight: "800", marginBottom: 2 },
  phaseText: { color: "#a1a1aa", fontSize: 11, lineHeight: 16 },
  emptyState: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 28 },
  emptyLogo: { width: 80, height: 80, borderRadius: 24, borderWidth: 1, borderColor: "#2d3444", overflow: "hidden", marginBottom: 16 },
  emptyTitle: { fontSize: 20, fontWeight: "900", color: "#f3f4f6", marginBottom: 6, textAlign: "center" },
  emptySub: { fontSize: 12, color: "#71717a", textAlign: "center", lineHeight: 17, marginBottom: 24 },
  startBtn: { backgroundColor: "#4f7df3", paddingHorizontal: 24, paddingVertical: 13, borderRadius: 12 },
  startBtnText: { color: "#ffffff", fontSize: 14, fontWeight: "800" },
  sessionCard: { backgroundColor: "#141820", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "#222733", flexDirection: "row", alignItems: "center" },
  sessionLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  sessionIcon: { fontSize: 22 },
  sessionTitle: { fontSize: 14, fontWeight: "700", color: "#f3f4f6" },
  sessionType: { fontSize: 11, color: "#93b4fa", marginTop: 2, fontWeight: "600" },
  delBtn: { padding: 8 },
  delBtnText: { color: "#71717a", fontSize: 14, fontWeight: "700" },
  chatHeader: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: "#222733", gap: 10 },
  backBtn: { paddingVertical: 6, paddingRight: 8 },
  backText: { color: "#93b4fa", fontSize: 14, fontWeight: "700" },
  chatTitle: { fontSize: 15, fontWeight: "800", color: "#f3f4f6" },
  chatSub: { fontSize: 10, color: "#71717a", marginTop: 1 },
  savedBadge: { backgroundColor: "rgba(34, 197, 94, 0.12)", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1, borderColor: "rgba(34, 197, 94, 0.25)" },
  savedText: { color: "#22c55e", fontSize: 10, fontWeight: "800" },
  notesBar: { maxHeight: 40, borderBottomWidth: 1, borderBottomColor: "#222733" },
  noteChip: { backgroundColor: "rgba(79, 125, 243, 0.12)", borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: "rgba(79, 125, 243, 0.25)" },
  noteChipText: { color: "#93b4fa", fontSize: 10, fontWeight: "600" },
  msgList: { paddingHorizontal: 14, paddingTop: 14 },
  msgRow: { flexDirection: "row", marginBottom: 12, alignItems: "flex-start", gap: 8 },
  userRow: { justifyContent: "flex-end" },
  asstRow: { justifyContent: "flex-start" },
  avatar: { width: 30, height: 30, borderRadius: 10, borderWidth: 1, borderColor: "#2d3444", marginTop: 2, overflow: "hidden" },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { backgroundColor: "#1a1f29", borderWidth: 1, borderColor: "rgba(79, 125, 243, 0.25)", borderBottomRightRadius: 4 },
  asstBubble: { backgroundColor: "#141820", borderWidth: 1, borderColor: "#222733", borderBottomLeftRadius: 4 },
  senderLabel: { color: "#93b4fa", fontSize: 10, fontWeight: "800", marginBottom: 4 },
  msgText: { fontSize: 14, lineHeight: 20 },
  userText: { color: "#f3f4f6" },
  asstText: { color: "#e2e8f0" },
  emptyChat: { alignItems: "center", paddingTop: 30, paddingHorizontal: 16 },
  emptyChatLogo: { width: 80, height: 80, borderRadius: 24, borderWidth: 1, borderColor: "#2d3444", overflow: "hidden", marginBottom: 14 },
  emptyChatTitle: { fontSize: 18, fontWeight: "900", color: "#f3f4f6", marginBottom: 4 },
  emptyChatSub: { fontSize: 12, color: "#71717a", textAlign: "center", lineHeight: 16, marginBottom: 20 },
  qpWrap: { gap: 8, width: "100%" },
  qpChip: { backgroundColor: "#141820", paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: "#222733" },
  qpText: { color: "#93b4fa", fontSize: 12, fontWeight: "600" },
  typingBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  typingText: { color: "#93b4fa", fontSize: 12, fontWeight: "600" },
  inputWrap: { backgroundColor: "#0b0d10", paddingTop: 6 },
  inputRow: { flexDirection: "row", alignItems: "flex-end", backgroundColor: "#141820", borderRadius: 24, borderWidth: 1, borderColor: "#222733", paddingHorizontal: 14, paddingVertical: 6, gap: 8 },
  input: { flex: 1, color: "#f3f4f6", fontSize: 14, maxHeight: 100, paddingTop: 8, paddingBottom: 8 },
  sendBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#4f7df3", alignItems: "center", justifyContent: "center", marginBottom: 2 },
  sendBtnOff: { backgroundColor: "#1a1f29" },
  sendIcon: { color: "#ffffff", fontSize: 16, fontWeight: "900" },
  hint: { color: "#71717a", fontSize: 10, textAlign: "center", marginTop: 4, marginBottom: 2 },
});
