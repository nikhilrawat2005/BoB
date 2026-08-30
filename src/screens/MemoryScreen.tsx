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
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listFacts, addFact, deleteFact, MemoryFact } from '../lib/api';

const CATEGORIES = [
  { key: 'all', label: 'All Points', icon: '📦' },
  { key: 'habits', label: 'Habits & Preferences', icon: '🎯' },
  { key: 'main', label: 'Main Memory', icon: '🧠' },
  { key: 'builder', label: 'Builder', icon: '🛠️' },
  { key: 'hackathons', label: 'Hackathons', icon: '🏆' },
  { key: 'stalker', label: 'Stalker', icon: '🕵️' },
];

export default function MemoryScreen() {
  const insets = useSafeAreaInsets();
  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [activeCategory, setActiveCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [newText, setNewText] = useState('');
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const loadFacts = useCallback(async () => {
    try {
      const data = await listFacts();
      setFacts(data);
    } catch (e) {
      console.error('[MemoryScreen] Load error:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFacts();
    }, [loadFacts])
  );

  async function handleAddPoint() {
    const text = newText.trim();
    if (!text || adding) return;
    setAdding(true);
    try {
      const cat = activeCategory === 'all' ? 'main' : activeCategory;
      await addFact(text, cat);
      setNewText('');
      await loadFacts();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add point');
    } finally {
      setAdding(false);
    }
  }

  function confirmDelete(id: string) {
    Alert.alert('Delete Point', 'Are you sure you want to delete this memory point?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFact(id);
            setFacts((prev) => prev.filter((f) => f.id !== id));
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Could not delete point');
          }
        },
      },
    ]);
  }

  const filteredFacts = facts.filter((f) => {
    const matchesCat =
      activeCategory === 'all' ? true : (f.category || 'main') === activeCategory;
    const matchesSearch =
      !search.trim() || f.text.toLowerCase().includes(search.toLowerCase());
    return matchesCat && matchesSearch;
  });

  return (
    <View
      style={[
        styles.container,
        { paddingLeft: insets.left, paddingRight: insets.right },
      ]}
    >
      {/* Category Pills Slider */}
      <View style={styles.catScrollWrap}>
        <FlatList
          horizontal
          data={CATEGORIES}
          keyExtractor={(item) => item.key}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
          renderItem={({ item }) => {
            const active = activeCategory === item.key;
            return (
              <TouchableOpacity
                style={[styles.catPill, active && styles.catPillActive]}
                onPress={() => setActiveCategory(item.key)}
              >
                <Text style={styles.catPillIcon}>{item.icon}</Text>
                <Text style={[styles.catPillText, active && styles.catPillTextActive]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          }}
        />
      </View>

      {/* Add New Point Bar */}
      <View style={styles.addRow}>
        <TextInput
          style={styles.addInput}
          placeholder="Add a new point to this card..."
          placeholderTextColor="#666"
          value={newText}
          onChangeText={setNewText}
        />
        <TouchableOpacity
          style={[styles.addBtn, (!newText.trim() || adding) && { opacity: 0.5 }]}
          onPress={handleAddPoint}
          disabled={!newText.trim() || adding}
        >
          {adding ? (
            <ActivityIndicator size="small" color="#000" />
          ) : (
            <Text style={styles.addBtnText}>＋ Add</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Search Input */}
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          placeholder="🔍 Search memory points..."
          placeholderTextColor="#666"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* Facts List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      ) : (
        <FlatList
          data={filteredFacts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 30 }}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyEmoji}>🧠</Text>
              <Text style={styles.emptyTitle}>No points found</Text>
              <Text style={styles.emptySub}>
                Add key facts, habits or preferences above to teach Bob.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.factCard}>
              <View style={styles.factBody}>
                <Text style={styles.factText}>{item.text}</Text>
                {item.sourceTitle ? (
                  <Text style={styles.factMeta}>🏷️ {item.sourceTitle}</Text>
                ) : null}
              </View>
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => confirmDelete(item.id)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.deleteBtnText}>✕</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  catScrollWrap: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#181822' },
  catPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#15151e',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6,
    borderWidth: 1,
    borderColor: '#242432',
  },
  catPillActive: { backgroundColor: '#2a2a3c', borderColor: '#4a4a62' },
  catPillIcon: { fontSize: 14 },
  catPillText: { color: '#888', fontSize: 13, fontWeight: '500' },
  catPillTextActive: { color: '#fff', fontWeight: '700' },
  addRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  addInput: {
    flex: 1,
    backgroundColor: '#14141c',
    color: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#222230',
  },
  addBtn: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addBtnText: { color: '#000', fontWeight: '700', fontSize: 13 },
  searchWrap: { paddingHorizontal: 16, paddingVertical: 10 },
  searchInput: {
    backgroundColor: '#101016',
    color: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e1e28',
  },
  factCard: {
    flexDirection: 'row',
    backgroundColor: '#15151e',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  factBody: { flex: 1 },
  factText: { color: '#eee', fontSize: 14, lineHeight: 20 },
  factMeta: { color: '#777', fontSize: 11, marginTop: 4 },
  deleteBtn: { padding: 6 },
  deleteBtnText: { color: '#666', fontSize: 15, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', marginTop: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptySub: { color: '#777', fontSize: 13, textAlign: 'center', marginTop: 4 },
});
