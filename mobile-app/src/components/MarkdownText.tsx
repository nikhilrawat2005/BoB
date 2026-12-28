import React from 'react';
import { Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { getAuth } from 'firebase/auth';
import { BACKEND_URL } from '../lib/constants';

async function openOrDownloadLink(url: string, label: string) {
  if (url.startsWith('/api/files/')) {
    try {
      const user = getAuth().currentUser;
      if (!user) throw new Error('Please sign in to download files.');
      const token = await user.getIdToken();
      const safeName = (label || 'download').replace(/[^a-zA-Z0-9._-]/g, '_');
      const localUri = `${FileSystem.cacheDirectory}${safeName}`;
      const result = await FileSystem.downloadAsync(`${BACKEND_URL}${url}`, localUri, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (result.status !== 200) {
        throw new Error(`Download failed (HTTP ${result.status})`);
      }
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(result.uri);
      } else {
        Alert.alert('Downloaded', `Saved to ${result.uri}`);
      }
    } catch (err: any) {
      Alert.alert('Download Failed', err?.message || 'Could not download file.');
    }
    return;
  }
  Linking.openURL(url).catch(() => {});
}

type InlineToken =
  | { kind: 'text'; value: string }
  | { kind: 'bold'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'link'; label: string; url: string };

function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /(\[[^\]]+\]\((?:https?:\/\/|\/api\/files\/)[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s<>()]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('[') && raw.includes('](')) {
      const sep = raw.indexOf('](');
      const label = raw.slice(1, sep);
      const url = raw.slice(sep + 2, -1);
      tokens.push({ kind: 'link', label, url });
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ kind: 'bold', value: raw.slice(2, -2) });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      tokens.push({ kind: 'code', value: raw.slice(1, -1) });
    } else {
      tokens.push({ kind: 'link', label: raw, url: raw });
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ kind: 'text', value: text.slice(lastIndex) });
  }
  return tokens;
}

function InlineLine({ text, textColor }: { text: string; textColor?: string }) {
  const tokens = parseInlineTokens(text);
  return (
    <Text style={[styles.paragraph, textColor ? { color: textColor } : null]}>
      {tokens.map((tok, idx) => {
        if (tok.kind === 'bold') {
          return (
            <Text key={idx} style={styles.bold}>
              {tok.value}
            </Text>
          );
        }
        if (tok.kind === 'code') {
          return (
            <Text key={idx} style={styles.inlineCode}>
              {tok.value}
            </Text>
          );
        }
        if (tok.kind === 'link') {
          return (
            <Text
              key={idx}
              style={styles.link}
              onPress={() => openOrDownloadLink(tok.url, tok.label)}
            >
              {tok.label}
            </Text>
          );
        }
        return <Text key={idx}>{tok.value}</Text>;
      })}
    </Text>
  );
}

type Block =
  | { type: 'code'; lang: string; code: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'bullet'; marker: string; text: string }
  | { type: 'paragraph'; text: string };

function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim() || 'code';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'code', lang, code: codeLines.join('\n').trimEnd() });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    const bulletMatch = trimmed.match(/^([-*•]|\d+[.)])\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({
        type: 'bullet',
        marker: bulletMatch[1],
        text: bulletMatch[2].trim(),
      });
      i++;
      continue;
    }

    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (!next || next.startsWith('```') || /^#{1,4}\s+/.test(next) || /^([-*•]|\d+[.)])\s+/.test(next)) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

export default function MarkdownText({
  content,
  textColor,
}: {
  content: string;
  textColor?: string;
}) {
  const [copiedIdx, setCopiedIdx] = React.useState<number | null>(null);
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const blocks = React.useMemo(() => parseBlocks(content), [content]);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  if (!content || !content.trim()) return null;

  return (
    <View style={styles.wrap}>
      {blocks.map((block, idx) => {
        if (block.type === 'code') {
          return (
            <View key={idx} style={styles.codeCard}>
              <View style={styles.codeHead}>
                <Text style={styles.codeLang}>{block.lang}</Text>
                <TouchableOpacity
                  style={styles.copyBtn}
                  onPress={async () => {
                    await Clipboard.setStringAsync(block.code);
                    setCopiedIdx(idx);
                    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = setTimeout(() => {
                      copyTimerRef.current = null;
                      setCopiedIdx((cur) => (cur === idx ? null : cur));
                    }, 1500);
                  }}
                >
                  <Text style={styles.copyBtnText}>
                    {copiedIdx === idx ? 'Copied' : 'Copy'}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.codeBody} selectable>
                {block.code}
              </Text>
            </View>
          );
        }

        if (block.type === 'heading') {
          return (
            <Text
              key={idx}
              style={[
                styles.heading,
                block.level <= 2 ? styles.headingLg : styles.headingMd,
              ]}
            >
              {block.text}
            </Text>
          );
        }

        if (block.type === 'bullet') {
          const isNumbered = /^\d/.test(block.marker);
          return (
            <View key={idx} style={styles.bulletRow}>
              <Text style={styles.bulletDot}>{isNumbered ? block.marker : '•'}</Text>
              <View style={{ flex: 1 }}>
                <InlineLine text={block.text} textColor={textColor} />
              </View>
            </View>
          );
        }

        return <InlineLine key={idx} text={block.text} textColor={textColor} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  heading: {
    color: '#f3f4f6',
    fontWeight: '800',
    marginTop: 4,
  },
  headingLg: { fontSize: 15, lineHeight: 20 },
  headingMd: { fontSize: 13.5, lineHeight: 19, color: '#93b4fa' },
  paragraph: {
    color: '#cbd5e1',
    fontSize: 13.5,
    lineHeight: 20,
  },
  bold: {
    color: '#f3f4f6',
    fontWeight: '700',
  },
  inlineCode: {
    fontFamily: 'monospace',
    backgroundColor: '#1a1f29',
    color: '#93b4fa',
    fontSize: 12.5,
  },
  link: {
    color: '#6b93f8',
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 2,
  },
  bulletDot: {
    color: '#6b93f8',
    fontSize: 13,
    fontWeight: '800',
    minWidth: 14,
    lineHeight: 20,
  },
  codeCard: {
    backgroundColor: '#0b0d10',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#222733',
    overflow: 'hidden',
  },
  codeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#141820',
    borderBottomWidth: 1,
    borderBottomColor: '#222733',
  },
  codeLang: {
    color: '#a1a1aa',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  copyBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(79, 125, 243, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(79, 125, 243, 0.25)',
  },
  copyBtnText: {
    color: '#93b4fa',
    fontSize: 11,
    fontWeight: '700',
  },
  codeBody: {
    fontFamily: 'monospace',
    color: '#f3f4f6',
    fontSize: 12,
    lineHeight: 17,
    padding: 10,
  },
});
