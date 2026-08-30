import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Switch,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listRoutines, toggleRoutine, createRoutine, deleteRoutine, RoutineItem } from '../lib/api';

export default function RoutinesScreen() {
  const insets = useSafeAreaInsets();
  const [routines, setRoutines] = useState<RoutineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [intervalHours, setIntervalHours] = useState('24');
  const [adding, setAdding] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const data = await listRoutines();
      setRoutines(data);
    } catch (e) {
      console.error('[RoutinesScreen] Load error:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  async function handleToggle(id: string, currentVal: boolean) {
    try {
      await toggleRoutine(id, !currentVal);
      setRoutines((prev) =>
        prev.map((r) => (r.id === id ? { ...r, active: !currentVal } : r))
      );
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to toggle routine');
    }
  }

  async function handleAdd() {
    if (!title.trim() || !prompt.trim()) {
      Alert.alert('Required', 'Please enter a title and prompt for the routine.');
      return;
    }
    setAdding(true);
    try {
      await createRoutine({
        title: title.trim(),
        prompt: prompt.trim(),
        intervalHours: parseInt(intervalHours, 10) || 24,
      });
      setTitle('');
      setPrompt('');
      setShowAdd(false);
      await loadData();
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Could not create routine');
    } finally {
      setAdding(false);
    }
  }

  function confirmDelete(id: string, name: string) {
    Alert.alert('Purge Routine', `Delete recurring routine "${name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteRoutine(id);
            setRoutines((prev) => prev.filter((r) => r.id !== id));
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

  const activeCount = routines.filter((r) => r.active).length;

  return (
    <View style={[styles.container, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      {/* 1. Header Actions */}
      <View style={styles.actionHeader}>
        <View>
          <Text style={styles.sectionTitle}>⏰ Autonomous Automation</Text>
          <Text style={styles.sectionSub}>{activeCount} cron routines active</Text>
        </View>
        <TouchableOpacity
          style={styles.addToggleBtn}
          onPress={() => setShowAdd(!showAdd)}
          activeOpacity={0.8}
        >
          <Text style={styles.addToggleBtnText}>{showAdd ? '✕ Close' : '＋ New Cron'}</Text>
        </TouchableOpacity>
      </View>

      {/* 2. Add Routine Form */}
      {showAdd && (
        <View style={styles.addCard}>
          <Text style={styles.addCardTitle}>Configure Autonomous Routine</Text>
          <TextInput
            style={styles.input}
            placeholder="Routine Title (e.g. Daily SEO Summary)"
            placeholderTextColor="#475569"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={[styles.input, { height: 70, textAlignVertical: 'top' }]}
            placeholder="AI Prompt to execute automatically on schedule..."
            placeholderTextColor="#475569"
            value={prompt}
            onChangeText={setPrompt}
            multiline
          />
          <View style={styles.intervalRow}>
            <Text style={styles.intervalLabel}>INTERVAL (HOURS):</Text>
            <TextInput
              style={styles.intervalInput}
              value={intervalHours}
              onChangeText={setIntervalHours}
              keyboardType="number-pad"
            />
          </View>
          <TouchableOpacity
            style={[styles.submitBtn, adding && { opacity: 0.7 }]}
            onPress={handleAdd}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator color="#040508" size="small" />
            ) : (
              <Text style={styles.submitBtnText}>Schedule Routine ⚡</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* 3. Routines List */}
      <FlatList
        data={routines}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>⏰</Text>
            <Text style={styles.emptyTitle}>No Routines Configured</Text>
            <Text style={styles.emptySub}>Tap "+ New Cron" to automate recurring tasks.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.routineCard}>
            <View style={styles.routineHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.routineTitle}>{item.title}</Text>
                <Text style={styles.intervalText}>🔄 Runs every {item.intervalHours || 24} hours</Text>
              </View>
              <Switch
                value={item.active}
                onValueChange={() => handleToggle(item.id, !!item.active)}
                trackColor={{ false: '#1e293b', true: 'rgba(0, 242, 254, 0.4)' }}
                thumbColor={item.active ? '#00f2fe' : '#64748b'}
              />
            </View>

            <View style={styles.promptBox}>
              <Text style={styles.promptText} numberOfLines={2}>
                "{item.prompt}"
              </Text>
            </View>

            <View style={styles.routineFooter}>
              <Text style={[styles.statusText, { color: item.active ? '#10b981' : '#64748b' }]}>
                {item.active ? '🟢 ACTIVE AUTOMATION' : '⚪ PAUSED'}
              </Text>
              <TouchableOpacity
                onPress={() => confirmDelete(item.id, item.title)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.deleteText}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  actionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#080a10',
    borderBottomWidth: 1,
    borderBottomColor: '#131826',
  },
  sectionTitle: { fontSize: 16, fontWeight: '900', color: '#f8fafc' },
  sectionSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  addToggleBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  addToggleBtnText: { color: '#040508', fontSize: 12, fontWeight: '800' },
  addCard: {
    backgroundColor: '#0d111b',
    margin: 16,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.25)',
    gap: 10,
  },
  addCardTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc', marginBottom: 2 },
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
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  intervalLabel: { fontSize: 10, color: '#94a3b8', fontWeight: '800' },
  intervalInput: {
    backgroundColor: '#080a10',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    color: '#00f2fe',
    fontWeight: '800',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
    width: 60,
    textAlign: 'center',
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
  routineCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  routineHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  routineTitle: { fontSize: 15, fontWeight: '800', color: '#f8fafc' },
  intervalText: { fontSize: 11, color: '#38bdf8', marginTop: 2, fontWeight: '600' },
  promptBox: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 10,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: '#131826',
  },
  promptText: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },
  routineFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  deleteText: { color: '#f43f5e', fontSize: 11, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
});
