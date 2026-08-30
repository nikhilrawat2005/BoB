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
      setFiles(data.files || []);
      setTotalBytes(data.totalBytes || 0);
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
    Alert.alert('Delete File', `Are you sure you want to delete "${name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteFile(id);
            setFiles((prev) => prev.filter((f) => f.id !== id));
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
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Stats Summary Bar */}
      <View style={styles.statsBar}>
        <View style={styles.statPill}>
          <Text style={styles.statValue}>{files.length}</Text>
          <Text style={styles.statLabel}>Total Files</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#60a5fa' }]}>{formatSize(totalBytes)}</Text>
          <Text style={styles.statLabel}>Storage</Text>
        </View>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: '#4ade80' }]}>{readableCount}</Text>
          <Text style={styles.statLabel}>AI-Readable</Text>
        </View>
      </View>

      {/* Search Box */}
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          placeholder="🔍 Search files by name..."
          placeholderTextColor="#666"
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* Files List */}
      <FlatList
        data={filteredFiles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingTop: 16,
          paddingBottom: insets.bottom + 40,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        }}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyEmoji}>📁</Text>
            <Text style={styles.emptyTitle}>No files in storage</Text>
            <Text style={styles.emptySub}>
              Documents and files uploaded from laptop or chat appear here for Bob to read.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const name = item.originalName || item.filename || 'Document';
          return (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.fileIcon}>📄</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={styles.fileMeta}>
                    {formatSize(item.sizeBytes)} • {item.textExtracted ? '🤖 AI Parsed' : '📦 Asset'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => confirmDelete(item.id, name)}
                >
                  <Text style={styles.deleteBtnText}>✕</Text>
                </TouchableOpacity>
              </View>

              {item.url ? (
                <View style={styles.cardFooter}>
                  <TouchableOpacity
                    style={styles.openBtn}
                    onPress={() => Linking.openURL(item.url || '')}
                  >
                    <Text style={styles.openBtnText}>Open Document ↗</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  statsBar: {
    flexDirection: 'row',
    padding: 16,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#181822',
  },
  statPill: {
    flex: 1,
    backgroundColor: '#15151e',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#242432',
  },
  statValue: { fontSize: 18, fontWeight: '700', color: '#fff', marginBottom: 2 },
  statLabel: { fontSize: 11, color: '#888', fontWeight: '500' },
  searchWrap: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  searchInput: {
    backgroundColor: '#14141c',
    color: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#222230',
  },
  card: {
    backgroundColor: '#14141c',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fileIcon: { fontSize: 24 },
  fileName: { color: '#fff', fontSize: 15, fontWeight: '600', marginBottom: 2 },
  fileMeta: { color: '#888', fontSize: 12 },
  deleteBtn: { padding: 6 },
  deleteBtnText: { color: '#666', fontSize: 16, fontWeight: '700' },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: '#1c1c28',
    marginTop: 12,
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  openBtn: { padding: 4 },
  openBtnText: { color: '#3b82f6', fontSize: 12, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', marginTop: 40 },
  emptyEmoji: { fontSize: 40, marginBottom: 10 },
  emptyTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  emptySub: { color: '#777', fontSize: 13, textAlign: 'center', marginTop: 4, paddingHorizontal: 20 },
});
