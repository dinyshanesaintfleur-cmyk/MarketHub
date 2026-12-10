-- Full initial setup for a fresh, dedicated Markethub Supabase project.
-- Do NOT run over an existing populated project. For that case inspect first and use SUPABASE_TRANSFER_PATCH_EXISTING.sql.
-- The role password is intentionally not set in SQL; store it separately.

-- Markethub PostgreSQL schema for the project selected in Supabase Studio.
-- Run this once in SQL Editor before importing data with scripts/migrate-sqlite-to-supabase.mjs.
-- RLS is enabled and no Data API grants/policies are added: the app uses its private Node API.

BEGIN;

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  country TEXT NOT NULL,
  account_type TEXT NOT NULL DEFAULT 'buyer' CHECK (account_type IN ('buyer', 'seller')),
  discoverable SMALLINT NOT NULL DEFAULT 1 CHECK (discoverable IN (0, 1)),
  show_country SMALLINT NOT NULL DEFAULT 1 CHECK (show_country IN (0, 1)),
  message_permission TEXT NOT NULL DEFAULT 'everyone' CHECK (message_permission IN ('everyone', 'following', 'nobody')),
  theme TEXT NOT NULL DEFAULT 'classic' CHECK (theme IN ('classic', 'blue')),
  created_at TEXT NOT NULL,
  is_demo SMALLINT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_uidx ON public.users (lower(email));

CREATE TABLE IF NOT EXISTS public.sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON public.sessions (user_id);

CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx ON public.password_reset_tokens (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS password_reset_tokens_expiry_idx ON public.password_reset_tokens (expires_at);

CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL CHECK (price > 0),
  currency TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  is_demo SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS products_created_idx ON public.products (created_at DESC);
CREATE INDEX IF NOT EXISTS products_country_idx ON public.products (country);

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

CREATE TABLE IF NOT EXISTS public.follows (
  follower_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  followed_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);

CREATE TABLE IF NOT EXISTS public.conversations (
  id TEXT PRIMARY KEY,
  participant_a TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  participant_b TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  UNIQUE (participant_a, participant_b),
  CHECK (participant_a < participant_b)
);

CREATE TABLE IF NOT EXISTS public.messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON public.messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS public.posts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  caption TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_created_idx ON public.posts (created_at DESC);

CREATE TABLE IF NOT EXISTS public.post_likes (
  post_id TEXT NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.post_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS post_comments_idx ON public.post_comments (post_id, created_at);

CREATE TABLE IF NOT EXISTS public.stories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  caption TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  is_demo SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS stories_expiry_idx ON public.stories (expires_at DESC);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

COMMIT;


-- Dedicated private API role. Do not grant this role to anon/authenticated or expose it through PostgREST.
-- Authorization remains in the Node API; RLS grants access only to this server-side login.
BEGIN;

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
  v_table_name text;
BEGIN
  FOREACH v_table_name IN ARRAY ARRAY[
    'users', 'sessions', 'password_reset_tokens', 'products', 'orders', 'follows',
    'conversations', 'messages', 'posts', 'post_likes', 'post_comments', 'stories'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS markethub_runtime_access ON public.%I', v_table_name);
    EXECUTE format(
      'CREATE POLICY markethub_runtime_access ON public.%I FOR ALL TO markethub_runtime USING (true) WITH CHECK (true)',
      v_table_name
    );
  END LOOP;
END
$$;

COMMIT;


-- Store only the last authenticated heartbeat; visibility is restricted to existing conversation participants through the API.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_seen_at TEXT;
