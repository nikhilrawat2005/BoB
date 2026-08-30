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

export default function HackathonsScreen({ navigation }: any) {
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
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  const activeCount = hackathons.filter((h) => h.status !== 'ended').length;
  const partCount = hackathons.filter((h) => h.participating).length;

  return (
    <View style={styles.container}>
      {/* Top Stats Banner */}
      <View style={styles.statsRow}>
        <View style={styles.statBox}>
          <Text style={styles.statNumber}>{hackathons.length}</Text>
          <Text style={styles.statLabel}>Total Tracked</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statNumber, { color: '#eab308' }]}>{activeCount}</Text>
          <Text style={styles.statLabel}>Active</Text>
        </View>
        <View style={styles.statBox}>
          <Text style={[styles.statNumber, { color: '#4ade80' }]}>{partCount}</Text>
          <Text style={styles.statLabel}>Participating</Text>
        </View>
      </View>

      {/* Add Button & Form */}
      <View style={styles.actionHeader}>
        <Text style={styles.sectionTitle}>🏆 Active Hackathons</Text>
        <TouchableOpacity
          style={styles.addToggleBtn}
          onPress={() => setShowAdd(!showAdd)}
        >
          <Text style={styles.addToggleBtnText}>{showAdd ? '✕ Close' : '＋ Add Hackathon'}</Text>
        </TouchableOpacity>
      </View>

      {showAdd && (
        <View style={styles.addForm}>
          <TextInput
            style={styles.formInput}
            placeholder="Hackathon Name (e.g. Smart India Hackathon)"
            placeholderTextColor="#666"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={styles.formInput}
            placeholder="Link / URL (e.g. https://devpost.com/...)"
            placeholderTextColor="#666"
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
          />
          <TextInput
            style={styles.formInput}
            placeholder="Prize Pool (optional, e.g. $10,000 / ₹1 Lakh)"
            placeholderTextColor="#666"
            value={prize}
            onChangeText={setPrize}
          />
          <TouchableOpacity
            style={[styles.submitBtn, adding && { opacity: 0.6 }]}
            onPress={handleAdd}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator size="small" color="#000" />
            ) : (
              <Text style={styles.submitBtnText}>Save Hackathon</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* Hackathons List */}
      <FlatList
        data={hackathons}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingTop: 16,
          paddingBottom: insets.bottom + 40,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>🏆</Text>
            <Text style={styles.emptyTitle}>No hackathons added yet</Text>
            <Text style={styles.emptySub}>
              Track SIH, Devpost or Unstop hackathons to get dedicated planning and AI problem breakdowns.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                {item.prize ? (
                  <Text style={styles.cardPrize}>💰 Prize: {item.prize}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => confirmDelete(item.id, item.title)}
              >
                <Text style={styles.deleteBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            {item.description ? (
              <Text style={styles.cardDesc} numberOfLines={3}>
                {item.description}
              </Text>
            ) : null}

            <View style={styles.cardBottom}>
              <View style={styles.statusPill}>
                <Text style={styles.statusText}>{item.status.toUpperCase()}</Text>
              </View>
              {item.link ? (
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={() => Linking.openURL(item.link || '')}
                >
                  <Text style={styles.linkBtnText}>Open Link ↗</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  statsRow: {
    flexDirection: 'row',
    padding: 16,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#181822',
  },
  statBox: {
    flex: 1,
    backgroundColor: '#15151e',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#242432',
  },
  statNumber: { fontSize: 20, fontWeight: '700', color: '#fff', marginBottom: 2 },
  statLabel: { fontSize: 11, color: '#888', fontWeight: '500' },
  actionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  addToggleBtn: {
    backgroundColor: '#20202c',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  addToggleBtnText: { color: '#eee', fontSize: 12, fontWeight: '600' },
  addForm: {
    marginHorizontal: 16,
    backgroundColor: '#161622',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    gap: 8,
    borderWidth: 1,
    borderColor: '#262638',
  },
  formInput: {
    backgroundColor: '#0e0e14',
    color: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#222230',
  },
  submitBtn: {
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  submitBtnText: { color: '#000', fontWeight: '700', fontSize: 13 },
  card: {
    backgroundColor: '#14141c',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  cardTitle: { color: '#fff', fontSize: 16, fontWeight: '700', marginBottom: 4 },
  cardPrize: { color: '#eab308', fontSize: 13, fontWeight: '600', marginBottom: 8 },
  cardDesc: { color: '#888', fontSize: 12, lineHeight: 17, marginBottom: 12 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusPill: {
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: { color: '#eab308', fontSize: 10, fontWeight: '700' },
  linkBtn: { padding: 4 },
  linkBtnText: { color: '#3b82f6', fontSize: 12, fontWeight: '600' },
  deleteBtn: { padding: 6 },
  deleteBtnText: { color: '#666', fontSize: 16, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', marginTop: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptySub: { color: '#777', fontSize: 13, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 },
});
