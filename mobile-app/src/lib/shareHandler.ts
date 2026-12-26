import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ShareIntent } from 'expo-share-intent';
import { ingestReelUrls, ReelWebJob } from './api';
import { clearCache } from './cache';

export const PENDING_SHARE_URLS_KEY = '@bob_pending_share_urls';

const INSTAGRAM_REEL_REGEX =
  /https?:\/\/(?:www\.|m\.)?(?:instagram\.com\/(?:reel|reels|p|tv|share(?:\/(?:reel|reels|p|tv))?)\/[A-Za-z0-9_-]+|instagr\.am\/(?:reel|reels|p|tv|share)\/[A-Za-z0-9_-]+)[^\s]*/gi;

export function buildShareFingerprint(intent: ShareIntent | null | undefined): string {
  if (!intent) return '';
  return `${intent.type || ''}|${intent.webUrl || ''}|${intent.text || ''}|${intent.meta?.title || ''}`.trim();
}

export function extractInstagramReelUrls(intent: ShareIntent | null | undefined): string[] {
  if (!intent) return [];
  const combined = [intent.webUrl || '', intent.text || '', intent.meta?.title || '']
    .filter(Boolean)
    .join('\n');
  if (!combined.trim()) return [];

  const matches = combined.match(INSTAGRAM_REEL_REGEX) || [];
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of matches) {
    const stripped = raw.trim().replace(/[.,;:!?"')>\]}]+$/g, '');
    if (!stripped) continue;
    // Deduplicate by shortcode or share token so webUrl + text duplicates collapse cleanly
    const scMatch = stripped.match(
      /(?:instagram\.com|instagr\.am)\/(?:share\/(?:reel|reels|p|tv)\/|share\/|reel\/|reels\/|p\/|tv\/)([A-Za-z0-9_-]+)/i
    );
    const key = scMatch ? scMatch[1].toLowerCase() : stripped.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(stripped);
    }
  }
  return cleaned;
}

export function describeRawShareText(intent: ShareIntent | null | undefined): string {
  if (!intent) return '';
  const raw = (intent.webUrl || intent.text || intent.meta?.title || '').trim();
  return raw.length > 120 ? `${raw.slice(0, 117)}...` : raw;
}

let storageQueue: Promise<unknown> = Promise.resolve();

function enqueueStorageOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = storageQueue.then(fn, fn);
  storageQueue = next.catch(() => {});
  return next;
}

export async function getPendingShareUrls(): Promise<string[]> {
  return enqueueStorageOp(async () => {
    try {
      const raw = await AsyncStorage.getItem(PENDING_SHARE_URLS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((u) => typeof u === 'string' && u.length > 0) : [];
    } catch {
      return [];
    }
  });
}

export async function persistPendingShareUrls(urls: string[]): Promise<string[]> {
  return enqueueStorageOp(async () => {
    const raw = await AsyncStorage.getItem(PENDING_SHARE_URLS_KEY).catch(() => null);
    let existing: string[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          existing = parsed.filter((u) => typeof u === 'string' && u.length > 0);
        }
      } catch {
        existing = [];
      }
    }
    if (!urls.length) return existing;
    const merged = Array.from(new Set([...existing, ...urls]));
    await AsyncStorage.setItem(PENDING_SHARE_URLS_KEY, JSON.stringify(merged));
    return merged;
  });
}

export async function clearPendingShareUrls(): Promise<void> {
  return enqueueStorageOp(async () => {
    await AsyncStorage.removeItem(PENDING_SHARE_URLS_KEY).catch(() => {});
  });
}

export type ShareConsumeBanner = {
  tone: 'success' | 'info' | 'error';
  title: string;
  subtitle: string;
  urls: string[];
};

export async function consumePendingShareUrls(): Promise<ShareConsumeBanner | null> {
  const urls = await getPendingShareUrls();
  if (urls.length === 0) return null;

  try {
    const res = await ingestReelUrls(urls, false);
    await clearPendingShareUrls();
    clearCache('hq_summary');

    const jobs: ReelWebJob[] = Array.isArray(res?.jobs) ? res.jobs : [];
    const skipped = jobs.filter((j) => j.skippedDuplicate);
    const added = jobs.filter((j) => !j.skippedDuplicate);

    if (added.length === 0 && skipped.length > 0) {
      const allQueued = skipped.every((j) => j.reason === 'already_in_queue');
      return {
        tone: 'info',
        title: allQueued ? 'Already in Stock Queue' : 'Already in Mind Map',
        subtitle: skipped
          .map((j) => j.title || j.shortcode || j.url)
          .slice(0, 2)
          .join(', '),
        urls,
      };
    }

    const countLabel = added.length > 1 ? `${added.length} Reels` : 'Reel';
    return {
      tone: 'success',
      title: `${countLabel} added to Bob Stock Queue`,
      subtitle:
        skipped.length > 0
          ? `Queued ${added.length}; ${skipped.length} duplicate skipped.`
          : 'Processing voice, frames & repo links in background.',
      urls,
    };
  } catch (err: any) {
    return {
      tone: 'error',
      title: 'Could not queue shared Reel',
      subtitle: err?.message || 'Network or authentication error while queuing.',
      urls,
    };
  }
}
