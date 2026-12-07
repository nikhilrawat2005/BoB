-- =============================================================================
-- Bob Builder HQ — /brag Launch Video Studio (Supabase Schema + Storage)
-- Run this once in Supabase Dashboard -> SQL Editor -> New Query
-- =============================================================================

-- 1. Job history & metadata table
create table if not exists public.brag_jobs (
  id text primary key,
  user_id text not null,
  url text not null,
  tone text not null default 'cinematic',
  custom_tone text,
  format text not null default 'landscape',
  duration_sec integer not null default 20,
  status text not null default 'queued',
  phase integer not null default 0,
  step_message text,
  video_url text,
  poster_url text,
  share_copy text,
  plan_md text,
  credits_line text,
  size_bytes bigint,
  storage_provider text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists idx_brag_jobs_user_created
  on public.brag_jobs (user_id, created_at desc);

alter table public.brag_jobs enable row level security;

-- Service role bypasses RLS automatically; block anonymous browser reads/writes
drop policy if exists "deny_anon_brag_jobs" on public.brag_jobs;
create policy "deny_anon_brag_jobs"
  on public.brag_jobs
  for all
  using (false)
  with check (false);

-- 2. Public Storage bucket for rendered launch videos + poster thumbnails
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'brag-videos',
  'brag-videos',
  true,
  104857600,
  array['video/mp4', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public_read_brag_videos" on storage.objects;
create policy "public_read_brag_videos"
  on storage.objects
  for select
  using (bucket_id = 'brag-videos');
