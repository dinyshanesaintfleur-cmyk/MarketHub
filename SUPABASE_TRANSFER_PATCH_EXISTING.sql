-- Patch non-destructif pour une base Markethub EXISTANTE.
-- Avant exécution : vérifier que le projet choisi est bien celui du compte Diny Shane,
-- sauvegarder le projet et confirmer que les 11 tables ci-dessous existent.
-- Ce script n'efface aucune ligne et ne donne aucun accès aux rôles anon/authenticated.
-- Le nouveau rôle n'a pas de mot de passe défini ici : configure son secret séparément.

BEGIN;

DO $$
DECLARE
  missing_tables text[];
BEGIN
  SELECT array_agg(required.table_name ORDER BY required.table_name)
  INTO missing_tables
  FROM unnest(ARRAY[
    'users', 'sessions', 'password_reset_tokens', 'products', 'follows',
    'conversations', 'messages', 'posts', 'post_likes', 'post_comments', 'stories'
  ]) AS required(table_name)
  WHERE to_regclass(format('public.%I', required.table_name)) IS NULL;

  IF missing_tables IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing to patch a non-Markethub schema. Missing tables: %', array_to_string(missing_tables, ', ');
  END IF;
END
$$;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_seen_at TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS theme TEXT NOT NULL DEFAULT 'classic' CHECK (theme IN ('classic', 'blue'));

CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  product_id TEXT REFERENCES public.products(id) ON DELETE SET NULL,
  seller_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  buyer_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  seller_name TEXT NOT NULL,
  product_title TEXT NOT NULL,
  product_category TEXT NOT NULL,
  unit_price DOUBLE PRECISION NOT NULL CHECK (unit_price > 0),
  currency TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  subtotal DOUBLE PRECISION NOT NULL CHECK (subtotal >= 0),
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL DEFAULT '',
  buyer_phone TEXT NOT NULL,
  buyer_country TEXT NOT NULL,
  buyer_city TEXT NOT NULL,
  delivery_address TEXT NOT NULL DEFAULT '',
  fulfillment_method TEXT NOT NULL CHECK (fulfillment_method IN ('pickup', 'delivery')),
  buyer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'preparing', 'ready', 'completed', 'rejected', 'cancelled')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  external_platform TEXT NOT NULL DEFAULT '',
  external_order_id TEXT NOT NULL DEFAULT '',
  integration_status TEXT NOT NULL DEFAULT 'not_connected' CHECK (integration_status IN ('not_connected', 'queued', 'synced', 'failed'))
);
CREATE INDEX IF NOT EXISTS orders_seller_created_idx ON public.orders (seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_buyer_created_idx ON public.orders (buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_integration_status_idx ON public.orders (integration_status, created_at);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'markethub_runtime') THEN
    CREATE ROLE markethub_runtime
      LOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END
$$;

GRANT CONNECT ON DATABASE postgres TO markethub_runtime;
GRANT USAGE ON SCHEMA public TO markethub_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.users,
  public.sessions,
  public.password_reset_tokens,
  public.products,
  public.orders,
  public.follows,
  public.conversations,
  public.messages,
  public.posts,
  public.post_likes,
  public.post_comments,
  public.stories
TO markethub_runtime;

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'sessions', 'password_reset_tokens', 'products', 'orders', 'follows',
    'conversations', 'messages', 'posts', 'post_likes', 'post_comments', 'stories'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS markethub_runtime_access ON public.%I', table_name);
    EXECUTE format(
      'CREATE POLICY markethub_runtime_access ON public.%I FOR ALL TO markethub_runtime USING (true) WITH CHECK (true)',
      table_name
    );
  END LOOP;
END
$$;

COMMIT;
