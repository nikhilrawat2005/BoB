import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAuth } from 'firebase/auth';
import { signOut } from '../lib/firebase';
import { listSessions, createSession, deleteSession, Session } from '../lib/api';

function timeAgo(ts?: number) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d ago`;
  return new Date(ts).toLocaleDateString();
}

export default function SessionsScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [persona, setPersona] = useState<'bob' | 'builder'>('bob');
  const [sessions, setSessions] = useState<Session[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);

  const user = getAuth().currentUser;

  const load = useCallback(async () => {
    try {
      // listSessions() already strips hackathon / stalker / vault sessions and
      // sorts newest-first, so the main list only ever holds pure Bob chats
      // and Builder projects.
      const data = await listSessions(persona);
      setSessions(data);
    } catch (e: any) {
      console.error('[SessionsScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [persona]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function handleNewChat() {
    if (creating) return;
    setCreating(true);
    try {
      const session = await createSession(
        persona === 'builder' ? 'New Builder Project' : 'New Chat',
        persona
      );
      navigation.navigate('Chat', {
        sessionId: session.id,
        title: session.title || (persona === 'builder' ? 'Builder Project' : 'New Chat'),
        initialPersona: persona,
      });
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not create new chat');
    } finally {
      setCreating(false);
    }
  }

  function confirmDelete(session: Session) {
    Alert.alert(
      'Delete Chat',
      `Are you sure you want to delete "${session.title || 'this chat'}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteSession(session.id, persona);
              setSessions((prev) => prev.filter((s) => s.id !== session.id));
            } catch (e: any) {
              Alert.alert('Delete failed', e.message || 'Could not delete chat.');
            }
          },
        },
      ]
    );
  }

  const filteredSessions = sessions.filter((s) => {
    if (!search.trim()) return true;
    const title = (s.title || '').toLowerCase();
    return title.includes(search.toLowerCase());
  });

  if (loading && !sessions.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      {/* Header with HQ Access & Logout */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.avatarPill}
            onPress={() => navigation.navigate('HQ')}
            activeOpacity={0.8}
          >
            <Text style={styles.avatarLetter}>
              {(user?.email || 'N').charAt(0).toUpperCase()}
            </Text>
          </TouchableOpacity>
          <View>
            <Text style={styles.headerTitle}>Bob HQ</Text>
            {user?.email ? (
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {user.email}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.hqBtn}
            onPress={() => navigation.navigate('HQ')}
            activeOpacity={0.8}
          >
            <Text style={styles.hqBtnText}>🏠 HQ</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => signOut()}
            style={styles.logoutBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.logoutText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Persona Switch Tabs */}
      <View style={styles.personaSwitchRow}>
        <TouchableOpacity
          style={[styles.switchTab, persona === 'bob' && styles.switchTabActive]}
          onPress={() => setPersona('bob')}
        >
          <Text style={styles.switchIcon}>🧑</Text>
          <Text style={[styles.switchLabel, persona === 'bob' && styles.switchLabelActive]}>
            Bob Personal AI
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.switchTab, persona === 'builder' && styles.switchTabActive]}
          onPress={() => setPersona('builder')}
        >
          <Text style={styles.switchIcon}>🏗️</Text>
          <Text style={[styles.switchLabel, persona === 'builder' && styles.switchLabelActive]}>
            Bob the Builder
          </Text>
        </TouchableOpacity>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder={persona === 'builder' ? '🔍 Search builder projects...' : '🔍 Search chats...'}
          placeholderTextColor="#666"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* Sessions List */}
      <FlatList
        data={filteredSessions}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor="#fff"
          />
        }
        contentContainerStyle={[
          filteredSessions.length === 0
            ? { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20 }
            : { paddingHorizontal: 20, paddingBottom: insets.bottom + 90 },
        ]}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>{persona === 'builder' ? '🏗️' : '💬'}</Text>
            <Text style={styles.empty}>
              {search
                ? 'No matching chats found'
                : persona === 'builder'
                ? 'No builder projects yet'
                : 'No chats yet'}
            </Text>
            <Text style={styles.emptySub}>
              {persona === 'builder'
                ? 'Tap + New Project to plan architecture and generate prompt packs'
                : 'Tap + New Chat below to start chatting with Bob'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.sessionItem}
            activeOpacity={0.75}
            onPress={() =>
              navigation.navigate('Chat', {
                sessionId: item.id,
                title: item.title,
                initialPersona: persona,
              })
            }
          >
            <View style={styles.sessionAvatar}>
              <Text style={styles.sessionAvatarText}>
                {persona === 'builder' ? '🏗️' : (item.title || 'C').charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={styles.sessionInfo}>
              <Text style={styles.sessionTitle} numberOfLines={1}>
                {item.title || 'Untitled Chat'}
              </Text>
              {item.updatedAt ? (
                <Text style={styles.sessionTime}>{timeAgo(item.updatedAt)}</Text>
              ) : null}
            </View>
            <TouchableOpacity
              onPress={() => confirmDelete(item)}
              style={styles.deleteAction}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.deleteText}>✕</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        )}
      />

      {/* Floating Action Button (Comfortably above Android navigation buttons) */}
      <TouchableOpacity
        style={[
          styles.fab,
          { bottom: insets.bottom + 20 },
          creating && { opacity: 0.7 },
        ]}
        onPress={handleNewChat}
        disabled={creating}
        activeOpacity={0.85}
      >
        {creating ? (
          <ActivityIndicator color="#000" size="small" />
        ) : (
          <Text style={styles.fabText}>
            {persona === 'builder' ? '＋  New Project' : '＋  New Chat'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: {
    flex: 1,
    backgroundColor: '#0b0b0f',
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1a1a22',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  avatarPill: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#262632',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 16, fontWeight: '700' },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#fff' },
  headerSubtitle: { fontSize: 12, color: '#888', marginTop: 1, maxWidth: 160 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hqBtn: {
    backgroundColor: '#1f1f2e',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2e2e42',
  },
  hqBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  logoutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#181822',
  },
  logoutText: { color: '#aaa', fontSize: 12, fontWeight: '500' },
  personaSwitchRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 14,
    backgroundColor: '#14141c',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: '#222230',
  },
  switchTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 9,
    gap: 6,
  },
  switchTabActive: { backgroundColor: '#262638' },
  switchIcon: { fontSize: 14 },
  switchLabel: { color: '#888', fontSize: 12, fontWeight: '600' },
  switchLabelActive: { color: '#fff' },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  searchInput: {
    backgroundColor: '#14141c',
    color: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#222230',
  },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#15151c',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    gap: 12,
    borderWidth: 1,
    borderColor: '#20202a',
  },
  sessionAvatar: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#242432',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionAvatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  sessionInfo: { flex: 1 },
  sessionTitle: { color: '#fff', fontSize: 15, fontWeight: '600', marginBottom: 3 },
  sessionTime: { color: '#666', fontSize: 12 },
  deleteAction: {
    padding: 8,
    borderRadius: 8,
  },
  deleteText: { color: '#666', fontSize: 16, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', marginTop: -40 },
  emptyEmoji: { fontSize: 44, marginBottom: 12 },
  empty: { color: '#eee', fontSize: 17, fontWeight: '600' },
  emptySub: { color: '#777', fontSize: 13, marginTop: 6, textAlign: 'center', paddingHorizontal: 20 },
  fab: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 30,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  fabText: { color: '#000', fontWeight: '700', fontSize: 15 },
});
