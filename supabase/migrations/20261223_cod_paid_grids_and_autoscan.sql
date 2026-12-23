-- CRWO Food COD & Paid Verification Grids, Direct Settlement Offset, Autoscan & Rider Blocks
-- Applied to project fkwncejhcahnqfmvbban

ALTER TABLE public.commerce_orders
  ADD COLUMN IF NOT EXISTS payment_verified_by_merchant boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS payment_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS cod_settlement_status text NOT NULL DEFAULT 'unpaid',
  ADD COLUMN IF NOT EXISTS cod_collected_by text,
  ADD COLUMN IF NOT EXISTS cod_payment_date timestamptz,
  ADD COLUMN IF NOT EXISTS cod_confirmed_by_merchant boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cod_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS cod_utr_no text,
  ADD COLUMN IF NOT EXISTS cod_proof_url text;

ALTER TABLE public.commerce_orders
  DROP CONSTRAINT IF EXISTS commerce_orders_cod_settlement_status_check;
ALTER TABLE public.commerce_orders
  ADD CONSTRAINT commerce_orders_cod_settlement_status_check
  CHECK (cod_settlement_status = ANY (ARRAY['unpaid'::text, 'paid'::text]));

ALTER TABLE public.commerce_orders
  DROP CONSTRAINT IF EXISTS commerce_orders_cod_collected_by_check;
ALTER TABLE public.commerce_orders
  ADD CONSTRAINT commerce_orders_cod_collected_by_check
  CHECK (cod_collected_by IS NULL OR cod_collected_by = ANY (ARRAY['company'::text, 'customer'::text, 'rider_hand_cash'::text]));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS food_cod_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS food_id_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS food_blocked_reason text;

ALTER TABLE public.food_floating_cash_ledger
  DROP CONSTRAINT IF EXISTS food_floating_cash_ledger_entry_type_check;
ALTER TABLE public.food_floating_cash_ledger
  ADD CONSTRAINT food_floating_cash_ledger_entry_type_check
  CHECK (entry_type = ANY (ARRAY[
    'cod_collected'::text,
    'delivery_auto_settle'::text,
    'overdue_delivery_deduct'::text,
    'admin_manual_clear'::text,
    'merchant_direct_settle'::text
  ]));

CREATE UNIQUE INDEX IF NOT EXISTS uq_food_ledger_merchant_direct_settle
  ON public.food_floating_cash_ledger (order_id)
  WHERE entry_type = 'merchant_direct_settle' AND order_id IS NOT NULL;
