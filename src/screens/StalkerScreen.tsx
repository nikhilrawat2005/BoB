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
import { listStalkerProfiles, addStalkerProfile, deleteStalkerProfile, StalkerProfile } from '../lib/api';

export default function StalkerScreen() {
  const insets = useSafeAreaInsets();
  const [profiles, setProfiles] = useState<StalkerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [link, setLink] = useState('');

  const loadData = useCallback(async () => {
    try {
      const data = await listStalkerProfiles();
      setProfiles(data);
    } catch (e) {
      console.error('[StalkerScreen] Load error:', e);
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
    if (!name.trim()) {
      Alert.alert('Required', 'Please enter the target person name.');
      return;
    }
    setAdding(true);
    try {
      await addStalkerProfile(name.trim(), link.trim());
      setName('');
      setLink('');
      setShowAdd(false);
      await loadData();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add profile');
    } finally {
      setAdding(false);
    }
  }

  function confirmDelete(id: string, personName: string) {
    Alert.alert('Delete Profile', `Remove intelligence report for "${personName}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteStalkerProfile(id);
            setProfiles((prev) => prev.filter((p) => p.id !== id));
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

  return (
    <View style={styles.container}>
      <View style={styles.actionHeader}>
        <Text style={styles.sectionTitle}>🕵️ Target Intelligence</Text>
        <TouchableOpacity
          style={styles.addToggleBtn}
          onPress={() => setShowAdd(!showAdd)}
        >
          <Text style={styles.addToggleBtnText}>{showAdd ? '✕ Close' : '＋ Add Person'}</Text>
        </TouchableOpacity>
      </View>

      {showAdd && (
        <View style={styles.addForm}>
          <TextInput
            style={styles.formInput}
            placeholder="Person Name (e.g. Sam Altman, Tech Lead)"
            placeholderTextColor="#666"
            value={name}
            onChangeText={setName}
          />
          <TextInput
            style={styles.formInput}
            placeholder="LinkedIn / GitHub / Website URL"
            placeholderTextColor="#666"
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={[styles.submitBtn, adding && { opacity: 0.6 }]}
            onPress={handleAdd}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator size="small" color="#000" />
            ) : (
              <Text style={styles.submitBtnText}>Start Intelligence Deep-Dive</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={profiles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingTop: 16,
          paddingBottom: insets.bottom + 40,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>🕵️</Text>
            <Text style={styles.emptyTitle}>No profiles researched yet</Text>
            <Text style={styles.emptySub}>
              Add any person or LinkedIn profile URL above for Bob to deep-dive and analyze.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={styles.avatarCircle}>
                <Text style={styles.avatarLetter}>
                  {item.name.charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardName}>{item.name}</Text>
                {item.headline ? (
                  <Text style={styles.cardHeadline} numberOfLines={2}>
                    {item.headline}
                  </Text>
                ) : null}
              </View>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => confirmDelete(item.id, item.name)}
              >
                <Text style={styles.deleteBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            {item.profileData?.summary && item.profileData.summary.length > 0 ? (
              <View style={styles.summaryBox}>
                {item.profileData.summary.slice(0, 3).map((pt, i) => (
                  <Text key={i} style={styles.summaryItem}>
                    • {pt}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={styles.cardFooter}>
              <View style={styles.statusPill}>
                <Text style={styles.statusText}>{item.status.toUpperCase()}</Text>
              </View>
              {item.link ? (
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={() => Linking.openURL(item.link || '')}
                >
                  <Text style={styles.linkBtnText}>Profile Link ↗</Text>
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
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#242434',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 18, fontWeight: '700' },
  cardName: { color: '#fff', fontSize: 16, fontWeight: '700' },
  cardHeadline: { color: '#888', fontSize: 12, marginTop: 2 },
  summaryBox: {
    backgroundColor: '#0e0e14',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    gap: 4,
  },
  summaryItem: { color: '#bbb', fontSize: 12, lineHeight: 16 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statusPill: {
    backgroundColor: 'rgba(168, 85, 247, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: { color: '#c084fc', fontSize: 10, fontWeight: '700' },
  linkBtn: { padding: 4 },
  linkBtnText: { color: '#3b82f6', fontSize: 12, fontWeight: '600' },
  deleteBtn: { padding: 6 },
  deleteBtnText: { color: '#666', fontSize: 16, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', marginTop: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptySub: { color: '#777', fontSize: 13, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 },
});
