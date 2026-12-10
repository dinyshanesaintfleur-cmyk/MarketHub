-- Persist buyer order requests with the product and contact details needed by a future order connector.
BEGIN;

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

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.orders FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.orders TO markethub_runtime;
DROP POLICY IF EXISTS markethub_runtime_access ON public.orders;
CREATE POLICY markethub_runtime_access ON public.orders
  FOR ALL TO markethub_runtime USING (true) WITH CHECK (true);

COMMIT;
