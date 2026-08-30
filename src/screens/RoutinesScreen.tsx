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
    Alert.alert('Delete Routine', `Delete routine "${name}"?`, [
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
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.actionHeader}>
        <Text style={styles.sectionTitle}>⏰ Self-Prompting Routines</Text>
        <TouchableOpacity
          style={styles.addToggleBtn}
          onPress={() => setShowAdd(!showAdd)}
        >
          <Text style={styles.addToggleBtnText}>{showAdd ? '✕ Close' : '＋ Add Routine'}</Text>
        </TouchableOpacity>
      </View>

      {showAdd && (
        <View style={styles.addForm}>
          <TextInput
            style={styles.formInput}
            placeholder="Routine Title (e.g. Daily Tech News Summary)"
            placeholderTextColor="#666"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={[styles.formInput, { height: 70 }]}
            placeholder="Bob prompt (e.g. Check top AI news and summarize in 3 bullets)"
            placeholderTextColor="#666"
            value={prompt}
            onChangeText={setPrompt}
            multiline
          />
          <TextInput
            style={styles.formInput}
            placeholder="Interval Hours (default 24)"
            placeholderTextColor="#666"
            value={intervalHours}
            onChangeText={setIntervalHours}
            keyboardType="number-pad"
          />
          <TouchableOpacity
            style={[styles.submitBtn, adding && { opacity: 0.6 }]}
            onPress={handleAdd}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator size="small" color="#000" />
            ) : (
              <Text style={styles.submitBtnText}>Create Routine</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={routines}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingTop: 16,
          paddingBottom: insets.bottom + 40,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>⏰</Text>
            <Text style={styles.emptyTitle}>No active routines</Text>
            <Text style={styles.emptySub}>
              Create recurring self-prompts so Bob automatically analyzes tasks and reminds you.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <Text style={styles.cardInterval}>
                  Every {item.intervalHours || 24} hours • {item.workspace || 'Chat'}
                </Text>
              </View>
              <Switch
                value={item.active}
                onValueChange={() => handleToggle(item.id, item.active)}
                trackColor={{ false: '#333', true: '#22c55e' }}
                thumbColor="#fff"
              />
            </View>

            {item.prompt ? (
              <Text style={styles.cardPrompt} numberOfLines={2}>
                "{item.prompt}"
              </Text>
            ) : null}

            <View style={styles.cardBottom}>
              <Text style={styles.cardTime}>
                {item.nextRunAt
                  ? `Next: ${new Date(item.nextRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : 'Pending next run'}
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
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#fff', fontSize: 15, fontWeight: '700' },
  cardInterval: { color: '#888', fontSize: 12, marginTop: 2 },
  cardPrompt: { color: '#aaa', fontSize: 12, fontStyle: 'italic', marginVertical: 10 },
  cardBottom: {
    borderTopWidth: 1,
    borderTopColor: '#1c1c28',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTime: { color: '#666', fontSize: 11 },
  deleteText: { color: '#ff6b6b', fontSize: 12, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', marginTop: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptySub: { color: '#777', fontSize: 13, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 },
});
