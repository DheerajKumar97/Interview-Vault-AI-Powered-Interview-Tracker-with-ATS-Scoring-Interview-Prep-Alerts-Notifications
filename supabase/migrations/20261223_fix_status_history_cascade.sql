-- Fix foreign key constraint on public.status_history so deleting an application
-- automatically removes its status history records.
ALTER TABLE public.status_history
    DROP CONSTRAINT IF EXISTS status_history_application_id_fkey;

ALTER TABLE public.status_history
    ADD CONSTRAINT status_history_application_id_fkey
    FOREIGN KEY (application_id)
    REFERENCES public.applications(id)
    ON DELETE CASCADE;
