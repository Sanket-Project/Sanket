-- SANKET Platform — Seed Data
-- Industry definitions and a dev tenant with sample users.
-- Run AFTER 003_rls_policies.sql.
-- In production, replace the dev tenant block with real onboarding.

-- ─────────────────────────────────────────
-- INDUSTRIES
-- ─────────────────────────────────────────

INSERT INTO industries (
    code,
    display_name,
    default_horizon_weeks,
    granularity_dimensions,
    required_signal_types,
    sku_attribute_schema,
    forecast_models,
    optimization_models,
    audit_level
) VALUES
(
    'fashion',
    'Apparel & Fashion',
    26,
    ARRAY['size','color','channel','region'],
    ARRAY['trend_search','social_sentiment','weather','competitor_price']::signal_type[],
    '{
        "size":        {"type": "string", "enum": ["XS","S","M","L","XL","XXL","XXXL"]},
        "color":       {"type": "string"},
        "material":    {"type": "string"},
        "season":      {"type": "string", "enum": ["SS","FW","AW","Cruise","Resort"]},
        "gender":      {"type": "string", "enum": ["mens","womens","unisex","kids"]},
        "care_label":  {"type": "string"},
        "country_of_origin": {"type": "string"}
    }'::jsonb,
    ARRAY['TimesFM','TFT','N-HiTS','LightGBM','Croston'],
    ARRAY['OR-Tools','RLlib-replenishment'],
    'standard'
),
(
    'electronics',
    'Consumer Electronics',
    12,
    ARRAY['model_year','channel','region','warranty_tier'],
    ARRAY['trend_search','competitor_price','logistics_disruption','macro_economic']::signal_type[],
    '{
        "model_year":     {"type": "integer"},
        "specs":          {"type": "object"},
        "warranty_months":{"type": "integer"},
        "component_ids":  {"type": "array", "items": {"type": "string"}},
        "energy_class":   {"type": "string"},
        "connectivity":   {"type": "array", "items": {"type": "string"}},
        "color_finish":   {"type": "string"}
    }'::jsonb,
    ARRAY['TimesFM','DeepAR','TFT','LightGBM','Chronos'],
    ARRAY['OR-Tools','RLlib-replenishment','causal-DoWhy'],
    'standard'
),
(
    'pharma',
    'Pharmaceuticals',
    52,
    ARRAY['ndc','channel','region','cold_chain'],
    ARRAY['regulatory','macro_economic','logistics_disruption','supplier_lead']::signal_type[],
    '{
        "ndc_code":           {"type": "string"},
        "dosage_form":        {"type": "string"},
        "strength":           {"type": "string"},
        "route_of_admin":     {"type": "string"},
        "controlled_substance":{"type": "boolean"},
        "therapeutic_class":  {"type": "string"},
        "requires_rx":        {"type": "boolean"},
        "storage_class":      {"type": "string", "enum": ["ambient","refrigerated","frozen","controlled_room"]}
    }'::jsonb,
    ARRAY['TFT','Croston','N-HiTS','LightGBM','Chronos'],
    ARRAY['OR-Tools','safety-stock-optimizer'],
    'gxp'
),
(
    'agrocenter',
    'Agrocenter & Farm Inputs',
    26,
    ARRAY['crop_type','region','channel','season'],
    ARRAY['weather','macro_economic','regulatory','supplier_lead']::signal_type[],
    '{
        "product_type":            {"type": "string", "enum": ["pesticide","feed","fertilizer","seed","equipment"]},
        "active_ingredient":       {"type": "string"},
        "application_method":      {"type": "string", "enum": ["foliar","soil","broadcast","drip","manual"]},
        "crop_type":               {"type": "string"},
        "storage_class":           {"type": "string", "enum": ["ambient","cool_dry","flammable","refrigerated"]},
        "regulatory_registration": {"type": "string"},
        "pack_size_kg":            {"type": "integer"}
    }'::jsonb,
    ARRAY['TimesFM','TFT','N-HiTS','LightGBM','Chronos'],
    ARRAY['OR-Tools','safety-stock-optimizer','seasonal-replenishment'],
    'standard'
),
(
    'hardware',
    'Hardware & Industrial Supply',
    16,
    ARRAY['category','region','channel','brand'],
    ARRAY['competitor_price','macro_economic','supplier_lead','logistics_disruption']::signal_type[],
    '{
        "product_type":   {"type": "string", "enum": ["tool","fastener","building_material","electrical","plumbing","paint","safety"]},
        "material":       {"type": "string"},
        "finish":         {"type": "string"},
        "dimensions":     {"type": "string"},
        "grade":          {"type": "string"},
        "voltage":        {"type": "string"},
        "power_rating_w": {"type": "integer"},
        "certification":  {"type": "string"},
        "pack_size":      {"type": "integer"}
    }'::jsonb,
    ARRAY['TimesFM','TFT','N-HiTS','LightGBM','Chronos'],
    ARRAY['OR-Tools','safety-stock-optimizer','RLlib-replenishment'],
    'standard'
)
ON CONFLICT (code) DO UPDATE SET
    display_name            = EXCLUDED.display_name,
    default_horizon_weeks   = EXCLUDED.default_horizon_weeks,
    granularity_dimensions  = EXCLUDED.granularity_dimensions,
    required_signal_types   = EXCLUDED.required_signal_types,
    sku_attribute_schema    = EXCLUDED.sku_attribute_schema,
    forecast_models         = EXCLUDED.forecast_models,
    optimization_models     = EXCLUDED.optimization_models,
    audit_level             = EXCLUDED.audit_level,
    updated_at              = now();
