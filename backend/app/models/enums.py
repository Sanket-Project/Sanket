from __future__ import annotations

import enum


class IndustryCode(str, enum.Enum):
    fashion = "fashion"
    electronics = "electronics"
    pharma = "pharma"
    agrocenter = "agrocenter"
    hardware = "hardware"


class TenantTier(str, enum.Enum):
    growth = "growth"
    scale = "scale"
    enterprise = "enterprise"


class TenantStatus(str, enum.Enum):
    trial = "trial"
    active = "active"
    suspended = "suspended"
    cancelled = "cancelled"


class UserRole(str, enum.Enum):
    owner = "owner"
    admin = "admin"
    analyst = "analyst"
    viewer = "viewer"
    api_service = "api_service"


class ProductStatus(str, enum.Enum):
    active = "active"
    discontinued = "discontinued"
    seasonal = "seasonal"
    clearance = "clearance"
    pre_launch = "pre_launch"


class SignalType(str, enum.Enum):
    weather = "weather"
    trend_search = "trend_search"
    social_sentiment = "social_sentiment"
    competitor_price = "competitor_price"
    macro_economic = "macro_economic"
    regulatory = "regulatory"
    supplier_lead = "supplier_lead"
    logistics_disruption = "logistics_disruption"


class SignalStatus(str, enum.Enum):
    pending = "pending"
    validated = "validated"
    rejected = "rejected"
    expired = "expired"


class GxPBatchStatus(str, enum.Enum):
    quarantine = "quarantine"
    released = "released"
    rejected = "rejected"
    recalled = "recalled"
    expired = "expired"


class ForecastRunStatus(str, enum.Enum):
    pending = "pending"
    running = "running"
    completed = "completed"
    failed = "failed"


class TrendSignalSource(str, enum.Enum):
    fred = "fred"
    google_trends = "google_trends"
    reddit = "reddit"
    twitter = "twitter"
    news_api = "news_api"
    rss = "rss"
    pinterest = "pinterest"
    tiktok = "tiktok"
    instagram = "instagram"
    weather = "weather"
    competitor_price = "competitor_price"
    fda = "fda"
    logistics = "logistics"
    synthetic = "synthetic"


class TrendSignalKind(str, enum.Enum):
    economic_indicator = "economic_indicator"
    social_buzz = "social_buzz"
    search_interest = "search_interest"
    news_sentiment = "news_sentiment"
    commodity_price = "commodity_price"


class AlertSeverity(str, enum.Enum):
    info = "info"
    warning = "warning"
    critical = "critical"


class AlertStatus(str, enum.Enum):
    open = "open"
    acknowledged = "acknowledged"
    resolved = "resolved"
    suppressed = "suppressed"
