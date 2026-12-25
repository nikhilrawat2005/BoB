-- =============================================================================
-- Bob Automate HQ — YouTube Trending Clipper & Shorts Uploader (Supabase Schema)
-- Run this once in Supabase Dashboard -> SQL Editor -> New Query
-- =============================================================================

create table if not exists public.clip_jobs (
  id text primary key,
  user_id text not null,
  source_url text not null,
  video_id text not null,
  source_title text,
  niche text not null default 'general',
  region_code text not null default 'IN',
  clip_start_sec numeric,
  clip_end_sec numeric,
  clip_title text,
  caption text,
  hashtags text[] default '{}',
  status text not null default 'queued',
  phase integer not null default 0,
  step_message text,
  clip_video_url text,
  poster_url text,
  youtube_video_id text,
  youtube_url text,
  privacy_status text not null default 'private',
  audit_score numeric,
  audit_views bigint default 0,
  audit_likes bigint default 0,
  audit_comments bigint default 0,
  audit_summary text,
  size_bytes bigint,
  storage_provider text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists idx_clip_jobs_user_created
  on public.clip_jobs (user_id, created_at desc);

create index if not exists idx_clip_jobs_niche
  on public.clip_jobs (user_id, niche, created_at desc);

alter table public.clip_jobs enable row level security;

drop policy if exists "deny_anon_clip_jobs" on public.clip_jobs;
create policy "deny_anon_clip_jobs"
  on public.clip_jobs
  for all
  using (false)
  with check (false);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'clips',
  'clips',
  true,
  104857600,
  array['video/mp4', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public_read_clips" on storage.objects;
create policy "public_read_clips"
  on storage.objects
  for select
  using (bucket_id = 'clips');
