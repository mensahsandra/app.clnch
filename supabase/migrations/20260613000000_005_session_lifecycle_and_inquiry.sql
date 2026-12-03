-- Migration 005: Add inquiry and lifecycle fields to application_sessions
ALTER TABLE application_sessions
  ADD COLUMN IF NOT EXISTS inquiry_query TEXT,
  ADD COLUMN IF NOT EXISTS current_stage TEXT DEFAULT 'inquiry',
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;
