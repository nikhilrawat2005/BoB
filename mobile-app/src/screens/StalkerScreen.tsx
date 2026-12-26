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

  function openExternalUrl(rawUrl?: string) {
    const target = (rawUrl || '').trim();
    if (!target) {
      Alert.alert('Invalid Link', 'No URL is available to open.');
      return;
    }
    Linking.openURL(target).catch(() => {
      Alert.alert('Unable to Open Link', `Could not open URL: ${target}`);
    });
  }

  function confirmDelete(id: string, personName: string) {
    Alert.alert('Purge Profile', `Remove intelligence report for "${personName}"?`, [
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
        <ActivityIndicator size="large" color="#00f2fe" />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      {/* 1. Header Actions */}
      <View style={styles.actionHeader}>
        <View>
          <Text style={styles.sectionTitle}>🕵️ Developer Profiles</Text>
          <Text style={styles.sectionSub}>{profiles.length} {profiles.length === 1 ? 'profile' : 'profiles'} tracked</Text>
        </View>
        <TouchableOpacity
          style={styles.addToggleBtn}
          onPress={() => setShowAdd(!showAdd)}
          activeOpacity={0.8}
        >
          <Text style={styles.addToggleBtnText}>{showAdd ? '✕ Close' : '＋ Add Person'}</Text>
        </TouchableOpacity>
      </View>

      {/* 2. Add Profile Form */}
      {showAdd && (
        <View style={styles.addCard}>
          <Text style={styles.addCardTitle}>Add Person</Text>
          <TextInput
            style={styles.input}
            placeholder="Name or Handle"
            placeholderTextColor="#475569"
            value={name}
            onChangeText={setName}
          />
          <TextInput
            style={styles.input}
            placeholder="GitHub / LinkedIn / X Profile URL"
            placeholderTextColor="#475569"
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
            keyboardType="url"
          />
          <TouchableOpacity
            style={[styles.submitBtn, adding && { opacity: 0.7 }]}
            onPress={handleAdd}
            disabled={adding}
          >
            {adding ? (
              <ActivityIndicator color="#040508" size="small" />
            ) : (
              <Text style={styles.submitBtnText}>Start Research 🚀</Text>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* 3. Profiles List */}
      <FlatList
        data={profiles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>🕵️</Text>
            <Text style={styles.emptyTitle}>No Dossiers Yet</Text>
            <Text style={styles.emptySub}>Tap "+ Add Person" with a name and their GitHub/LinkedIn/X link.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.profileCard}>
            <View style={styles.profileHeader}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {(item.name || 'T').charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.profileName} numberOfLines={1}>{item.name}</Text>
                <Text style={styles.profileStatus}>
                  {item.status === 'ready' ? '🟢 DOSSIER READY' : '🟡 SCANNING TARGET'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => confirmDelete(item.id, item.name)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.deleteText}>✕</Text>
              </TouchableOpacity>
            </View>

            {item.headline || item.profileData?.headline ? (
              <View style={styles.summaryBox}>
                <Text style={styles.summaryText}>
                  {item.headline || item.profileData?.headline}
                </Text>
              </View>
            ) : null}

            {item.profileData?.summary?.length ? (
              <View style={{ marginTop: 8, gap: 4 }}>
                {item.profileData.summary.map((line, i) => (
                  <Text key={i} style={styles.bulletText}>• {line}</Text>
                ))}
              </View>
            ) : null}

            {item.profileData?.tech?.length ? (
              <View style={styles.chipRow}>
                {item.profileData.tech.map((t, i) => (
                  <View key={i} style={styles.chip}>
                    <Text style={styles.chipText}>{t}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {item.profileData?.experience?.length ? (
              <View style={styles.expBox}>
                <Text style={styles.expLabel}>EXPERIENCE</Text>
                {item.profileData.experience.map((exp: any, i: number) => (
                  <Text key={i} style={styles.expText} numberOfLines={2}>
                    ▸ {typeof exp === 'string' ? exp : exp.title || exp.role || JSON.stringify(exp)}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={styles.linksRow}>
              {item.link && item.link.trim() ? (
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={() => openExternalUrl(item.link)}
                >
                  <Text style={styles.linkBtnText}>Open Profile ↗</Text>
                </TouchableOpacity>
              ) : null}
              {item.profileData?.links?.filter((l) => Boolean(l && l.trim()) && l !== item.link).map((l, i) => (
                <TouchableOpacity
                  key={i}
                  style={styles.linkBtn}
                  onPress={() => openExternalUrl(l)}
                >
                  <Text style={styles.linkBtnText} numberOfLines={1}>
                    {l.replace(/^https?:\/\//, '').split('/')[0]} ↗
                  </Text>
                </TouchableOpacity>
              ))}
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
  submitBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  submitBtnText: { color: '#040508', fontWeight: '800', fontSize: 13 },
  listContent: { padding: 16, gap: 10 },
  profileCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(168, 85, 247, 0.15)',
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#131826',
    borderWidth: 1.5,
    borderColor: '#c084fc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#c084fc', fontWeight: '800', fontSize: 16 },
  profileName: { fontSize: 15, fontWeight: '800', color: '#f8fafc' },
  profileStatus: { fontSize: 9, color: '#00f2fe', fontWeight: '800', marginTop: 2, letterSpacing: 0.5 },
  deleteText: { color: '#475569', fontSize: 14, fontWeight: '700', padding: 4 },
  summaryBox: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#131826',
  },
  summaryText: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },
  bulletText: { color: '#94a3b8', fontSize: 12, lineHeight: 17 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: {
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0, 242, 254, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  chipText: { color: '#00f2fe', fontSize: 10, fontWeight: '700' },
  expBox: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#131826',
    gap: 4,
  },
  expLabel: { color: '#64748b', fontSize: 9, fontWeight: '800', letterSpacing: 0.5, marginBottom: 2 },
  expText: { color: '#cbd5e1', fontSize: 12, lineHeight: 17 },
  linksRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  linkBtn: {
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    alignSelf: 'flex-start',
    maxWidth: 220,
  },
  linkBtnText: { color: '#00f2fe', fontSize: 11, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
});
