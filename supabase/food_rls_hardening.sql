-- CRWO Food Section RLS Hardening (Run in Supabase SQL Editor)
-- Fixes overly permissive qual='true' policies on commerce_orders, merchant_items, and merchants
-- so users can only mutate rows they own (or admin).

-- 1. commerce_orders
DROP POLICY IF EXISTS commerce_orders_auth_all ON public.commerce_orders;
DROP POLICY IF EXISTS commerce_orders_select_party ON public.commerce_orders;
DROP POLICY IF EXISTS commerce_orders_insert_customer ON public.commerce_orders;
DROP POLICY IF EXISTS commerce_orders_update_party ON public.commerce_orders;

CREATE POLICY commerce_orders_select_party ON public.commerce_orders
  FOR SELECT TO authenticated
  USING (
    customer_id = auth.uid()
    OR merchant_id = auth.uid()
    OR rider_id = auth.uid()
    OR (status = 'ready' AND rider_id IS NULL)
    OR public.is_admin()
  );

CREATE POLICY commerce_orders_insert_customer ON public.commerce_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    customer_id = auth.uid()
    OR public.is_admin()
  );

CREATE POLICY commerce_orders_update_party ON public.commerce_orders
  FOR UPDATE TO authenticated
  USING (
    customer_id = auth.uid()
    OR merchant_id = auth.uid()
    OR rider_id = auth.uid()
    OR (status = 'ready' AND rider_id IS NULL)
    OR public.is_admin()
  )
  WITH CHECK (
    customer_id = auth.uid()
    OR merchant_id = auth.uid()
    OR rider_id = auth.uid()
    OR public.is_admin()
  );

-- 2. merchant_items
DROP POLICY IF EXISTS merchant_items_write_auth ON public.merchant_items;
DROP POLICY IF EXISTS merchant_items_write_owner ON public.merchant_items;

CREATE POLICY merchant_items_write_owner ON public.merchant_items
  FOR ALL TO authenticated
  USING (merchant_id = auth.uid() OR public.is_admin())
  WITH CHECK (merchant_id = auth.uid() OR public.is_admin());

-- 3. merchants
DROP POLICY IF EXISTS merchants_update_auth ON public.merchants;
DROP POLICY IF EXISTS merchants_update_owner ON public.merchants;

CREATE POLICY merchants_update_owner ON public.merchants
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());
