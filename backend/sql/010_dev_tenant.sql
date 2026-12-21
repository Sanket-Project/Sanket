-- ─────────────────────────────────────────
-- DEV TENANT  (remove / replace for production)
-- ─────────────────────────────────────────

DO $$
DECLARE
    v_tenant_id UUID;
    v_owner_id  UUID;
    v_admin_id  UUID;
BEGIN
    -- Bypass RLS for seed operations
    SET LOCAL app.current_tenant_id = '';

    INSERT INTO tenants (
        slug, display_name, tier, status,
        industries, active_industry,
        max_skus, max_users, data_retention_days
    ) VALUES (
        'sanket-dev',
        'SANKET Dev Tenant',
        'enterprise',
        'active',
        ARRAY['fashion','electronics','pharma','agrocenter','hardware']::industry_code[],
        'fashion',
        999999,
        50,
        1825
    )
    ON CONFLICT (slug) DO UPDATE SET updated_at = now()
    RETURNING id INTO v_tenant_id;

    -- Owner account — password: Dev@Sanket2024!
    INSERT INTO users (
        tenant_id, email, password_hash, full_name, role, active_industry
    ) VALUES (
        v_tenant_id,
        'owner@sanket-dev.com',
        '$argon2id$v=19$m=65536,t=3,p=4$7n2vNea8F4KwlvIeY4wRYg$V3rq91v0e5q8kwuyIA0N1uG+e4rDECKJcTlql2ZQe1Y',
        'Platform Owner',
        'owner',
        'fashion'
    )
    ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()
    RETURNING id INTO v_owner_id;

    -- Admin account — password: Dev@Sanket2024!
    INSERT INTO users (
        tenant_id, email, password_hash, full_name, role, active_industry
    ) VALUES (
        v_tenant_id,
        'admin@sanket-dev.com',
        '$argon2id$v=19$m=65536,t=3,p=4$7n2vNea8F4KwlvIeY4wRYg$V3rq91v0e5q8kwuyIA0N1uG+e4rDECKJcTlql2ZQe1Y',
        'Platform Admin',
        'admin',
        'fashion'
    )
    ON CONFLICT (tenant_id, email) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now()
    RETURNING id INTO v_admin_id;

    -- Per-industry profiles with default settings
    INSERT INTO industry_profiles (tenant_id, industry, model_overrides, feature_flags)
    VALUES
        (v_tenant_id, 'fashion',     '{}', '{"markdown_optimizer": true, "assortment_planning": true}'),
        (v_tenant_id, 'electronics', '{}', '{"component_risk": true, "competitor_tracking": true}'),
        (v_tenant_id, 'pharma',      '{}', '{"gxp_mode": true, "shortage_alerts": true, "batch_tracking": true}'),
        (v_tenant_id, 'agrocenter',  '{}', '{"seasonal_replenishment": true, "weather_signals": true, "input_coverage": true}'),
        (v_tenant_id, 'hardware',    '{}', '{"supply_risk": true, "competitor_tracking": true, "safety_stock_optimizer": true}')
    ON CONFLICT (tenant_id, industry) DO NOTHING;

    RAISE NOTICE 'Dev tenant seeded: tenant_id=%, owner_id=%', v_tenant_id, v_owner_id;
END;
$$;
