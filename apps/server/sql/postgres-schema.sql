-- PostgreSQL / Supabase Migration Schema for Zero-Cost Cloud Deployment
-- Mirrors the local SQLite schema in apps/server/src/db.ts

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  openid TEXT UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT,
  nickname TEXT NOT NULL,
  handle TEXT,
  bio TEXT,
  status_text TEXT,
  avatar_url TEXT,
  profile_align TEXT NOT NULL DEFAULT 'left' CHECK (profile_align IN ('left', 'center')),
  profile_stickers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, name)
);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  recorded_date DATE NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  location_name TEXT,
  quoted_entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entries_user_date ON entries(user_id, recorded_date DESC, recorded_at DESC);

CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, tag_id)
);

CREATE TABLE IF NOT EXISTS entry_media (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  original_url TEXT NOT NULL,
  cutout_url TEXT,
  sticker_url TEXT,
  width INTEGER NOT NULL DEFAULT 800,
  height INTEGER NOT NULL DEFAULT 800,
  subject_bbox_json JSONB,
  display_mode TEXT NOT NULL DEFAULT 'original' CHECK (display_mode IN ('original', 'cutout')),
  cutout_position TEXT NOT NULL DEFAULT 'original_position' CHECK (cutout_position IN ('original_position', 'centered')),
  cutout_method TEXT NOT NULL DEFAULT 'none' CHECK (cutout_method IN ('none', 'auto_subject', 'user_prompt'))
);

CREATE TABLE IF NOT EXISTS qr_login_sessions (
  ticket TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'expired')),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
