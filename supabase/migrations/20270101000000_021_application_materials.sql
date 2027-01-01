/*
# Migration 021: Application materials and review revisions

Draft CVs and cover letters land as pending revisions. Nothing is final
until the owner accepts a revision.

Owner-only RLS. anon revoked. Deleting a material cascades to revisions.
*/

CREATE TABLE IF NOT EXISTS public.application_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cv', 'cover_letter')),
  title TEXT NOT NULL,
  current_revision_id UUID,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'in_review', 'accepted', 'rejected', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.application_material_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id UUID NOT NULL REFERENCES public.application_materials(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  parent_revision_id UUID REFERENCES public.application_material_revisions(id) ON DELETE SET NULL,
  source TEXT NOT NULL CHECK (source IN ('generated', 'user_edit', 'regenerated')),
  content_tex TEXT NOT NULL,
  content_structured JSONB NOT NULL DEFAULT '{}'::jsonb,
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,
  needs_input JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_provider TEXT,
  model_name TEXT,
  prompt_version TEXT,
  review_state TEXT NOT NULL DEFAULT 'pending'
    CHECK (review_state IN ('pending', 'accepted', 'rejected', 'changes_requested')),
  review_comment TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.application_materials
  DROP CONSTRAINT IF EXISTS application_materials_current_revision_fk;
ALTER TABLE public.application_materials
  ADD CONSTRAINT application_materials_current_revision_fk
  FOREIGN KEY (current_revision_id)
  REFERENCES public.application_material_revisions(id)
  ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_application_materials_user_updated
  ON public.application_materials (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_application_material_revisions_material
  ON public.application_material_revisions (material_id, created_at DESC);

ALTER TABLE public.application_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_material_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_application_materials" ON public.application_materials;
CREATE POLICY "select_own_application_materials" ON public.application_materials FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_application_materials" ON public.application_materials;
CREATE POLICY "insert_own_application_materials" ON public.application_materials FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_application_materials" ON public.application_materials;
CREATE POLICY "update_own_application_materials" ON public.application_materials FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_application_materials" ON public.application_materials;
CREATE POLICY "delete_own_application_materials" ON public.application_materials FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "select_own_application_material_revisions" ON public.application_material_revisions;
CREATE POLICY "select_own_application_material_revisions" ON public.application_material_revisions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_application_material_revisions" ON public.application_material_revisions;
CREATE POLICY "insert_own_application_material_revisions" ON public.application_material_revisions FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.application_materials m
      WHERE m.id = material_id AND m.user_id = auth.uid()
    )
  );
DROP POLICY IF EXISTS "update_own_application_material_revisions" ON public.application_material_revisions;
CREATE POLICY "update_own_application_material_revisions" ON public.application_material_revisions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.application_materials FROM PUBLIC, anon;
REVOKE ALL ON public.application_material_revisions FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.application_materials TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.application_material_revisions TO authenticated;
