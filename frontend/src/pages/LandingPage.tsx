import React, { useState, useEffect, useRef } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuthStore } from "@/stores/auth";
import { useIndustryStore } from "@/stores/industry";
import axios from "axios";
import toast from "react-hot-toast";
import { X, ArrowRight, Check, Sparkles, RefreshCw, Sprout } from "lucide-react";
import "@/styles/landing.css";

type IndustryTab = "fashion" | "electronics" | "pharma" | "agrocenter";

const TAB_TITLE: Record<IndustryTab, string> = {
  fashion: "apparel-fashion",
  electronics: "consumer-electronics",
  pharma: "pharmaceuticals",
  agrocenter: "agrocenter-inputs",
};

/* Count-up stat that animates when scrolled into view */
const Stat = ({ to, decimals = 0, suffix = "", label }: { to: number; decimals?: number; suffix?: string; label: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [val, setVal] = useState(0);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !done.current) {
          done.current = true;
          const start = performance.now();
          const dur = 1500;
          const tick = (now: number) => {
            const p = Math.min((now - start) / dur, 1);
            const eased = 1 - Math.pow(1 - p, 3);
            setVal(to * eased);
            if (p < 1) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }
      },
      { threshold: 0.4 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [to]);

  return (
    <div className="stat" ref={ref}>
      <div className="stat-v">{val.toFixed(decimals)}{suffix}</div>
      <div className="stat-l">{label}</div>
    </div>
  );
};

export const LandingPage = () => {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const login = useAuthStore((s) => s.login);
  const setIndustry = useIndustryStore((s) => s.setIndustry);

  const [activeTab, setActiveTab] = useState<IndustryTab>("fashion");

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<"book" | "sandbox">("book");

  const [leadForm, setLeadForm] = useState({
    name: "",
    email: "",
    company: "",
    industry: "fashion",
    tier: "growth",
    message: "",
  });
  const [formLoading, setFormLoading] = useState(false);
  const [formSuccess, setFormSuccess] = useState(false);
  const [launchLoading, setLaunchLoading] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [scrolled, setScrolled] = useState(false);

  const dashRef = useRef<HTMLDivElement>(null);
  const scopeRef = useRef<HTMLDivElement>(null);

  // Navbar scroll state
  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 50);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Scroll-reveal: toggle `.vis` on every `.rv` element as it enters the viewport
  useEffect(() => {
    const root = scopeRef.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>(".rv"));
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("vis");
            obs.unobserve(e.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  // 3D mouse-tilt on the hero dashboard
  const handleTilt = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = dashRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--ry", `${px * 12}deg`);
    el.style.setProperty("--rx", `${-py * 10}deg`);
  };
  const resetTilt = () => {
    const el = dashRef.current;
    if (!el) return;
    el.style.setProperty("--ry", "0deg");
    el.style.setProperty("--rx", "0deg");
  };

  const openDemoModal = (type: "book" | "sandbox") => {
    setModalType(type);
    setIsModalOpen(true);
    setFormSuccess(false);
  };

  const handleBookDemoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormLoading(true);
    try {
      await axios.post("/api/v1/demo-requests", leadForm);
      setFormSuccess(true);
      toast.success("Demo request submitted successfully!");
      setLeadForm({ name: "", email: "", company: "", industry: "fashion", tier: "growth", message: "" });
    } catch {
      toast.error("Failed to submit request. Please try again.");
    } finally {
      setFormLoading(false);
    }
  };

  const handleLaunchSandbox = async (industryCode: IndustryTab) => {
    setLaunchLoading(true);
    try {
      await login({
        tenant_slug: "prisma-dev",
        email: "owner@prisma-dev.com",
        password: "Dev@Prisma2024!",
      });
      setIndustry(industryCode);
      toast.success(`Sandbox launched for ${industryCode.toUpperCase()}!`);
      setIsModalOpen(false);
      navigate("/workspace", { replace: true });
    } catch {
      toast.error("Could not launch sandbox. Check if backend is running.");
    } finally {
      setLaunchLoading(false);
    }
  };

  const toggleFaq = (index: number) => setOpenFaq(openFaq === index ? null : index);

  return (
    <div className="landing-scope" ref={scopeRef}>
      {/* ═══════════════════════════════════════════════════ NAV */}
      <nav className={scrolled ? "nav-scrolled" : ""}>
        <div className="nav-in">
          <Link to="/" className="nav-logo">
            <svg className="nav-logo-mark" viewBox="0 0 32 32" fill="none">
              <defs>
                <linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#5b8def" />
                  <stop offset="50%" stopColor="#8b5cf6" />
                  <stop offset="100%" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
              <path d="M16 3 L28 10 L28 22 L16 29 L4 22 L4 10 Z" stroke="url(#lg1)" strokeWidth="2" strokeLinejoin="round" />
              <path d="M16 3 L16 29 M4 10 L28 22 M28 10 L4 22" stroke="url(#lg1)" strokeWidth="1" opacity=".5" />
            </svg>
            <span>PRISMA</span>
          </Link>
          <ul className="nav-links">
            <li><a href="#industries">Industries</a></li>
            <li><a href="#platform">Platform</a></li>
            <li><a href="#pricing">Pricing</a></li>
            <li><a href="#faq">FAQ</a></li>
          </ul>
          <div className="nav-cta">
            {isAuthenticated ? (
              <Link to="/workspace" className="btn btn-primary">Go to Workspace</Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost">Sign in</Link>
                <button onClick={() => openDemoModal("book")} className="btn btn-primary">Request Demo</button>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* ═══════════════════════════════════════════════════ HERO */}
      <section className="hero">
        <div className="hero-bg">
          <div className="orb o1"></div>
          <div className="orb o2"></div>
          <div className="orb o3"></div>
        </div>
        <div className="hero-in">
          <div className="hero-content">
            <div className="eyebrow">
              <span style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: "var(--blue)", boxShadow: "0 0 8px var(--blue)" }} className="pulse"></span>
              Enterprise Predictive Intelligence Platform
            </div>
            <h1 className="hero-ttl">One Platform.<br />Every Industry.<br /><span className="gtext">Infinite Foresight.</span></h1>
            <p className="hero-sub">PRISMA is the unified predictive analytics &amp; supply chain optimization layer for global enterprises. Industry-tuned forecasting for Fashion, Electronics, Pharma, and Agricultural Inputs — configured to your vertical in minutes.</p>
            <div className="hero-acts">
              <button onClick={() => openDemoModal("sandbox")} className="btn btn-primary btn-lg">
                <Sparkles size={16} /> See a Live Demo
              </button>
              <button onClick={() => openDemoModal("book")} className="btn btn-outline btn-lg">
                Book a Briefing
              </button>
            </div>
            <div className="hero-meta">
              <div className="hero-meta-item"><span className="hero-meta-dot"></span>SOC 2 Type II</div>
              <div className="hero-meta-item"><span className="hero-meta-dot" style={{ background: "var(--i-pharma)", boxShadow: "0 0 8px var(--i-pharma)" }}></span>HIPAA &amp; GxP-ready</div>
              <div className="hero-meta-item"><span className="hero-meta-dot" style={{ background: "var(--violet)", boxShadow: "0 0 8px var(--violet)" }}></span>99.99% SLA</div>
            </div>
          </div>

          {/* Interactive 3D Industry Dashboard */}
          <div className="hero-vis" onMouseMove={handleTilt} onMouseLeave={resetTilt}>
            <div className="dash-shell" ref={dashRef}>
              <div className="dash-bar">
                <div className="dots"><span></span><span></span><span></span></div>
                <div className="dash-title">prisma.app / <strong>workspace</strong> / <span>{TAB_TITLE[activeTab]}</span></div>
              </div>
              <div className="ind-tabs" role="tablist">
                <button className={`ind-tab ${activeTab === "fashion" ? "active" : ""}`} data-ind="fashion" onClick={() => setActiveTab("fashion")}><span className="tdot"></span>Fashion</button>
                <button className={`ind-tab ${activeTab === "electronics" ? "active" : ""}`} data-ind="electronics" onClick={() => setActiveTab("electronics")}><span className="tdot"></span>Electronics</button>
                <button className={`ind-tab ${activeTab === "pharma" ? "active" : ""}`} data-ind="pharma" onClick={() => setActiveTab("pharma")}><span className="tdot"></span>Pharma</button>
                <button className={`ind-tab ${activeTab === "agrocenter" ? "active" : ""}`} data-ind="agrocenter" onClick={() => setActiveTab("agrocenter")}><span className="tdot"></span>Agrocenter</button>
              </div>
              <div className="dash-body">
                {activeTab === "fashion" && (
                  <div className="dash-section active">
                    <div className="kpi-row">
                      <div className="kpi"><div className="kpi-l">Sell-Through</div><div className="kpi-v" style={{ color: "var(--i-fashion-l)" }}>94.2%</div><div className="kpi-d">↑ 12.4 pp vs LY</div></div>
                      <div className="kpi"><div className="kpi-l">Markdown Rate</div><div className="kpi-v" style={{ color: "var(--i-pharma-l)" }}>−38%</div><div className="kpi-d">$1.2M margin saved</div></div>
                      <div className="kpi"><div className="kpi-l">Forecast MAPE</div><div className="kpi-v">5.8%</div><div className="kpi-d">SKU-level, weekly</div></div>
                    </div>
                    <div className="chart-wrap">
                      <svg viewBox="0 0 400 90" preserveAspectRatio="none">
                        <defs><linearGradient id="cg-f" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ec4899" stopOpacity=".45" /><stop offset="100%" stopColor="#ec4899" stopOpacity="0" /></linearGradient></defs>
                        <path d="M0 70 C30 60 50 72 80 56 C110 42 130 50 160 32 C190 14 220 24 250 18 C280 12 305 26 335 20 C358 16 378 28 400 22 L400 90 L0 90Z" fill="url(#cg-f)" />
                        <path d="M0 70 C30 60 50 72 80 56 C110 42 130 50 160 32 C190 14 220 24 250 18 C280 12 305 26 335 20 C358 16 378 28 400 22" fill="none" stroke="#ec4899" strokeWidth="1.8" />
                        <circle cx="400" cy="22" r="4" fill="#ec4899" />
                      </svg>
                    </div>
                    <div className="row-hd"><span>Trending SKUs · Regional</span><span>Signal</span></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--i-fashion)" }}></div><div className="r-txt"><div className="r-name">Wide-Leg Linen Trouser</div><div className="r-det">SKU-4821 · NYC, LA, Miami</div></div><div className="r-val" style={{ color: "var(--i-fashion-l)" }}>↑ 89%</div><div className="pill p-hot">HOT</div></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--cyan)" }}></div><div className="r-txt"><div className="r-name">Oversized Denim Jacket</div><div className="r-det">SKU-2204 · Global</div></div><div className="r-val" style={{ color: "var(--cyan)" }}>↑ 67%</div><div className="pill p-rising">RISING</div></div>
                  </div>
                )}

                {activeTab === "electronics" && (
                  <div className="dash-section active">
                    <div className="kpi-row">
                      <div className="kpi"><div className="kpi-l">NPI Ramp Accuracy</div><div className="kpi-v" style={{ color: "var(--i-electronics-l)" }}>96.1%</div><div className="kpi-d">vs 71% baseline</div></div>
                      <div className="kpi"><div className="kpi-l">DOI Reduction</div><div className="kpi-v" style={{ color: "var(--i-pharma-l)" }}>−24%</div><div className="kpi-d">days inventory on-hand</div></div>
                      <div className="kpi"><div className="kpi-l">BOM Risk</div><div className="kpi-v" style={{ color: "var(--amber)" }}>Low</div><div className="kpi-d">3 components flagged</div></div>
                    </div>
                    <div className="chart-wrap">
                      <svg viewBox="0 0 400 90" preserveAspectRatio="none">
                        <defs><linearGradient id="cg-e" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#06b6d4" stopOpacity=".45" /><stop offset="100%" stopColor="#06b6d4" stopOpacity="0" /></linearGradient></defs>
                        <path d="M0 78 C25 75 50 65 80 50 C110 38 135 25 165 20 C195 18 220 22 250 28 C280 35 305 30 335 24 C360 19 380 26 400 30 L400 90 L0 90Z" fill="url(#cg-e)" />
                        <path d="M0 78 C25 75 50 65 80 50 C110 38 135 25 165 20 C195 18 220 22 250 28 C280 35 305 30 335 24 C360 19 380 26 400 30" fill="none" stroke="#06b6d4" strokeWidth="1.8" />
                        <circle cx="400" cy="30" r="4" fill="#06b6d4" />
                      </svg>
                    </div>
                    <div className="row-hd"><span>Product Lines · Lifecycle Stage</span><span>Outlook</span></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--cyan)" }}></div><div className="r-txt"><div className="r-name">Pro Series Laptop · Q3 NPI</div><div className="r-det">SKU-LP14X · 8 channels</div></div><div className="r-val" style={{ color: "var(--cyan)" }}>+38%</div><div className="pill p-rising">RAMP</div></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--i-pharma)" }}></div><div className="r-txt"><div className="r-name">Earbuds Gen-3</div><div className="r-det">SKU-EB30 · End of Life</div></div><div className="r-val" style={{ color: "var(--t3)" }}>Steady</div><div className="pill p-ok">CLEARED</div></div>
                  </div>
                )}

                {activeTab === "pharma" && (
                  <div className="dash-section active">
                    <div className="kpi-row">
                      <div className="kpi"><div className="kpi-l">Shortage Deficit</div><div className="kpi-v" style={{ color: "var(--i-pharma-l)" }}>0%</div><div className="kpi-d">Perfect SLA, 24w out</div></div>
                      <div className="kpi"><div className="kpi-l">Cold-Chain Violations</div><div className="kpi-v" style={{ color: "var(--i-pharma-l)" }}>0</div><div className="kpi-d">241 batches traced</div></div>
                      <div className="kpi"><div className="kpi-l">Safety Stock</div><div className="kpi-v">99.8%</div><div className="kpi-d">Optimal compliance</div></div>
                    </div>
                    <div className="chart-wrap">
                      <svg viewBox="0 0 400 90" preserveAspectRatio="none">
                        <defs><linearGradient id="cg-p" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10b981" stopOpacity=".45" /><stop offset="100%" stopColor="#10b981" stopOpacity="0" /></linearGradient></defs>
                        <path d="M0 60 C30 50 60 55 90 40 C120 25 150 15 180 20 C210 25 240 38 270 30 C300 22 330 14 360 8 C375 5 385 12 400 10 L400 90 L0 90Z" fill="url(#cg-p)" />
                        <path d="M0 60 C30 50 60 55 90 40 C120 25 150 15 180 20 C210 25 240 38 270 30 C300 22 330 14 360 8 C375 5 385 12 400 10" fill="none" stroke="#10b981" strokeWidth="1.8" />
                        <circle cx="400" cy="10" r="4" fill="#10b981" />
                      </svg>
                    </div>
                    <div className="row-hd"><span>Batch Lots · Traceability</span><span>Compliance</span></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--i-pharma)" }}></div><div className="r-txt"><div className="r-name">Insulin Glargine · Lot B229</div><div className="r-det">2-8°C refrigerated storage</div></div><div className="r-val" style={{ color: "var(--i-pharma-l)" }}>Traced</div><div className="pill p-ok">RELEASED</div></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--amber)" }}></div><div className="r-txt"><div className="r-name">Amoxicillin Capsule · Lot A481</div><div className="r-det">Ambient storage</div></div><div className="r-val" style={{ color: "var(--amber)" }}>Inspection</div><div className="pill p-watch">QA HOLD</div></div>
                  </div>
                )}

                {activeTab === "agrocenter" && (
                  <div className="dash-section active">
                    <div className="kpi-row">
                      <div className="kpi"><div className="kpi-l">Pre-Planting Fill</div><div className="kpi-v" style={{ color: "var(--i-agro-l)" }}>97.4%</div><div className="kpi-d">seasonal peak ready</div></div>
                      <div className="kpi"><div className="kpi-l">Weather Signals</div><div className="kpi-v" style={{ color: "var(--cyan)" }}>128</div><div className="kpi-d">active region feeds</div></div>
                      <div className="kpi"><div className="kpi-l">Reg. Compliance</div><div className="kpi-v" style={{ color: "var(--i-agro-l)" }}>100%</div><div className="kpi-d">EPA label validated</div></div>
                    </div>
                    <div className="chart-wrap">
                      <svg viewBox="0 0 400 90" preserveAspectRatio="none">
                        <defs><linearGradient id="cg-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#22c55e" stopOpacity=".45" /><stop offset="100%" stopColor="#22c55e" stopOpacity="0" /></linearGradient></defs>
                        <path d="M0 76 C40 72 70 40 110 24 C150 10 175 14 200 30 C230 50 255 70 290 64 C320 58 350 66 400 70 L400 90 L0 90Z" fill="url(#cg-a)" />
                        <path d="M0 76 C40 72 70 40 110 24 C150 10 175 14 200 30 C230 50 255 70 290 64 C320 58 350 66 400 70" fill="none" stroke="#22c55e" strokeWidth="1.8" />
                        <circle cx="110" cy="24" r="4" fill="#22c55e" />
                      </svg>
                    </div>
                    <div className="row-hd"><span>Input Categories · Season</span><span>Signal</span></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--i-agro)" }}></div><div className="r-txt"><div className="r-name">Nitrogen Fertilizer Blend</div><div className="r-det">SKU-NF40 · Midwest belt</div></div><div className="r-val" style={{ color: "var(--i-agro-l)" }}>↑ 74%</div><div className="pill p-hot">PEAK</div></div>
                    <div className="row-item"><div className="rdot" style={{ background: "var(--cyan)" }}></div><div className="r-txt"><div className="r-name">Hybrid Corn Seed</div><div className="r-det">SKU-CS12 · Pre-planting</div></div><div className="r-val" style={{ color: "var(--cyan)" }}>↑ 52%</div><div className="pill p-rising">RISING</div></div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ TRUST MARQUEE */}
      <section className="trust">
        <div className="trust-in">
          <div className="trust-lbl">Trusted by global market leaders</div>
          <div className="trust-track-wrap">
            <div className="trust-logos">
              {[...Array(2)].flatMap((_, dup) =>
                ["LUMINOUS RETAIL", "NEXUS BIO", "AURA APPAREL", "VOLT ELECTRONICS", "TERRA AGRO", "MERIDIAN PHARMA"].map((n) => (
                  <span className="tlogo" key={`${dup}-${n}`}>{n}</span>
                )),
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ STATS BAND */}
      <section className="stats">
        <div className="stats-in">
          <Stat to={94.2} decimals={1} suffix="%" label="Avg forecast accuracy" />
          <Stat to={38} suffix="%" label="Markdown reduction" />
          <Stat to={4} label="Industry verticals" />
          <Stat to={300} suffix="+" label="Enterprise integrations" />
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ INDUSTRIES */}
      <section id="industries">
        <div className="container">
          <div className="sec-hd rv">
            <div className="eyebrow violet">Core Modules</div>
            <h2 className="sec-ttl">Tuned for your <span className="gtext">industry vertical.</span></h2>
            <p className="sec-sub">Generic algorithms fall short. PRISMA deploys industry-specialized neural architectures built specifically to address the unique dynamics of your operations.</p>
          </div>
          <div className="ind-grid">
            <div className="ind-card rv" data-ind="fashion">
              <div className="ind-card-bg" style={{ backgroundImage: "url('/assets/fashion_bg.png')" }}></div>
              <div className="ind-icon" style={{ padding: 0 }}>
                <img src="/assets/3d_fashion.png" alt="Fashion module 3D preview" className="w-full h-full object-cover" />
              </div>
              <div className="ind-tag">Fashion &amp; Apparel</div>
              <h3 className="ind-ttl">Style &amp; Assortment forecasting</h3>
              <p className="ind-dsc">Navigate short lifecycles, markdown optimizations, and viral trend surges. Integrates social sentiment, competitor catalog scraping, and localized weather factors.</p>
              <div className="ind-spec">
                <div className="ind-spec-row"><span className="ind-spec-l">Forecast Unit</span><span className="ind-spec-v">SKU/Color/Size/Region</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Models Active</span><span className="ind-spec-v">TimesFM, TFT, Croston</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Key Optimization</span><span className="ind-spec-v">Markdown &amp; Clearance Planning</span></div>
              </div>
            </div>

            <div className="ind-card rv d1" data-ind="electronics">
              <div className="ind-card-bg" style={{ backgroundImage: "url('/assets/electronics_bg.png')" }}></div>
              <div className="ind-icon" style={{ padding: 0 }}>
                <img src="/assets/3d_electronics.png" alt="Electronics module 3D preview" className="w-full h-full object-cover" />
              </div>
              <div className="ind-tag">Consumer Electronics</div>
              <h3 className="ind-ttl">Component Risk &amp; NPI Optimization</h3>
              <p className="ind-dsc">Synchronize New Product Introductions (NPI) and lifecycle transitions. Trace multi-tier Bill of Materials (BOM) risk against global shipping logs and macro-trends.</p>
              <div className="ind-spec">
                <div className="ind-spec-row"><span className="ind-spec-l">Forecast Unit</span><span className="ind-spec-v">Component/Model/Channel</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Models Active</span><span className="ind-spec-v">DeepAR, LightGBM, Chronos</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Key Optimization</span><span className="ind-spec-v">BOM Lead-time &amp; Supplier Risk</span></div>
              </div>
            </div>

            <div className="ind-card rv d2" data-ind="pharma">
              <div className="ind-card-bg" style={{ backgroundImage: "url('/assets/pharma_bg.png')" }}></div>
              <div className="ind-icon" style={{ padding: 0 }}>
                <img src="/assets/3d_pharma.png" alt="Pharma module 3D preview" className="w-full h-full object-cover" />
              </div>
              <div className="ind-tag">Pharmaceuticals</div>
              <h3 className="ind-ttl">21 CFR Part 11 &amp; GxP Traceability</h3>
              <p className="ind-dsc">Trace temperature compliance in cold-chains, batch lot expirations, and regulatory updates. Fully audit-logged and validated for GxP environments.</p>
              <div className="ind-spec">
                <div className="ind-spec-row"><span className="ind-spec-l">Forecast Unit</span><span className="ind-spec-v">NDC/Lot/Batch/Cold-chain</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Models Active</span><span className="ind-spec-v">N-HiTS, Croston, Chronos</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Key Optimization</span><span className="ind-spec-v">Shortage Deficit &amp; Safety Stock</span></div>
              </div>
            </div>

            <div className="ind-card rv d3" data-ind="agrocenter">
              <div className="ind-icon">
                <Sprout size={28} />
              </div>
              <div className="ind-tag">Agrocenter &amp; Farm Inputs</div>
              <h3 className="ind-ttl">Seasonal Input Demand Intelligence</h3>
              <p className="ind-dsc">Anticipate pre-planting demand spikes for seed, fertilizer, and crop protection. Fuses regional weather models, soil cycles, and EPA regulatory signals into one forecast.</p>
              <div className="ind-spec">
                <div className="ind-spec-row"><span className="ind-spec-l">Forecast Unit</span><span className="ind-spec-v">SKU/Crop/Region/Season</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Models Active</span><span className="ind-spec-v">TimesFM, N-HiTS, Weather-Reg</span></div>
                <div className="ind-spec-row"><span className="ind-spec-l">Key Optimization</span><span className="ind-spec-v">Seasonal Pre-Build &amp; Safety Stock</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ PLATFORM */}
      <section id="platform">
        <div className="container">
          <div className="sec-hd rv">
            <div className="eyebrow">Architecture</div>
            <h2 className="sec-ttl">The Unified Enterprise <span className="gtext">Predictive Layer</span></h2>
            <p className="sec-sub">PRISMA integrates directly with your enterprise ERP, loads external trends, compiles deep learning forecasts, and optimizes logistics workflows.</p>
          </div>
          <div className="arch-wrap">
            <div className="arch-stack">
              <div className="arch-layer arch-l1 rv">
                <div className="arch-layer-lbl">
                  <div className="arch-layer-ico" style={{ padding: 0 }}>
                    <img src="/assets/decision_layer.png" alt="Decision Support" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <div className="arch-layer-tt">Decision Support &amp; UI</div>
                    <div className="arch-layer-st">Layer 4 · REST/GraphQL</div>
                  </div>
                </div>
                <div className="arch-layer-content">
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--i-fashion)" }}></span>Assortment Planner</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--i-electronics)" }}></span>Component Risk Map</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--i-pharma)" }}></span>GxP Audit Log</div>
                </div>
              </div>

              <div className="arch-layer arch-l2 rv">
                <div className="arch-layer-lbl">
                  <div className="arch-layer-ico" style={{ padding: 0 }}>
                    <img src="/assets/optimization_engine.png" alt="Optimization Engine" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <div className="arch-layer-tt">Optimization Engine</div>
                    <div className="arch-layer-st">Layer 3 · OR-Tools / RL</div>
                  </div>
                </div>
                <div className="arch-layer-content">
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--violet)" }}></span>Markdown Optimizer</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--violet)" }}></span>Supplier Reorder Solver</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--violet)" }}></span>Safety Stock Planner</div>
                </div>
              </div>

              <div className="arch-layer arch-l3 rv">
                <div className="arch-layer-lbl">
                  <div className="arch-layer-ico" style={{ padding: 0 }}>
                    <img src="/assets/predictive_model.png" alt="Predictive Models" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <div className="arch-layer-tt">Predictive Models</div>
                    <div className="arch-layer-st">Layer 2 · Foundation AI</div>
                  </div>
                </div>
                <div className="arch-layer-content">
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--blue)" }}></span>TimesFM (Google)</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--blue)" }}></span>Chronos (Amazon)</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--blue)" }}></span>Temporal Fusion Transformer</div>
                </div>
              </div>

              <div className="arch-layer arch-l4 rv">
                <div className="arch-layer-lbl">
                  <div className="arch-layer-ico" style={{ padding: 0 }}>
                    <img src="/assets/data_pipeline.png" alt="Data Pipeline" className="w-full h-full object-cover" />
                  </div>
                  <div>
                    <div className="arch-layer-tt">Data Pipeline &amp; Ingestion</div>
                    <div className="arch-layer-st">Layer 1 · Real-Time Ingest</div>
                  </div>
                </div>
                <div className="arch-layer-content">
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--cyan)" }}></span>ERP Ingest (SAP/Oracle)</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--cyan)" }}></span>External Signals Feed</div>
                  <div className="arch-pill"><span className="arch-pill-dot" style={{ background: "var(--cyan)" }}></span>PostgreSQL + pgvector</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ PRICING */}
      <section id="pricing">
        <div className="container">
          <div className="sec-hd rv">
            <div className="eyebrow violet">Pricing Tiers</div>
            <h2 className="sec-ttl">Flexible models for <span className="gtext">global operations.</span></h2>
            <p className="sec-sub">Select the tier pre-configured for your enterprise structure. All plans feature low-latency APIs and strict data privacy.</p>
          </div>
          <div className="price-grid">
            <div className="pc rv">
              <div className="pc-tier">Growth</div>
              <div><span className="pc-amt">$4,995</span><span className="pc-per">/month</span></div>
              <p className="pc-dsc">For mid-market brands and manufacturers establishing data-driven planning in a single vertical.</p>
              <ul className="pc-feats">
                <li><span className="chk"><Check size={10} /></span>One industry module</li>
                <li><span className="chk"><Check size={10} /></span>Up to 50,000 active SKUs</li>
                <li><span className="chk"><Check size={10} /></span>5 user seats</li>
                <li><span className="chk"><Check size={10} /></span>50+ standard integrations</li>
                <li><span className="chk"><Check size={10} /></span>26-week forecast horizon</li>
              </ul>
              <button onClick={() => openDemoModal("book")} className="btn btn-outline" style={{ width: "100%", marginTop: 20 }}>Start Trial</button>
            </div>

            <div className="pc feat rv d1">
              <div className="pc-badge">Most Adopted</div>
              <div className="pc-tier">Scale</div>
              <div><span className="pc-amt">$14,995</span><span className="pc-per">/month</span></div>
              <p className="pc-dsc">For enterprises operating across regions and channels with complex supply chain dependencies.</p>
              <ul className="pc-feats">
                <li><span className="chk"><Check size={10} /></span>Up to 2 industry modules</li>
                <li><span className="chk"><Check size={10} /></span>Unlimited SKUs</li>
                <li><span className="chk"><Check size={10} /></span>25 user seats · SSO</li>
                <li><span className="chk"><Check size={10} /></span>All 300+ integrations</li>
                <li><span className="chk"><Check size={10} /></span>52-week forecast horizon</li>
              </ul>
              <button onClick={() => openDemoModal("book")} className="btn btn-violet" style={{ width: "100%", marginTop: 20 }}>Talk to Sales</button>
            </div>

            <div className="pc rv d2">
              <div className="pc-tier">Enterprise</div>
              <div><span className="pc-amt" style={{ fontSize: 34 }}>Custom</span></div>
              <p className="pc-dsc">For Fortune 500 enterprises and regulated industries requiring dedicated infrastructure and bespoke deployment.</p>
              <ul className="pc-feats">
                <li><span className="chk"><Check size={10} /></span>Unlimited industry modules</li>
                <li><span className="chk"><Check size={10} /></span>Single-tenant VPC · on-prem</li>
                <li><span className="chk"><Check size={10} /></span>Unlimited seats</li>
                <li><span className="chk"><Check size={10} /></span>Custom model fine-tuning</li>
                <li><span className="chk"><Check size={10} /></span>104-week forecast horizon</li>
              </ul>
              <button onClick={() => openDemoModal("book")} className="btn btn-primary" style={{ width: "100%", marginTop: 20 }}>Contact Sales</button>
            </div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ FAQ */}
      <section id="faq">
        <div className="container">
          <div className="sec-hd rv">
            <div className="eyebrow">FAQ</div>
            <h2 className="sec-ttl">Questions, <span className="gtext">answered.</span></h2>
          </div>
          <div className="faq-list">
            {[
              {
                q: "How does PRISMA tailor itself to my specific industry?",
                a: "During onboarding, you select one or more industry modules (Fashion, Consumer Electronics, Pharmaceuticals, Agrocenter). Each module ships with vertical-specific data schemas, KPI definitions, dashboard templates, model architectures, and external signal feeds. The same shared AI foundation drives all verticals — but the workspace, the metrics, and the recommendations are bespoke to your industry's operational reality."
              },
              {
                q: "Can we operate multiple industries within one tenant?",
                a: "Yes. Conglomerates with multiple verticals (e.g., a holding company spanning fashion and consumer electronics) can enable multiple modules under a single tenant. Each module operates in its own workspace with its own KPIs, dashboards, and access controls, but rolls up into consolidated executive reporting."
              },
              {
                q: "How do you handle regulated environments like pharma?",
                a: "For pharmaceutical and life-sciences deployments, PRISMA operates in GxP-validated environments with 21 CFR Part 11-compliant audit trails, full lot/batch-level traceability, and HIPAA-eligible infrastructure. We support fully on-premises or single-tenant private cloud deployments for the strictest regulatory contexts."
              },
              {
                q: "Is our data used to train shared models?",
                a: "No — never, without explicit written consent. The PRISMA foundation model is trained on public, licensed, and anonymized datasets. Your tenant data is used exclusively for your own fine-tuned models. We offer federated learning options for customers who want to contribute (and benefit from) aggregate intelligence without sharing raw data."
              }
            ].map((item, idx) => (
              <div className={`faq-item rv ${openFaq === idx ? "open" : ""}`} key={idx}>
                <div className="faq-q" onClick={() => toggleFaq(idx)}>
                  {item.q}
                  <div className="faq-tog">{openFaq === idx ? "−" : "+"}</div>
                </div>
                <div className="faq-a">{item.a}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ CTA */}
      <section id="cta">
        <div className="hero-bg"><div className="orb o1" style={{ opacity: .25, top: -180, left: "50%", transform: "translateX(-50%)" }}></div></div>
        <div className="cta-in rv">
          <div className="eyebrow violet" style={{ margin: "0 auto", display: "inline-flex" }}>Start with your industry</div>
          <h2 className="cta-ttl">See PRISMA configured<br /><span className="gtext">for your vertical.</span></h2>
          <p className="cta-sub">Book a 30-minute demo with a vertical specialist. We'll show you a live PRISMA workspace pre-configured for your industry, using a real dataset from a comparable enterprise.</p>
          <div className="cta-acts">
            <button onClick={() => openDemoModal("book")} className="btn btn-primary btn-lg">Request Enterprise Demo</button>
            <button onClick={() => openDemoModal("sandbox")} className="btn btn-outline btn-lg">Launch Demo Sandbox</button>
          </div>
          <p className="cta-note">Demos available for Fashion · Electronics · Pharma · Agrocenter — and any combination thereof.</p>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════ FOOTER */}
      <footer>
        <div className="ft-in">
          <div className="ft-top">
            <div>
              <div className="ft-logo">
                <svg viewBox="0 0 32 32" fill="none" style={{ width: 26, height: 26 }}><defs><linearGradient id="lg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor="#5b8def" /><stop offset="50%" stopColor="#8b5cf6" /><stop offset="100%" stopColor="#22d3ee" /></linearGradient></defs><path d="M16 3 L28 10 L28 22 L16 29 L4 22 L4 10 Z" stroke="url(#lg2)" strokeWidth="2" strokeLinejoin="round" /><path d="M16 3 L16 29 M4 10 L28 22 M28 10 L4 22" stroke="url(#lg2)" strokeWidth="1" opacity=".5" /></svg>
                <span>PRISMA</span>
              </div>
              <p className="ft-tag">Enterprise predictive analytics, trend forecasting, and supply chain optimization — purpose-built for global industries.</p>
              <div className="ft-certs">
                <span className="ft-cert">SOC 2 Type II</span>
                <span className="ft-cert">ISO 27001</span>
                <span className="ft-cert">HIPAA</span>
                <span className="ft-cert">GxP</span>
              </div>
            </div>
            <div>
              <div className="ft-col-ttl">Platform</div>
              <ul className="ft-links">
                <li><a href="#industries">Industries</a></li>
                <li><a href="#platform">Architecture</a></li>
                <li><a href="#pricing">Pricing</a></li>
              </ul>
            </div>
            <div>
              <div className="ft-col-ttl">Industries</div>
              <ul className="ft-links">
                <li><a href="#industries">Fashion &amp; Apparel</a></li>
                <li><a href="#industries">Consumer Electronics</a></li>
                <li><a href="#industries">Pharmaceuticals</a></li>
                <li><a href="#industries">Agrocenter &amp; Farm Inputs</a></li>
              </ul>
            </div>
            <div>
              <div className="ft-col-ttl">Resources</div>
              <ul className="ft-links">
                <li><a href="#">Documentation</a></li>
                <li><a href="#">API Reference</a></li>
                <li><a href="#">Security Center</a></li>
              </ul>
            </div>
            <div>
              <div className="ft-col-ttl">Company</div>
              <ul className="ft-links">
                <li><a href="#">About</a></li>
                <li><a href="#">Careers</a></li>
                <li><a href="#">Contact</a></li>
              </ul>
            </div>
          </div>
          <div className="ft-bot">
            <div className="ft-copy">© 2026 PRISMA Technologies, Inc. All rights reserved.</div>
            <div className="ft-legal">
              <a href="#">Privacy</a>
              <a href="#">Terms</a>
              <a href="#">Security</a>
            </div>
          </div>
        </div>
      </footer>

      {/* ═══════════════════════════════════════════════════ MODAL */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-card">
            <button onClick={() => setIsModalOpen(false)} className="modal-close">
              <X size={20} />
            </button>

            <div className="modal-tabs">
              <button className={`ind-tab ${modalType === "book" ? "active" : ""}`} onClick={() => setModalType("book")} style={{ fontSize: 13, padding: "6px 12px" }}>
                Book a Demo
              </button>
              <button className={`ind-tab ${modalType === "sandbox" ? "active" : ""}`} onClick={() => setModalType("sandbox")} style={{ fontSize: 13, padding: "6px 12px" }}>
                Launch Demo Sandbox
              </button>
            </div>

            {modalType === "book" ? (
              <form onSubmit={handleBookDemoSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {formSuccess ? (
                  <div style={{ textAlign: "center", padding: "24px 0" }}>
                    <div style={{ width: 56, height: 56, borderRadius: "50%", background: "rgba(16,185,129,0.18)", color: "var(--i-pharma-l)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", fontSize: 24 }}>✓</div>
                    <h3 className="modal-h" style={{ marginBottom: 8 }}>Demo Requested!</h3>
                    <p style={{ color: "var(--t2)", fontSize: 13.5, lineHeight: 1.6 }}>We have registered your lead. A vertical specialist from our team will contact you at your email in the next 10 minutes to coordinate.</p>
                    <button type="button" onClick={() => setIsModalOpen(false)} className="btn btn-outline" style={{ marginTop: 20, width: "100%" }}>Close</button>
                  </div>
                ) : (
                  <>
                    <h3 className="modal-h">Schedule a 30-Min Briefing</h3>
                    <p className="modal-p">See PRISMA configured live with vertical datasets.</p>

                    <div className="modal-grid2">
                      <div>
                        <label className="modal-label">Full Name</label>
                        <input type="text" required value={leadForm.name} onChange={(e) => setLeadForm({ ...leadForm, name: e.target.value })} className="modal-input" placeholder="Jane Doe" />
                      </div>
                      <div>
                        <label className="modal-label">Work Email</label>
                        <input type="email" required value={leadForm.email} onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })} className="modal-input" placeholder="jane@company.com" />
                      </div>
                    </div>

                    <div className="modal-grid2">
                      <div>
                        <label className="modal-label">Company</label>
                        <input type="text" required value={leadForm.company} onChange={(e) => setLeadForm({ ...leadForm, company: e.target.value })} className="modal-input" placeholder="Acme Corp" />
                      </div>
                      <div>
                        <label className="modal-label">Target Industry</label>
                        <select value={leadForm.industry} onChange={(e) => setLeadForm({ ...leadForm, industry: e.target.value })} className="modal-input">
                          <option value="fashion">Apparel &amp; Fashion</option>
                          <option value="electronics">Consumer Electronics</option>
                          <option value="pharma">Pharmaceuticals</option>
                          <option value="agrocenter">Agrocenter &amp; Farm Inputs</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="modal-label">Plan Tier</label>
                      <select value={leadForm.tier} onChange={(e) => setLeadForm({ ...leadForm, tier: e.target.value })} className="modal-input">
                        <option value="growth">Growth (mid-market)</option>
                        <option value="scale">Scale (cross-channel)</option>
                        <option value="enterprise">Enterprise (regulated/custom)</option>
                      </select>
                    </div>

                    <div>
                      <label className="modal-label">Message (optional)</label>
                      <textarea value={leadForm.message} onChange={(e) => setLeadForm({ ...leadForm, message: e.target.value })} className="modal-input" style={{ height: 60, resize: "none" }} placeholder="Tell us about your forecasting challenges..." />
                    </div>

                    <button type="submit" className="btn btn-primary" style={{ width: "100%", marginTop: 6 }} disabled={formLoading}>
                      {formLoading ? "Registering lead..." : "Request Demo"} <ArrowRight size={14} />
                    </button>
                  </>
                )}
              </form>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <h3 className="modal-h">Explore a Live Sandbox</h3>
                <p className="modal-p">Launch an active, fully loaded workspace sandbox instantly. Select your vertical:</p>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <button onClick={() => handleLaunchSandbox("fashion")} className="btn btn-outline sandbox-btn" style={{ borderColor: "rgba(236,72,153,.35)" }} disabled={launchLoading}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>👕 Apparel &amp; Fashion</span>
                    <ArrowRight size={14} />
                  </button>
                  <button onClick={() => handleLaunchSandbox("electronics")} className="btn btn-outline sandbox-btn" style={{ borderColor: "rgba(6,182,212,.35)" }} disabled={launchLoading}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>🔌 Consumer Electronics</span>
                    <ArrowRight size={14} />
                  </button>
                  <button onClick={() => handleLaunchSandbox("pharma")} className="btn btn-outline sandbox-btn" style={{ borderColor: "rgba(16,185,129,.35)" }} disabled={launchLoading}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>💊 Pharmaceuticals (GxP)</span>
                    <ArrowRight size={14} />
                  </button>
                  <button onClick={() => handleLaunchSandbox("agrocenter")} className="btn btn-outline sandbox-btn" style={{ borderColor: "rgba(34,197,94,.35)" }} disabled={launchLoading}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>🌱 Agrocenter &amp; Farm Inputs</span>
                    <ArrowRight size={14} />
                  </button>
                </div>

                {launchLoading && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: "var(--blue-l)", fontSize: 13, marginTop: 10 }}>
                    <RefreshCw size={14} className="animate-spin" /> Authenticating secure guest session...
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
