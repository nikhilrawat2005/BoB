import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { crawlResearchUrl, generateStudyNotes } from '../lib/api';

export default function ResearchScreen() {
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'crawl' | 'study'>('crawl');
  const [inputQuery, setInputQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  async function handleExecute() {
    const q = inputQuery.trim();
    if (!q) {
      Alert.alert('Input Required', mode === 'crawl' ? 'Please enter a URL to analyze' : 'Please enter a study/research topic');
      return;
    }

    setLoading(true);
    setResult(null);
    try {
      if (mode === 'crawl') {
        let url = q;
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
          url = 'https://' + url;
        }
        const data = await crawlResearchUrl(url);
        setResult({ type: 'crawl', ...data });
      } else {
        const data = await generateStudyNotes(q);
        setResult({ type: 'study', ...data });
      }
    } catch (e: any) {
      Alert.alert('Research Error', e.message || 'Could not complete research');
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{
        paddingTop: 16,
        paddingBottom: insets.bottom + 40,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 16,
      }}
    >
      {/* 1. Mode Switcher */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tab, mode === 'crawl' && styles.tabActive]}
          onPress={() => { setMode('crawl'); setResult(null); }}
        >
          <Text style={styles.tabIcon}>🌐</Text>
          <Text style={[styles.tabText, mode === 'crawl' && styles.tabTextActive]}>
            Web Deep Scrape
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, mode === 'study' && styles.tabActive]}
          onPress={() => { setMode('study'); setResult(null); }}
        >
          <Text style={styles.tabIcon}>📚</Text>
          <Text style={[styles.tabText, mode === 'study' && styles.tabTextActive]}>
            Study Notes Gen
          </Text>
        </TouchableOpacity>
      </View>

      {/* 2. Input Box */}
      <View style={styles.inputCard}>
        <Text style={styles.inputTitle}>
          {mode === 'crawl' ? '🌐 Deep Web Crawler & Architecture Analysis' : '📚 AI Study Notes & Exam Cheat-Sheets'}
        </Text>
        <Text style={styles.inputSub}>
          {mode === 'crawl'
            ? 'Enter any target URL to extract full headings, DOM structure & strategic technical takeaways.'
            : 'Enter any subject, technology, or exam chapter to generate high-yield master study notes.'}
        </Text>

        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            placeholder={mode === 'crawl' ? 'e.g. github.com/trending' : 'e.g. Distributed Systems Paxos & Raft'}
            placeholderTextColor="#666"
            value={inputQuery}
            onChangeText={setInputQuery}
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={[styles.btn, loading && { opacity: 0.7 }]}
            onPress={handleExecute}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#000" size="small" />
            ) : (
              <Text style={styles.btnText}>Run ⚡</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* 3. Output Result */}
      {result && (
        <View style={styles.resultCard}>
          <View style={styles.resultHeader}>
            <Text style={styles.resultTag}>
              {result.type === 'crawl' ? '🌐 CRAWL INTELLIGENCE' : '📚 MASTER STUDY NOTES'}
            </Text>
            <Text style={styles.resultTitle} numberOfLines={2}>
              {result.type === 'crawl' ? result.title || result.url : result.topic}
            </Text>
          </View>

          {result.headings && result.headings.length > 0 && (
            <View style={styles.headingsBox}>
              <Text style={styles.headingsTitle}>📌 Extracted Headings ({result.headings.length}):</Text>
              {result.headings.slice(0, 8).map((h: string, i: number) => (
                <Text key={i} style={styles.headingItem}>• {h}</Text>
              ))}
            </View>
          )}

          <View style={styles.bodyBox}>
            <Text style={styles.bodyText}>
              {result.type === 'crawl' ? result.analysis : result.report}
            </Text>
          </View>
        </View>
      )}

      {!result && !loading && (
        <View style={styles.emptyState}>
          <Text style={styles.emptyEmoji}>🔎</Text>
          <Text style={styles.emptyTitle}>Deep Web Intelligence</Text>
          <Text style={styles.emptySub}>
            Powered by BOB's backend crawler and rotating Gemini synthesis engine.
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#14141c',
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: '#222230',
    marginBottom: 14,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 9,
    gap: 6,
  },
  tabActive: { backgroundColor: '#262638' },
  tabIcon: { fontSize: 14 },
  tabText: { color: '#888', fontSize: 12, fontWeight: '600' },
  tabTextActive: { color: '#fff' },
  inputCard: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#222230',
    marginBottom: 14,
  },
  inputTitle: { fontSize: 15, fontWeight: '700', color: '#fff', marginBottom: 4 },
  inputSub: { fontSize: 12, color: '#888', lineHeight: 16, marginBottom: 12 },
  inputRow: { flexDirection: 'row', gap: 10 },
  input: {
    flex: 1,
    backgroundColor: '#1c1c28',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#2b2b3c',
  },
  btn: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingHorizontal: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnText: { color: '#000', fontWeight: '700', fontSize: 14 },
  resultCard: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#20202c',
    gap: 12,
  },
  resultHeader: {
    borderBottomWidth: 1,
    borderBottomColor: '#20202c',
    paddingBottom: 10,
  },
  resultTag: { fontSize: 10, fontWeight: '800', color: '#38bdf8', letterSpacing: 0.5, marginBottom: 4 },
  resultTitle: { fontSize: 17, fontWeight: '700', color: '#fff' },
  headingsBox: {
    backgroundColor: '#181824',
    borderRadius: 10,
    padding: 10,
  },
  headingsTitle: { fontSize: 11, fontWeight: '700', color: '#aaa', marginBottom: 6 },
  headingItem: { fontSize: 12, color: '#888', marginBottom: 3 },
  bodyBox: {
    backgroundColor: '#181824',
    borderRadius: 10,
    padding: 12,
  },
  bodyText: { color: '#ddd', fontSize: 13, lineHeight: 20 },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 50,
  },
  emptyEmoji: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: '#fff' },
  emptySub: { fontSize: 12, color: '#777', textAlign: 'center', marginTop: 6, maxWidth: 260 },
});
