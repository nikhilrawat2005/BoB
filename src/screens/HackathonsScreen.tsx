import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listHackathons, addHackathon, deleteHackathon, HackathonItem } from '../lib/api';

export default function HackathonsScreen() {
  const insets = useSafeAreaInsets();
  const [hackathons, setHackathons] = useState<HackathonItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');
  const [prize, setPrize] = useState('');

  const loadData = useCallback(async () => {
    try {
      const data = await listHackathons();
      setHackathons(data);
    } catch (e) {
      console.error('[HackathonsScreen] Load error:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  async function handleAdd() {
    if (!title.trim()) {
      Alert.alert('Required', 'Please enter a hackathon name.');
      return;
    }
    setAdding(true);
    try {
      await addHackathon({
        title: title.trim(),
        link: link.trim() || undefined,
        prize: prize.trim() || undefined,
        status: 'active',
        tracking: true,
      });
      setTitle('');
      setLink('');
      setPrize('');
      setShowAdd(false);
      await loadData();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add hackathon');
    } finally {
      setAdding(false);
    }
  }

  function confirmDelete(id: string, name: string) {
    Alert.alert('Remove Hackathon', `Remove "${name}" from tracking?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteHackathon(id);
            setHackathons((prev) => prev.filter((h) => h.id !== id));
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to delete');
          }
        },
      },
    ]);
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
      </View>
    );
  }

  const activeCount = hackathons.filter((h) => h.status !== 'ended').length;

  return (
    <View style={[styles.container, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      {/* 1. Header Summary */}
      <View style={styles.statsBar}>
        <View style={styles.statPill}>
          <Text style={styles.statLbl}>ACTIVE TRACKING</Text>
          <Text style={[styles.statVal, { color: '#00f2fe' }]}>{activeCount}</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statLbl}>TOTAL EVENTS</Text>
          <Text style={[styles.statVal, { color: '#facc15' }]}>{hackathons.length}</Text>
        </View>
        <TouchableOpacity
          style={styles.addTriggerBtn}
          onPress={() => setShowAdd(!showAdd)}
          activeOpacity={0.8}
        >
          <Text style={styles.addTriggerText}>{showAdd ? '✕ Close' : '＋ Track Event'}</Text>
        </TouchableOpacity>
      </View>

      {/* 2. Add Drawer Form */}
      {showAdd && (
        <View style={styles.addFormCard}>
          <Text style={styles.addFormTitle}>Track New Hackathon</Text>
          <TextInput
            style={styles.input}
            placeholder="Hackathon Name (e.g. ETHGlobal Bangkok)"
            placeholderTextColor="#475569"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={styles.input}
            placeholder="Portal Link (https://...)"
            placeholderTextColor="#475569"
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
            keyboardType="url"
          />
          <TextInput
            style={styles.input}
            placeholder="Prize Pool (e.g. $100,000 USD)"
            placeholderTextColor="#475569"
            value={prize}
            onChangeText={setPrize}
          />
          <TouchableOpacity
            style={[styles.submitBtn, adding && { opacity: 0.7 }]}
            onPress={handleAdd}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator color="#040508" size="small" />
            ) : (
              <Text style={styles.submitBtnText}>Initialize Tracker 🚀</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* 3. Hackathons List */}
      <FlatList
        data={hackathons}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>🏆</Text>
            <Text style={styles.emptyTitle}>No Hackathons Tracked</Text>
            <Text style={styles.emptySub}>Tap "+ Track Event" to track hackathons & prizes.</Text>
          </View>
        }
        renderItem={({ item }) => {
          const isActive = item.status !== 'ended';
          return (
            <View style={styles.hackCard}>
              <View style={styles.hackHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.hackTitle} numberOfLines={1}>{item.title}</Text>
                  {item.prize ? (
                    <Text style={styles.hackPrize}>💰 {item.prize}</Text>
                  ) : null}
                </View>
                <View style={[styles.statusBadge, { backgroundColor: isActive ? 'rgba(0, 242, 254, 0.1)' : 'rgba(100, 116, 139, 0.1)' }]}>
                  <Text style={[styles.statusBadgeText, { color: isActive ? '#00f2fe' : '#64748b' }]}>
                    {isActive ? 'ACTIVE' : 'ENDED'}
                  </Text>
                </View>
              </View>

              <View style={styles.hackFooter}>
                {item.link ? (
                  <TouchableOpacity
                    style={styles.linkBtn}
                    onPress={() => Linking.openURL(item.link!)}
                  >
                    <Text style={styles.linkBtnText}>Open Portal ↗</Text>
                  </TouchableOpacity>
                ) : <View />}
                <TouchableOpacity
                  onPress={() => confirmDelete(item.id, item.title)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.deleteText}>Remove</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  statsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
    gap: 10,
  },
  statPill: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  statLbl: { fontSize: 9, color: '#64748b', fontWeight: '800', letterSpacing: 0.5 },
  statVal: { fontSize: 16, fontWeight: '900', marginTop: 2 },
  addTriggerBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  addTriggerText: { color: '#040508', fontSize: 12, fontWeight: '800' },
  addFormCard: {
    backgroundColor: '#0d111b',
    margin: 16,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.25)',
    gap: 10,
  },
  addFormTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 2 },
  input: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  submitBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  submitBtnText: { color: '#040508', fontWeight: '800', fontSize: 13 },
  listContent: { padding: 16, gap: 10 },
  hackCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  hackHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  hackTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc' },
  hackPrize: { fontSize: 12, color: '#facc15', fontWeight: '700', marginTop: 3 },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  hackFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#131826',
    paddingTop: 10,
  },
  linkBtn: {
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  linkBtnText: { color: '#00f2fe', fontSize: 11, fontWeight: '700' },
  deleteText: { color: '#f43f5e', fontSize: 11, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
});
