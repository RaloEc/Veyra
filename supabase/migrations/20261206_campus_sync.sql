-- Migration: campus_sync
-- Adds tables to link university campus (Moodle/EVAUG) courses and activities to Veyra events & reminders.

CREATE TABLE IF NOT EXISTS public.campus_course_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_name TEXT NOT NULL,
  event_id TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  match_source TEXT NOT NULL DEFAULT 'auto_high',
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, institution_id, course_id)
);

CREATE TABLE IF NOT EXISTS public.campus_item_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  course_event_id TEXT,
  deadline_event_id TEXT,
  reminder_map JSONB NOT NULL DEFAULT '{}'::jsonb,
  item_type TEXT NOT NULL,
  title TEXT NOT NULL,
  due_date_iso TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  source_url TEXT,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, institution_id, external_id)
);

CREATE INDEX IF NOT EXISTS idx_campus_course_links_user_inst
  ON public.campus_course_links (user_id, institution_id);

CREATE INDEX IF NOT EXISTS idx_campus_course_links_user_event
  ON public.campus_course_links (user_id, event_id);

CREATE INDEX IF NOT EXISTS idx_campus_item_links_user_inst
  ON public.campus_item_links (user_id, institution_id);

ALTER TABLE public.campus_course_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campus_item_links ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_course_links' AND policyname = 'Users can select own campus_course_links'
  ) THEN
    CREATE POLICY "Users can select own campus_course_links"
      ON public.campus_course_links FOR SELECT
      USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_course_links' AND policyname = 'Users can insert own campus_course_links'
  ) THEN
    CREATE POLICY "Users can insert own campus_course_links"
      ON public.campus_course_links FOR INSERT
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_course_links' AND policyname = 'Users can update own campus_course_links'
  ) THEN
    CREATE POLICY "Users can update own campus_course_links"
      ON public.campus_course_links FOR UPDATE
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_course_links' AND policyname = 'Users can delete own campus_course_links'
  ) THEN
    CREATE POLICY "Users can delete own campus_course_links"
      ON public.campus_course_links FOR DELETE
      USING (auth.uid() = user_id);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_item_links' AND policyname = 'Users can select own campus_item_links'
  ) THEN
    CREATE POLICY "Users can select own campus_item_links"
      ON public.campus_item_links FOR SELECT
      USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_item_links' AND policyname = 'Users can insert own campus_item_links'
  ) THEN
    CREATE POLICY "Users can insert own campus_item_links"
      ON public.campus_item_links FOR INSERT
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_item_links' AND policyname = 'Users can update own campus_item_links'
  ) THEN
    CREATE POLICY "Users can update own campus_item_links"
      ON public.campus_item_links FOR UPDATE
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'campus_item_links' AND policyname = 'Users can delete own campus_item_links'
  ) THEN
    CREATE POLICY "Users can delete own campus_item_links"
      ON public.campus_item_links FOR DELETE
      USING (auth.uid() = user_id);
  END IF;
END $$;
