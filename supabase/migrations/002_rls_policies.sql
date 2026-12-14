-- ==============================================================================
-- PEHCHAAN RESTAURANT OS — ROW LEVEL SECURITY (RLS) POLICIES
-- Enforces strict tenant isolation at the database layer in Supabase / PostgreSQL.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.actor_profile_id() RETURNS UUID AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_profile_id', true), '')::uuid,
    NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
  );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION public.is_super_admin() RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = public.actor_profile_id()
      AND is_super_admin = TRUE
      AND is_active = TRUE
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.has_restaurant_access(target_restaurant_id UUID) RETURNS BOOLEAN AS $$
  SELECT public.is_super_admin() OR EXISTS (
    SELECT 1 FROM memberships m
    JOIN profiles p ON p.id = m.profile_id
    WHERE m.restaurant_id = target_restaurant_id
      AND m.profile_id = public.actor_profile_id()
      AND m.is_active = TRUE
      AND p.is_active = TRUE
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE addons ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE occupancy_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Public read access for active restaurant storefront & menu
DROP POLICY IF EXISTS public_read_active_restaurants ON restaurants;
CREATE POLICY public_read_active_restaurants ON restaurants
  FOR SELECT USING (status = 'ACTIVE' OR public.has_restaurant_access(id));

DROP POLICY IF EXISTS super_admin_manage_restaurants ON restaurants;
CREATE POLICY super_admin_manage_restaurants ON restaurants
  FOR ALL USING (public.is_super_admin() OR public.has_restaurant_access(id));

-- Tenant-scoped policies
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'restaurant_settings',
    'subscriptions',
    'memberships',
    'staff',
    'menu_categories',
    'menu_items',
    'menu_variants',
    'addons',
    'restaurant_tables',
    'occupancy_sessions',
    'customers',
    'orders',
    'order_items',
    'order_status_history',
    'payments',
    'service_requests',
    'reservations',
    'suppliers',
    'inventory_items',
    'stock_movements',
    'recipes',
    'recipe_ingredients',
    'offers',
    'support_requests'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL USING (public.has_restaurant_access(restaurant_id)) WITH CHECK (public.has_restaurant_access(restaurant_id))',
      tbl
    );
  END LOOP;
END $$;

DROP POLICY IF EXISTS audit_logs_isolation_policy ON audit_logs;
CREATE POLICY audit_logs_isolation_policy ON audit_logs
  FOR SELECT USING (
    public.is_super_admin()
    OR (restaurant_id IS NOT NULL AND public.has_restaurant_access(restaurant_id))
  );
