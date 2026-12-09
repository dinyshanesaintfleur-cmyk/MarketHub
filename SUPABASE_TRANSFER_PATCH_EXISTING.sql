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
    'users', 'sessions', 'password_reset_tokens', 'products', 'follows',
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
