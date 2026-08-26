import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getAuth } from 'firebase/auth';
import { signOut } from '../lib/firebase';
import { listSessions, createSession, Session } from '../lib/api';

function timeAgo(ts?: number) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'abhi';
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}d`;
  return new Date(ts).toLocaleDateString();
}

export default function SessionsScreen({ navigation }: any) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);

  const user = getAuth().currentUser;

  const load = useCallback(async () => {
    try {
      const data = await listSessions();
      data.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      setSessions(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Reload every time this screen comes into focus — this is what keeps it
  // "in sync" with anything done on the laptop in between visits.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  async function handleNewChat() {
    if (creating) return;
    setCreating(true);
    try {
      const session = await createSession();
      navigation.navigate('Chat', { sessionId: session.id, title: session.title });
    } catch (e) {
      console.error(e);
    } finally {
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Bob</Text>
          {user?.email ? (
            <Text style={styles.headerSubtitle}>{user.email}</Text>
          ) : null}
        </View>
        <TouchableOpacity onPress={() => signOut()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text style={styles.logout}>Logout</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={sessions}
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
        contentContainerStyle={
          sessions.length === 0
            ? { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16 }
            : { paddingHorizontal: 16, paddingBottom: 110 }
        }
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>💬</Text>
            <Text style={styles.empty}>Koi chat nahi hai abhi</Text>
            <Text style={styles.emptySub}>Naya chat shuru karne ke liye neeche button dabao</Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.sessionItem}
            activeOpacity={0.7}
            onPress={() =>
              navigation.navigate('Chat', {
                sessionId: item.id,
                title: item.title,
              })
            }
          >
            <View style={styles.sessionAvatar}>
              <Text style={styles.sessionAvatarText}>
                {(item.title || 'C').charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sessionTitle} numberOfLines={1}>
                {item.title || 'Untitled chat'}
              </Text>
            </View>
            {item.updatedAt ? (
              <Text style={styles.sessionTime}>{timeAgo(item.updatedAt)}</Text>
            ) : null}
          </TouchableOpacity>
        )}
      />

      <TouchableOpacity
        style={[styles.fab, creating && { opacity: 0.7 }]}
        onPress={handleNewChat}
        disabled={creating}
        activeOpacity={0.85}
      >
        {creating ? (
          <ActivityIndicator color="#000" />
        ) : (
          <Text style={styles.fabText}>+  New Chat</Text>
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
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 64,
    paddingBottom: 20,
  },
  headerTitle: { fontSize: 26, fontWeight: '700', color: '#fff' },
  headerSubtitle: { fontSize: 12, color: '#666', marginTop: 2 },
  logout: { color: '#888', fontSize: 14, paddingTop: 6 },
  sessionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#16161c',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },
  sessionAvatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#25252e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionAvatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  sessionTitle: { color: '#fff', fontSize: 15, fontWeight: '500' },
  sessionTime: { color: '#666', fontSize: 12 },
  emptyWrap: { alignItems: 'center', marginTop: -60 },
  emptyEmoji: { fontSize: 40, marginBottom: 12 },
  empty: { color: '#ccc', fontSize: 16, fontWeight: '600' },
  emptySub: { color: '#666', fontSize: 13, marginTop: 6 },
  fab: {
    position: 'absolute',
    bottom: 30,
    alignSelf: 'center',
    backgroundColor: '#fff',
    paddingHorizontal: 26,
    paddingVertical: 15,
    borderRadius: 30,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  fabText: { color: '#000', fontWeight: '700', fontSize: 15 },
});
