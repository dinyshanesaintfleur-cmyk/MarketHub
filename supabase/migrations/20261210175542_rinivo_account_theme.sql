ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'classic'
  CHECK (theme IN ('classic', 'blue'));
