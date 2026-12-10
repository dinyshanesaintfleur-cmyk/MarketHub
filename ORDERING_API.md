# RINIVO ordering flow

RINIVO currently records **order requests**. It does not charge the customer, reserve stock, calculate delivery fees, or book a courier. The seller confirms availability and delivery or pickup details.

## Captured order data

Each order stores a stable `orderCode`, product and seller IDs, product title/category and price snapshots, quantity, currency, item subtotal, buyer name, phone, optional email, country, city, delivery address when needed, fulfillment method, buyer note, status, timestamps, and external-platform reference fields. Guest orders are allowed; their `buyerId` is `null`, but the seller can still see the contact details in **Mes commandes**.

The database schema is in `public.orders`. Apply `supabase/migrations/20261210100000_rinivo_orders.sql` to the target Supabase database before deploying the updated Edge Function. The Node and Edge APIs both expose the same routes.

## API routes

- `POST /api/orders` creates an order request. It accepts `productId`, `quantity`, `buyerName`, `buyerPhone`, `buyerEmail`, `buyerCountry`, `buyerCity`, `fulfillmentMethod` (`pickup` or `delivery`), `deliveryAddress` when delivery is selected, and `buyerNote`.
- `GET /api/orders` requires a RINIVO session and returns orders for the signed-in buyer and seller. Access is limited to the order participants.
- `POST /api/orders/:orderId/status` requires a session and lets the seller advance the order status. A signed-in buyer can cancel their own pending order.

The frontend handles the existing request guard and session cookie. A future server-to-server connector should be added on the backend with its own secret; do not expose a Supabase database credential or platform API key in the browser. For a manual bridge, sellers can export their order list as CSV from **Mes commandes**.

Statuses: `pending`, `confirmed`, `preparing`, `ready`, `completed`, `rejected`, `cancelled`. Integration fields `externalPlatform`, `externalOrderId`, and `integrationStatus` are reserved for linking a future ordering provider.
