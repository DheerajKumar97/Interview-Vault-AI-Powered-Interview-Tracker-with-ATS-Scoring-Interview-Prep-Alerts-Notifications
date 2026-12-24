-- Migration: Create public.applications_time_travel table for 90-day Time Travel recovery
-- Run this in Supabase Dashboard -> SQL Editor (or via `supabase db push`).

CREATE TABLE IF NOT EXISTS public.applications_time_travel (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    original_application_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    company_id UUID REFERENCES public.companies(id) ON DELETE SET NULL,
    name TEXT,
    industry TEXT,
    location TEXT,
    company_size TEXT,
    company_website TEXT,
    hr_name TEXT,
    hr_phone TEXT,
    hr_email TEXT,
    hr_linkedin TEXT,
    job_title TEXT NOT NULL,
    current_status TEXT NOT NULL DEFAULT 'Applied',
    applied_date DATE,
    notes TEXT,
    job_description TEXT,
    ats_score NUMERIC,
    related_events JSONB NOT NULL DEFAULT '[]'::jsonb,
    related_status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    original_created_at TIMESTAMPTZ,
    original_updated_at TIMESTAMPTZ,
    deleted_by_source TEXT NOT NULL DEFAULT 'ui' CHECK (deleted_by_source IN ('ui', 'crud_agent')),
    deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '90 days')
);

CREATE INDEX IF NOT EXISTS idx_apps_time_travel_user_deleted
    ON public.applications_time_travel (user_id, deleted_at DESC);

CREATE INDEX IF NOT EXISTS idx_apps_time_travel_expires
    ON public.applications_time_travel (expires_at);

ALTER TABLE public.applications_time_travel ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own time travel records" ON public.applications_time_travel;
CREATE POLICY "Users can view own time travel records"
    ON public.applications_time_travel
    FOR SELECT
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own time travel records" ON public.applications_time_travel;
CREATE POLICY "Users can insert own time travel records"
    ON public.applications_time_travel
    FOR INSERT
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own time travel records" ON public.applications_time_travel;
CREATE POLICY "Users can delete own time travel records"
    ON public.applications_time_travel
    FOR DELETE
    USING (auth.uid() = user_id);

-- 90-day retention enforcement & truncation policy.
-- When all records in the table are older than 90 days, the table is truncated.
-- Otherwise, only expired records older than 90 days are purged so active (<90d) rows remain restorable.
CREATE OR REPLACE FUNCTION public.enforce_applications_time_travel_retention()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    total_count INTEGER := 0;
    active_count INTEGER := 0;
    expired_count INTEGER := 0;
BEGIN
    SELECT COUNT(*) INTO total_count FROM public.applications_time_travel;

    IF total_count = 0 THEN
        RETURN jsonb_build_object(
            'action', 'noop',
            'truncated', false,
            'purged_count', 0
        );
    END IF;

    SELECT COUNT(*) INTO active_count
    FROM public.applications_time_travel
    WHERE deleted_at >= now() - interval '90 days'
      AND expires_at > now();

    IF active_count = 0 THEN
        TRUNCATE TABLE public.applications_time_travel;
        RETURN jsonb_build_object(
            'action', 'truncated',
            'truncated', true,
            'purged_count', total_count
        );
    END IF;

    DELETE FROM public.applications_time_travel
    WHERE deleted_at < now() - interval '90 days'
       OR expires_at <= now();
    GET DIAGNOSTICS expired_count = ROW_COUNT;

    RETURN jsonb_build_object(
        'action', CASE WHEN expired_count > 0 THEN 'purged_expired' ELSE 'noop' END,
        'truncated', false,
        'purged_count', expired_count
    );
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_applications_time_travel_retention() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_applications_time_travel_retention() TO service_role;

-- Schedule daily retention enforcement if pg_cron extension is available in this Supabase project.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'applications_time_travel_90d_retention') THEN
            PERFORM cron.unschedule('applications_time_travel_90d_retention');
        END IF;
        PERFORM cron.schedule(
            'applications_time_travel_90d_retention',
            '0 2 * * *',
            'SELECT public.enforce_applications_time_travel_retention();'
        );
    END IF;
END;
$$;
