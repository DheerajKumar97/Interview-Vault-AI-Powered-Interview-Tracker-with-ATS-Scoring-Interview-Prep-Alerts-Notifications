-- Migration: Add CC, BCC, multiple scheduled_times, slot dedup keys, and last_sent_at
-- to public.email_digest_preferences.
-- Run this in Supabase Dashboard -> SQL Editor.

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS cc_emails TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS bcc_emails TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS scheduled_times TEXT[] NOT NULL DEFAULT ARRAY['06:00:00'];

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS sent_slot_keys TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS last_sent_at TIMESTAMPTZ;
