-- Company->Restaurant Weekly Payouts with UTR & UPI Proof Photo (FIFO exact per-order attribution)
ALTER TABLE public.food_floating_cash_ledger
  ADD COLUMN IF NOT EXISTS proof_url text;

ALTER TABLE public.food_floating_cash_ledger
  DROP CONSTRAINT IF EXISTS food_floating_cash_ledger_entry_type_check;
ALTER TABLE public.food_floating_cash_ledger
  ADD CONSTRAINT food_floating_cash_ledger_entry_type_check
  CHECK (entry_type = ANY (ARRAY[
    'cod_collected'::text,
    'delivery_auto_settle'::text,
    'overdue_delivery_deduct'::text,
    'admin_manual_clear'::text,
    'merchant_direct_settle'::text,
    'company_merchant_payout'::text
  ]));
