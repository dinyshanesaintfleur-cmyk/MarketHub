-- Store each member's saved products in their Rinivo account.
BEGIN;

CREATE TABLE IF NOT EXISTS public.product_favorites (
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, product_id)
);

CREATE INDEX IF NOT EXISTS product_favorites_user_created_idx
  ON public.product_favorites (user_id, created_at DESC);

ALTER TABLE public.product_favorites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_favorites FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.product_favorites TO markethub_runtime;
DROP POLICY IF EXISTS markethub_runtime_access ON public.product_favorites;
CREATE POLICY markethub_runtime_access ON public.product_favorites
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);

COMMIT;
