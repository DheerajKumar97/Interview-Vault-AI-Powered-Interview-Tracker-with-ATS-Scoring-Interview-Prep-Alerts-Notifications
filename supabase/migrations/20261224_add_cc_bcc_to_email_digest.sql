-- Migration: Add CC, BCC, and last_sent_at columns to public.email_digest_preferences
-- Run this in Supabase Dashboard -> SQL Editor.

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS cc_emails TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS bcc_emails TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.email_digest_preferences
    ADD COLUMN IF NOT EXISTS last_sent_at TIMESTAMPTZ;
