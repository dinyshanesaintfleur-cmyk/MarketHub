-- Store only the last authenticated heartbeat; visibility is restricted to existing conversation participants through the API.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS last_seen_at TEXT;
