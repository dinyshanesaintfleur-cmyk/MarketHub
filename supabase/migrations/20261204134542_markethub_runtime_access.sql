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
    'users', 'sessions', 'password_reset_tokens', 'products', 'follows',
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
