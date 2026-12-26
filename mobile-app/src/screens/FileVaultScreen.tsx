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
import { listFiles, deleteFile, FileRecord } from '../lib/api';

function formatSize(bytes?: number) {
  if (!bytes) return '0 KB';
  const k = 1024;
  if (bytes < k) return `${bytes} B`;
  if (bytes < k * k) return `${(bytes / k).toFixed(1)} KB`;
  return `${(bytes / (k * k)).toFixed(1)} MB`;
}

export default function FileVaultScreen() {
  const insets = useSafeAreaInsets();
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    try {
      const data = await listFiles();
      const list = data.files || [];
      setFiles(list);
      const computedBytes =
        typeof data.totalBytes === 'number'
          ? data.totalBytes
          : list.reduce((s, f) => s + (f.sizeBytes || 0), 0);
      setTotalBytes(computedBytes);
    } catch (e) {
      console.error('[FileVaultScreen] Load error:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  function confirmDelete(id: string, name: string) {
    Alert.alert('Purge File', `Permanently delete "${name}" from storage?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFile(id);
            setFiles((prev) => {
              const next = prev.filter((f) => f.id !== id);
              setTotalBytes(next.reduce((s, f) => s + (f.sizeBytes || 0), 0));
              return next;
            });
          } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to delete file');
          }
        },
      },
    ]);
  }

  const filteredFiles = files.filter((f) => {
    const name = (f.originalName || f.filename || '').toLowerCase();
    return !search.trim() || name.includes(search.toLowerCase());
  });

  const readableCount = files.filter((f) => f.textExtracted).length;

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      {/* 1. Stats Summary Bar */}
      <View style={styles.statsBar}>
        <View style={styles.statPill}>
          <Text style={styles.statLabel}>TOTAL ASSETS</Text>
          <Text style={styles.statValue}>{files.length}</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statLabel}>STORAGE USED</Text>
          <Text style={[styles.statValue, { color: '#00f2fe' }]}>{formatSize(totalBytes)}</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={styles.statLabel}>AI READABLE</Text>
          <Text style={[styles.statValue, { color: '#10b981' }]}>{readableCount}</Text>
        </View>
      </View>

      {/* 2. Search Box */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder="🔍 Filter documents and assets..."
          placeholderTextColor="#475569"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* 3. Files List */}
      <FlatList
        data={filteredFiles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 40 }]}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>📁</Text>
            <Text style={styles.emptyTitle}>Vault Storage Empty</Text>
            <Text style={styles.emptySub}>Uploaded assets & documents will appear here.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.fileCard}>
            <View style={styles.fileHeader}>
              <View style={styles.fileIconWrap}>
                <Text style={styles.fileIcon}>📄</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {item.originalName || item.filename}
                </Text>
                <View style={styles.metaRow}>
                  <Text style={styles.fileSize}>{formatSize(item.sizeBytes)}</Text>
                  {item.textExtracted ? (
                    <View style={styles.aiBadge}>
                      <Text style={styles.aiBadgeText}>AI READABLE</Text>
                    </View>
                  ) : null}
                </View>
              </View>
              <TouchableOpacity
                onPress={() => confirmDelete(item.id, item.originalName || item.filename)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={styles.deleteText}>✕</Text>
              </TouchableOpacity>
            </View>

            {item.url ? (
              <TouchableOpacity
                style={styles.downloadBtn}
                onPress={() => Linking.openURL(item.url!).catch(() => {})}
              >
                <Text style={styles.downloadBtnText}>Inspect File ↗</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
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
    alignItems: 'center',
  },
  statLabel: { fontSize: 9, color: '#64748b', fontWeight: '800', letterSpacing: 0.5 },
  statValue: { fontSize: 15, fontWeight: '900', color: '#f8fafc', marginTop: 2 },
  searchContainer: { paddingHorizontal: 16, paddingVertical: 10 },
  searchInput: {
    backgroundColor: '#0d111b',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1a2236',
  },
  listContent: { padding: 16, gap: 10 },
  fileCard: {
    backgroundColor: '#0d111b',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  fileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  fileIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#131826',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  fileIcon: { fontSize: 18 },
  fileName: { fontSize: 14, fontWeight: '800', color: '#f8fafc' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  fileSize: { fontSize: 11, color: '#64748b' },
  aiBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  aiBadgeText: { color: '#10b981', fontSize: 9, fontWeight: '800' },
  deleteText: { color: '#475569', fontSize: 14, fontWeight: '700', padding: 4 },
  downloadBtn: {
    backgroundColor: 'rgba(0, 242, 254, 0.08)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginTop: 10,
  },
  downloadBtnText: { color: '#00f2fe', fontSize: 11, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', paddingVertical: 60 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  emptySub: { fontSize: 12, color: '#64748b', marginTop: 4 },
});
