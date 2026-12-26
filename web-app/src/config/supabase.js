const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_ANON_KEY = (process.env.SUPABASE_ANON_KEY || '').trim();
const SUPABASE_BRAG_BUCKET = (process.env.SUPABASE_BRAG_BUCKET || 'brag-videos').trim();
const SUPABASE_CLIPS_BUCKET = (process.env.SUPABASE_CLIPS_BUCKET || 'clips').trim();

let supabaseAdmin = null;

function getSupabaseAdmin() {
  if (supabaseAdmin) return supabaseAdmin;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return supabaseAdmin;
}

function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

/**
 * Ensures the target Storage bucket exists (best-effort; cached per process).
 */
let _bragBucketReady = false;
let _clipsBucketReady = false;

async function ensureBragBucket(client) {
  if (!client) return false;
  if (_bragBucketReady) return true;
  try {
    const { data: buckets, error } = await client.storage.listBuckets();
    if (!error && Array.isArray(buckets)) {
      if (buckets.some((b) => b.name === SUPABASE_BRAG_BUCKET)) {
        _bragBucketReady = true;
        return true;
      }
      const { error: createErr } = await client.storage.createBucket(SUPABASE_BRAG_BUCKET, {
        public: true,
        fileSizeLimit: 104857600, // 100 MB
      });
      if (createErr && !/already exists/i.test(createErr.message || '')) {
        console.warn('[supabase] createBucket warning:', createErr.message);
      } else {
        _bragBucketReady = true;
      }
      return true;
    }
  } catch (err) {
    console.warn('[supabase] ensureBragBucket warning:', err.message);
  }
  return false;
}

/**
 * Uploads a Buffer to Supabase Storage and returns its public URL.
 */
async function uploadBragAssetToSupabase(buffer, storagePath, contentType) {
  const client = getSupabaseAdmin();
  if (!client) return null;

  await ensureBragBucket(client);

  const { error: upErr } = await client.storage
    .from(SUPABASE_BRAG_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: true,
    });

  if (upErr) {
    throw new Error(`Supabase upload failed (${storagePath}): ${upErr.message}`);
  }

  const { data } = client.storage.from(SUPABASE_BRAG_BUCKET).getPublicUrl(storagePath);
  return {
    url: data?.publicUrl || `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BRAG_BUCKET}/${storagePath}`,
    bucket: SUPABASE_BRAG_BUCKET,
    path: storagePath,
  };
}

/**
 * Upserts a brag job record in Postgres (`brag_jobs`) when Supabase is configured.
 * Non-fatal: logs warning if table does not exist yet.
 */
async function upsertBragJobInSupabase(job) {
  const client = getSupabaseAdmin();
  if (!client || !job?.jobId || !job?.userId) return false;

  try {
    const row = {
      id: job.jobId,
      user_id: job.userId,
      url: job.url,
      tone: job.tone || 'cinematic',
      custom_tone: job.customTone || null,
      format: job.format || 'landscape',
      duration_sec: Number(job.durationSec || job.duration || 20),
      status: job.status || 'queued',
      phase: Number(job.progress?.phase || 0),
      step_message: job.progress?.label || null,
      video_url: job.videoUrl || null,
      poster_url: job.posterUrl || null,
      share_copy: job.shareCopy || null,
      plan_md: job.planMd || null,
      credits_line: job.creditsLine || null,
      size_bytes: job.sizeBytes || null,
      storage_provider: job.storageProvider || null,
      error: job.error || null,
      created_at: job.startedAt || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      finished_at: job.finishedAt || null,
    };

    const { error } = await client.from('brag_jobs').upsert(row, { onConflict: 'id' });
    if (error) {
      console.warn('[supabase] brag_jobs upsert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[supabase] brag_jobs upsert exception:', err.message);
    return false;
  }
}

async function deleteBragJobInSupabase(jobId, userId) {
  const client = getSupabaseAdmin();
  if (!client || !jobId || !userId) return false;

  try {
    await client.storage
      .from(SUPABASE_BRAG_BUCKET)
      .remove([`${userId}/${jobId}/brag.mp4`, `${userId}/${jobId}/brag.jpg`])
      .catch(() => {});

    const { error } = await client
      .from('brag_jobs')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId);

    if (error) {
      console.warn('[supabase] brag_jobs delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[supabase] brag_jobs delete exception:', err.message);
    return false;
  }
}

function mapRowToJob(row) {
  if (!row) return null;
  return {
    jobId: row.id,
    userId: row.user_id,
    url: row.url,
    tone: row.tone,
    customTone: row.custom_tone,
    format: row.format,
    durationSec: row.duration_sec,
    status: row.status,
    progress: {
      phase: row.phase || 0,
      label: row.step_message || row.status || '',
      done: row.phase || 0,
      total: 5,
    },
    videoUrl: row.video_url,
    posterUrl: row.poster_url,
    shareCopy: row.share_copy,
    planMd: row.plan_md,
    creditsLine: row.credits_line,
    sizeBytes: row.size_bytes,
    storageProvider: row.storage_provider,
    error: row.error,
    startedAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

async function getBragJobFromSupabase(userId, jobId) {
  const client = getSupabaseAdmin();
  if (!client || !jobId || !userId) return null;
  try {
    const { data, error } = await client
      .from('brag_jobs')
      .select('*')
      .eq('id', jobId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return null;
    return mapRowToJob(data);
  } catch {
    return null;
  }
}

async function listBragJobsFromSupabase(userId, limit = 20) {
  const client = getSupabaseAdmin();
  if (!client || !userId) return [];
  try {
    const { data, error } = await client
      .from('brag_jobs')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    return data.map(mapRowToJob);
  } catch {
    return [];
  }
}

async function ensureClipsBucket(client) {
  if (!client) return false;
  if (_clipsBucketReady) return true;
  try {
    const { data: buckets, error } = await client.storage.listBuckets();
    if (!error && Array.isArray(buckets)) {
      if (buckets.some((b) => b.name === SUPABASE_CLIPS_BUCKET)) {
        _clipsBucketReady = true;
        return true;
      }
      await client.storage.createBucket(SUPABASE_CLIPS_BUCKET, {
        public: true,
        fileSizeLimit: 104857600,
      }).catch(() => {});
      _clipsBucketReady = true;
      return true;
    }
  } catch (err) {
    console.warn('[supabase] ensureClipsBucket warning:', err.message);
  }
  return false;
}

async function uploadClipAssetToSupabase(buffer, storagePath, contentType) {
  const client = getSupabaseAdmin();
  if (!client) return null;
  await ensureClipsBucket(client);
  const { error: upErr } = await client.storage
    .from(SUPABASE_CLIPS_BUCKET)
    .upload(storagePath, buffer, { contentType, upsert: true });
  if (upErr) throw new Error(`Supabase clip upload failed (${storagePath}): ${upErr.message}`);
  const { data } = client.storage.from(SUPABASE_CLIPS_BUCKET).getPublicUrl(storagePath);
  return {
    url: data?.publicUrl || `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_CLIPS_BUCKET}/${storagePath}`,
    bucket: SUPABASE_CLIPS_BUCKET,
    path: storagePath,
  };
}

async function upsertClipJobInSupabase(job) {
  const client = getSupabaseAdmin();
  if (!client || !job?.jobId || !job?.userId) return false;
  try {
    const row = {
      id: job.jobId,
      user_id: job.userId,
      source_url: job.sourceUrl || '',
      video_id: job.videoId || '',
      source_title: job.sourceTitle || null,
      niche: job.niche || 'general',
      region_code: job.regionCode || 'IN',
      clip_start_sec: job.clipStartSec ?? null,
      clip_end_sec: job.clipEndSec ?? null,
      clip_title: job.clipTitle || null,
      caption: job.caption || null,
      hashtags: Array.isArray(job.hashtags) ? job.hashtags : [],
      status: job.status || 'queued',
      phase: Number(job.progress?.phase || 0),
      step_message: job.progress?.label || null,
      clip_video_url: job.clipVideoUrl || null,
      poster_url: job.posterUrl || null,
      youtube_video_id: job.youtubeVideoId || null,
      youtube_url: job.youtubeUrl || null,
      privacy_status: job.privacyStatus || 'private',
      audit_score: job.audit?.score ?? null,
      audit_views: job.audit?.views ?? 0,
      audit_likes: job.audit?.likes ?? 0,
      audit_comments: job.audit?.comments ?? 0,
      audit_summary: job.audit?.summary || null,
      size_bytes: job.sizeBytes || null,
      storage_provider: job.storageProvider || null,
      error: job.error || null,
      created_at: job.startedAt || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      finished_at: job.finishedAt || null,
    };
    const { error } = await client.from('clip_jobs').upsert(row, { onConflict: 'id' });
    if (error) {
      console.warn('[supabase] clip_jobs upsert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[supabase] clip_jobs upsert exception:', err.message);
    return false;
  }
}

async function listRecentClipVideoIdsFromSupabase(userId, limit = 120) {
  const client = getSupabaseAdmin();
  if (!client || !userId) return [];
  try {
    const { data, error } = await client
      .from('clip_jobs')
      .select('video_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    return data.map((r) => r.video_id).filter(Boolean);
  } catch {
    return [];
  }
}

function extractClipStoragePath(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  const marker = `/storage/v1/object/public/${SUPABASE_CLIPS_BUCKET}/`;
  const idx = raw.indexOf(marker);
  if (idx === -1) return null;
  const encodedPath = raw.slice(idx + marker.length).split('?')[0];
  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
}

async function deleteClipAssetsFromSupabase(urls = []) {
  const client = getSupabaseAdmin();
  if (!client) return false;
  try {
    const paths = (Array.isArray(urls) ? urls : [urls])
      .map(extractClipStoragePath)
      .filter(Boolean);
    if (!paths.length) return false;
    const { error } = await client.storage.from(SUPABASE_CLIPS_BUCKET).remove(paths);
    if (error) {
      console.warn('[supabase] clip asset remove warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[supabase] clip asset remove exception:', err.message);
    return false;
  }
}

async function deleteClipJobInSupabase(jobId, userId, job = null) {
  const client = getSupabaseAdmin();
  if (!client || !jobId || !userId) return false;
  try {
    const assetUrls = [job?.clipVideoUrl, job?.posterUrl].filter(Boolean);
    if (assetUrls.length) {
      await deleteClipAssetsFromSupabase(assetUrls).catch(() => {});
    }
    const { error } = await client
      .from('clip_jobs')
      .delete()
      .eq('id', jobId)
      .eq('user_id', userId);
    if (error) {
      console.warn('[supabase] clip_jobs delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[supabase] clip_jobs delete exception:', err.message);
    return false;
  }
}

module.exports = {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  SUPABASE_BRAG_BUCKET,
  SUPABASE_CLIPS_BUCKET,
  getSupabaseAdmin,
  isSupabaseConfigured,
  uploadBragAssetToSupabase,
  upsertBragJobInSupabase,
  deleteBragJobInSupabase,
  getBragJobFromSupabase,
  listBragJobsFromSupabase,
  uploadClipAssetToSupabase,
  upsertClipJobInSupabase,
  listRecentClipVideoIdsFromSupabase,
  deleteClipAssetsFromSupabase,
  deleteClipJobInSupabase,
};
