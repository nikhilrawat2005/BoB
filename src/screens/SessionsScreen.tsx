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
  Platform,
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
        persona === 'builder' ? 'New Architecture Spec' : 'New Intelligence Thread',
        persona
      );
      navigation.navigate('Chat', {
        sessionId: session.id,
        title: session.title || (persona === 'builder' ? 'Builder Spec' : 'Chat Thread'),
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
      'Purge Session',
      `Permanently delete "${session.title || 'this thread'}"?`,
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
        <ActivityIndicator size="large" color="#00f2fe" />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          paddingTop: insets.top + 8,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
    >
      {/* 1. Tactical Command Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.avatarPill}
            onPress={() => navigation.navigate('HQ', { initialPersona: persona })}
            activeOpacity={0.8}
          >
            <Text style={styles.avatarLetter}>
              {(user?.email || 'N').charAt(0).toUpperCase()}
            </Text>
          </TouchableOpacity>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.headerTitle}>BOB TERMINAL</Text>
              <View style={styles.liveIndicator} />
            </View>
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
            onPress={() => navigation.navigate('HQ', { initialPersona: persona })}
            activeOpacity={0.8}
          >
            <Text style={styles.hqBtnText}>{persona === 'builder' ? '🛠️ HQ' : '⚡ HQ'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => signOut()}
            style={styles.logoutBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.logoutText}>Exit</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 2. Persona Dual-Track Switcher */}
      <View style={styles.personaSwitchRow}>
        <TouchableOpacity
          style={[styles.switchTab, persona === 'bob' && styles.switchTabActive]}
          onPress={() => setPersona('bob')}
          activeOpacity={0.8}
        >
          <Text style={styles.switchIcon}>⚡</Text>
          <Text style={[styles.switchLabel, persona === 'bob' && styles.switchLabelActive]}>
            Bob Autonomous
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.switchTab, persona === 'builder' && styles.switchTabActive]}
          onPress={() => setPersona('builder')}
          activeOpacity={0.8}
        >
          <Text style={styles.switchIcon}>🛠️</Text>
          <Text style={[styles.switchLabel, persona === 'builder' && styles.switchLabelActive]}>
            Bob Builder
          </Text>
        </TouchableOpacity>
      </View>

      {/* 3. Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder={persona === 'builder' ? '🔍 Filter architecture specs...' : '🔍 Search intelligence threads...'}
          placeholderTextColor="#475569"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* 4. Sessions List */}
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
            tintColor="#00f2fe"
          />
        }
        contentContainerStyle={[
          filteredSessions.length === 0
            ? { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16 }
            : { paddingHorizontal: 16, paddingBottom: insets.bottom + 90 },
        ]}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>{persona === 'builder' ? '🛠️' : '⚡'}</Text>
            <Text style={styles.empty}>
              {search
                ? 'No matching threads found'
                : persona === 'builder'
                ? 'No active builder projects'
                : 'No active chat threads'}
            </Text>
            <Text style={styles.emptySub}>
              {persona === 'builder'
                ? 'Tap + New Spec to plan software architecture'
                : 'Tap + New Thread below to interact with Bob'}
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
                {persona === 'builder' ? '🛠️' : '⚡'}
              </Text>
            </View>
            <View style={styles.sessionInfo}>
              <Text style={styles.sessionTitle} numberOfLines={1}>
                {item.title || 'Untitled Thread'}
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

      {/* 5. Floating Action Button (Comfortably above system navigation bar) */}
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
          <ActivityIndicator color="#040508" size="small" />
        ) : (
          <Text style={styles.fabText}>
            {persona === 'builder' ? '＋  New Spec Project' : '＋  New Thread 🔥'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: {
    flex: 1,
    backgroundColor: '#040508',
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  avatarPill: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#0d111b',
    borderWidth: 1.5,
    borderColor: '#00f2fe',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00f2fe',
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  avatarLetter: { color: '#00f2fe', fontSize: 16, fontWeight: '800' },
  headerTitle: { fontSize: 16, fontWeight: '900', color: '#f8fafc', letterSpacing: 0.5 },
  liveIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10b981',
    shadowColor: '#10b981',
    shadowOpacity: 0.8,
    shadowRadius: 4,
  },
  headerSubtitle: { fontSize: 11, color: '#64748b', marginTop: 1, maxWidth: 160 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hqBtn: {
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.3)',
  },
  hqBtnText: { color: '#00f2fe', fontSize: 12, fontWeight: '800' },
  logoutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: '#0d111b',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  logoutText: { color: '#64748b', fontSize: 11, fontWeight: '600' },
  personaSwitchRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: '#1a2236',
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
  switchTabActive: {
    backgroundColor: '#131826',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  switchIcon: { fontSize: 13 },
  switchLabel: { color: '#64748b', fontSize: 12, fontWeight: '600' },
  switchLabelActive: { color: '#00f2fe', fontWeight: '800' },
  searchContainer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  searchInput: {
    backgroundColor: '#0d111b',
    color: '#f8fafc',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 13,
    marginBottom: 8,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.1)',
  },
  sessionAvatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#131826',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  sessionAvatarText: { color: '#00f2fe', fontWeight: '800', fontSize: 14 },
  sessionInfo: { flex: 1 },
  sessionTitle: { color: '#f8fafc', fontSize: 14, fontWeight: '700', marginBottom: 2 },
  sessionTime: { color: '#475569', fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  deleteAction: {
    padding: 6,
    borderRadius: 6,
  },
  deleteText: { color: '#475569', fontSize: 14, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', marginTop: -40 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  empty: { color: '#f8fafc', fontSize: 16, fontWeight: '800' },
  emptySub: { color: '#64748b', fontSize: 12, marginTop: 4, textAlign: 'center', paddingHorizontal: 20 },
  fab: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: '#00f2fe',
    paddingHorizontal: 26,
    paddingVertical: 13,
    borderRadius: 30,
    shadowColor: '#00f2fe',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  fabText: { color: '#040508', fontWeight: '900', fontSize: 14, letterSpacing: 0.3 },
});
