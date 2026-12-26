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
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listFacts, addFact, deleteFact, refreshMemoryConsolidation, MemoryFact } from '../lib/api';
import { getCached, setCache, clearCache, clearCachePrefix } from '../lib/cache';

const CATEGORIES = [
  { key: 'all', label: 'All Memory', icon: '⚡' },
  { key: 'main', label: 'Core Facts & DSA', icon: '🧠' },
  { key: 'habits', label: 'Habits & Bio', icon: '🎯' },
  { key: 'builder', label: 'Architecture', icon: '🛠️' },
  { key: 'hackathons', label: 'Hackathons', icon: '🏆' },
  { key: 'stalker', label: 'Radar Targets', icon: '🕵️' },
];

export default function MemoryScreen() {
  const insets = useSafeAreaInsets();
  const [facts, setFacts] = useState<MemoryFact[]>([]);
  const [activeCategory, setActiveCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [newText, setNewText] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [consolidating, setConsolidating] = useState(false);

  const loadFacts = useCallback(async (forceRefresh = false) => {
    try {
      const MEM_TTL = 5 * 60 * 1000;
      if (!forceRefresh) {
        const cached = getCached<MemoryFact[]>('memory_facts', MEM_TTL);
        if (cached) {
          setFacts(cached);
          setLoading(false);
          setRefreshing(false);
          return;
        }
      }
      const data = await listFacts();
      setCache('memory_facts', data);
      setFacts(data);
    } catch (e) {
      console.error('[MemoryScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFacts();
    }, [loadFacts])
  );

  async function handleConsolidateNow() {
    if (consolidating) return;
    setConsolidating(true);
    try {
      const res = await refreshMemoryConsolidation();
      clearCachePrefix('memory_facts');
      clearCache('hq_summary');
      await loadFacts(true);
      Alert.alert(
        '🧠 Memory Consolidated',
        res.extractedFacts > 0
          ? `Extracted ${res.extractedFacts} new milestones from recent chats!`
          : 'Memory is up to date with your latest chats!'
      );
    } catch (e: any) {
      Alert.alert('Consolidation Failed', e.message || 'Could not consolidate memory');
    } finally {
      setConsolidating(false);
    }
  }

  async function handleAddPoint() {
    const text = newText.trim();
    if (!text || adding) return;
    setAdding(true);
    try {
      const cat = activeCategory === 'all' ? 'main' : activeCategory;
      await addFact(text, cat);
      clearCachePrefix('memory_facts');
      clearCache('hq_summary');
      setNewText('');
      await loadFacts(true);
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not add point');
    } finally {
      setAdding(false);
    }
  }

  function confirmDelete(id: string) {
    Alert.alert('Purge Point', 'Permanently remove this memory fact?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFact(id);
            setFacts((prev) => prev.filter((f) => f.id !== id));
            clearCachePrefix('memory_facts');
            clearCache('hq_summary');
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
      {/* 1. Category Tabs Scroll */}
      <View style={styles.catTabsWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catScroll}>
          {CATEGORIES.map((c) => {
            const isSelected = activeCategory === c.key;
            return (
              <TouchableOpacity
                key={c.key}
                style={[styles.catTab, isSelected && styles.catTabActive]}
                onPress={() => setActiveCategory(c.key)}
                activeOpacity={0.75}
              >
                <Text style={styles.catIcon}>{c.icon}</Text>
                <Text style={[styles.catText, isSelected && styles.catTextActive]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* 1.5 Nightly 4-6 AM Brain Consolidation Info & Trigger */}
      <View style={styles.syncBanner}>
        <View style={styles.syncBannerLeft}>
          <Text style={styles.syncBannerTitle}>⚡ 4 AM - 6 AM Brain Sync</Text>
          <Text style={styles.syncBannerSub}>Daily DSA & project milestones auto-consolidated overnight</Text>
        </View>
        <TouchableOpacity
          style={[styles.syncBtn, consolidating && { opacity: 0.6 }]}
          onPress={handleConsolidateNow}
          disabled={consolidating}
          activeOpacity={0.8}
        >
          {consolidating ? (
            <ActivityIndicator size="small" color="#38bdf8" />
          ) : (
            <Text style={styles.syncBtnText}>🔄 Sync Now</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 2. Add New Fact Box */}
      <View style={styles.addCard}>
        <TextInput
          style={styles.addInput}
          placeholder="Add a new developer fact, habit or note..."
          placeholderTextColor="#475569"
          value={newText}
          onChangeText={setNewText}
        />
        <TouchableOpacity
          style={[styles.addBtn, adding && { opacity: 0.7 }]}
          onPress={handleAddPoint}
          disabled={adding || !newText.trim()}
          activeOpacity={0.8}
        >
          {adding ? (
            <ActivityIndicator color="#040508" size="small" />
          ) : (
            <Text style={styles.addBtnText}>＋ Add Fact</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* 3. Search Bar */}
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          placeholder="🔍 Search memory points..."
          placeholderTextColor="#475569"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* 4. Facts List */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#00f2fe" />
        </View>
      ) : (
        <FlatList
          data={filteredFacts}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadFacts(true);
              }}
              tintColor="#00f2fe"
              colors={['#00f2fe']}
            />
          }
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: insets.bottom + 40 },
          ]}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.emptyEmoji}>🧠</Text>
              <Text style={styles.emptyTitle}>No Memory Points in Category</Text>
              <Text style={styles.emptySub}>Add high-yield developer habits or tell Bob in chat to remember.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.factCard}>
              <View style={styles.factTop}>
                <View style={styles.badgesRow}>
                  <View style={styles.catBadge}>
                    <Text style={styles.catBadgeText}>
                      {(item.category || 'CORE').toUpperCase()}
                    </Text>
                  </View>
                  {item.sourceTitle ? (
                    <View style={styles.sourceBadge}>
                      <Text style={styles.sourceBadgeText} numberOfLines={1}>
                        {item.sourceTitle}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={() => confirmDelete(item.id)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.deleteBtnText}>✕</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.factText}>{item.text}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  catTabsWrap: {
    paddingVertical: 10,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
  },
  catScroll: { paddingHorizontal: 16, gap: 8 },
  catTab: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d111b',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 6,
  },
  catTabActive: {
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    borderColor: '#00f2fe',
  },
  catIcon: { fontSize: 13 },
  catText: { color: '#64748b', fontSize: 12, fontWeight: '700' },
  catTextActive: { color: '#00f2fe' },
  addCard: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
  },
  addInput: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  addBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnText: { color: '#040508', fontWeight: '800', fontSize: 12 },
  searchWrap: { paddingHorizontal: 16, paddingVertical: 10 },
  searchInput: {
    backgroundColor: '#0d111b',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  listContent: { paddingHorizontal: 16, gap: 10 },
  factCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  factTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: 8,
  },
  catBadge: {
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  catBadgeText: { color: '#38bdf8', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  sourceBadge: {
    backgroundColor: '#131826',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    maxWidth: 160,
  },
  sourceBadgeText: { color: '#94a3b8', fontSize: 9, fontWeight: '600' },
  deleteBtnText: { color: '#475569', fontSize: 14, fontWeight: '700' },
  factText: { color: '#e2e8f0', fontSize: 13, lineHeight: 18 },
  emptyWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0a101d',
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
  },
  syncBannerLeft: { flex: 1, marginRight: 10 },
  syncBannerTitle: { color: '#38bdf8', fontSize: 12, fontWeight: '800' },
  syncBannerSub: { color: '#94a3b8', fontSize: 10, marginTop: 2 },
  syncBtn: {
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#38bdf8',
  },
  syncBtnText: { color: '#38bdf8', fontSize: 11, fontWeight: '700' },
});
