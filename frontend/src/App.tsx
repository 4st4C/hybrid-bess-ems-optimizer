import { useState, useEffect, useRef } from "react";
import { LineChart, Line, BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Zap, BatteryCharging, AlertTriangle, CheckCircle2, Play, Plus, Trash2, Eye, RotateCcw, Loader2, Download, Search, Globe } from "lucide-react";
import { TRANSLATIONS, LANG_LABELS, type Lang } from "./i18n";
import "./App.css";

interface Motor { name: string; rated_power_kw: number; power_factor: number; starting_method: string; }
interface GeoResult { id: number; name: string; country: string; country_code: string; admin1?: string; latitude: number; longitude: number; }
type Horizon = "days" | "weeks" | "months" | "years";
type TariffMode = "tou_br" | "spot_eu" | "tou_us_ca" | "tou_cn" | "tou_jp" | "tou_au";
type LoadProfile = "residential" | "commercial" | "industrial";
type SeriesKey = "pv" | "load" | "charge" | "discharge" | "grid_import" | "curtail";

const SERIES_KEYS: { key: SeriesKey; color: string }[] = [
  { key: "pv", color: "#F59E0B" },
  { key: "load", color: "#E2E8F0" },
  { key: "discharge", color: "#10B981" },
  { key: "grid_import", color: "#6366F1" },
  { key: "curtail", color: "#A855F7" }
];

function AnimatedNumber({ value, prefix = "", suffix = "", decimals = 2, duration = 550 }: { value: number; prefix?: string; suffix?: string; decimals?: number; duration?: number }) {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);
  useEffect(() => {
    const startVal = prevRef.current, endVal = value;
    if (startVal === endVal) return;
    let frameId: number;
    const startTime = performance.now();
    const tick = (now: number) => {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (progress < 1) frameId = requestAnimationFrame(tick);
      else { prevRef.current = endVal; setDisplay(endVal); }
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, duration]);
  return <>{prefix}{display.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</>;
}

const TwoLineTick = ({ x, y, payload }: any) => {
  if (!payload?.value) return null;
  const parts = String(payload.value).split("\n");
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={14} textAnchor="middle" fill="#CBD5E1" fontSize={11} fontWeight={600}>{parts[0]}</text>
      {parts[1] && <text x={0} y={0} dy={28} textAnchor="middle" fill="#6B7280" fontSize={10}>{parts[1]}</text>}
    </g>
  );
};

function detectInitialLang(): Lang {
  if (typeof navigator === "undefined") return "en";
  const supported: Lang[] = ["pt", "en", "es", "de", "fr", "zh", "ja"];
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    const code = l.toLowerCase().split("-")[0] as Lang;
    if (supported.includes(code)) return code;
  }
  return "en";
}

export default function App() {
  const [lang, setLang] = useState<Lang>(detectInitialLang);
  const t = TRANSLATIONS[lang];
  const [activeBloc, setActiveBloc] = useState<string | null>("br");
  const [simulatedBloc, setSimulatedBloc] = useState<string | null>("br");
  const [customCityName, setCustomCityName] = useState("Maringa, PR (BR)");
  const cityName = activeBloc ? t[`c_${activeBloc}`] : customCityName;
  const [cityQuery, setCityQuery] = useState("");
  const [geoResults, setGeoResults] = useState<GeoResult[]>([]);
  const [lat, setLat] = useState(-23.4205);
  const [lon, setLon] = useState(-51.9333);
  const [tiltDeg, setTiltDeg] = useState(23);
  const [horizon, setHorizon] = useState<Horizon>("days");
  const [activeHorizon, setActiveHorizon] = useState<Horizon>("days");
  const [tariffMode, setTariffMode] = useState<TariffMode>("tou_br");
  const [currencySymbol, setCurrencySymbol] = useState("R$");
  const [loadProfile, setLoadProfile] = useState<LoadProfile>("residential");
  const [monthlyKwh, setMonthlyKwh] = useState<number>(0);
  const [epsLoadPct, setEpsLoadPct] = useState<number>(40);
  const [pvKwp, setPvKwp] = useState(8.0);
  const [batKwh, setBatKwh] = useState(15.36);
  const [invKva, setInvKva] = useState(12.0);
  const [contractedDemand, setContractedDemand] = useState(4.5);
  const [peakTariff, setPeakTariff] = useState(1.45);
  const [offpeakTariff, setOffpeakTariff] = useState(0.55);
  const [sellTariff, setSellTariff] = useState(0.35);
  const [motors, setMotors] = useState<Motor[]>([
    { name: "Hydraulic Pump", rated_power_kw: 2.2, power_factor: 0.82, starting_method: "soft_starter" }
  ]);
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    pv: true, load: true, charge: true, discharge: true, grid_import: true, curtail: true
  });
  const [chartType, setChartType] = useState<"line" | "bar">("line");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const searchCities = async (q: string) => {
    setCityQuery(q);
    if (q.trim().length < 2) { setGeoResults([]); return; }
    try {
      const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=${lang}&format=json`);
      const json = await res.json();
      setGeoResults(json.results || []);
    } catch { setGeoResults([]); }
  };

  const selectCity = (g: GeoResult) => {
    setActiveBloc(null); setCustomCityName(`${g.name}${g.admin1 ? `, ${g.admin1}` : ""} (${g.country_code})`);
    setLat(g.latitude); setLon(g.longitude); setTiltDeg(Math.min(45, Math.max(10, Math.round(Math.abs(g.latitude))))); setCityQuery(""); setGeoResults([]);
    const euCodes = new Set(["DE", "FR", "CH", "AT", "NL", "BE", "ES", "IT", "PT", "PL", "SE", "NO", "DK", "FI", "GB", "IE", "CZ"]);
    if (g.country_code === "BR") { setTariffMode("tou_br"); setCurrencySymbol("R$"); setPeakTariff(1.45); setOffpeakTariff(0.55); setSellTariff(0.35); }
    else if (g.country_code === "US" || g.country_code === "CA") { setTariffMode("tou_us_ca"); setCurrencySymbol("US$"); setPeakTariff(0.54); setOffpeakTariff(0.18); setSellTariff(0.07); }
    else if (euCodes.has(g.country_code)) { setTariffMode("spot_eu"); setCurrencySymbol("€"); }
    else if (g.country_code === "CN" || g.country_code === "HK" || g.country_code === "TW") { setTariffMode("tou_cn"); setCurrencySymbol("CN¥"); setPeakTariff(1.15); setOffpeakTariff(0.32); setSellTariff(0.38); }
    else if (g.country_code === "JP" || g.country_code === "KR") { setTariffMode("tou_jp"); setCurrencySymbol("JP¥"); setPeakTariff(42.0); setOffpeakTariff(17.0); setSellTariff(10.0); }
    else if (g.country_code === "AU" || g.country_code === "NZ") { setTariffMode("tou_au"); setCurrencySymbol("A$"); setPeakTariff(0.54); setOffpeakTariff(0.18); setSellTariff(0.07); }
  };

  const applyPreset = (region: "br" | "us" | "eu" | "cn" | "jp" | "au") => {
    if (region === "br") {
      setActiveBloc("br"); setCustomCityName(t.c_br); setLat(-23.4205); setLon(-51.9333); setTiltDeg(23);
      setTariffMode("tou_br"); setCurrencySymbol("R$"); setLoadProfile("residential");
      setPvKwp(8.0); setBatKwh(15.36); setInvKva(12.0); setContractedDemand(4.5);
      setPeakTariff(1.45); setOffpeakTariff(0.55); setSellTariff(0.35);
    } else if (region === "us") {
      setActiveBloc("us"); setCustomCityName(t.c_us); setLat(34.0522); setLon(-118.2437); setTiltDeg(34);
      setTariffMode("tou_us_ca"); setCurrencySymbol("US$"); setLoadProfile("residential");
      setPvKwp(12.0); setBatKwh(20.48); setInvKva(12.0); setContractedDemand(5.5);
      setPeakTariff(0.56); setOffpeakTariff(0.19); setSellTariff(0.07);
    } else if (region === "eu") {
      setActiveBloc("eu"); setCustomCityName(t.c_eu); setLat(52.52); setLon(13.405); setTiltDeg(40);
      setTariffMode("spot_eu"); setCurrencySymbol("€"); setLoadProfile("residential");
      setPvKwp(14.0); setBatKwh(15.36); setInvKva(12.0); setContractedDemand(4.5);
    } else if (region === "cn") {
      setActiveBloc("cn"); setCustomCityName(t.c_cn); setLat(31.2304); setLon(121.4737); setTiltDeg(31);
      setTariffMode("tou_cn"); setCurrencySymbol("CN¥"); setLoadProfile("commercial");
      setPvKwp(25.0); setBatKwh(40.96); setInvKva(25.0); setContractedDemand(8.5);
      setPeakTariff(1.18); setOffpeakTariff(0.31); setSellTariff(0.38);
    } else if (region === "jp") {
      setActiveBloc("jp"); setCustomCityName(t.c_jp); setLat(35.6762); setLon(139.6503); setTiltDeg(35);
      setTariffMode("tou_jp"); setCurrencySymbol("JP¥"); setLoadProfile("industrial");
      setPvKwp(20.0); setBatKwh(30.72); setInvKva(20.0); setContractedDemand(8.0);
      setPeakTariff(42.0); setOffpeakTariff(17.5); setSellTariff(10.0);
    } else if (region === "au") {
      setActiveBloc("au"); setCustomCityName(t.c_au); setLat(-33.8688); setLon(151.2093); setTiltDeg(34);
      setTariffMode("tou_au"); setCurrencySymbol("A$"); setLoadProfile("residential");
      setPvKwp(10.0); setBatKwh(15.36); setInvKva(10.0); setContractedDemand(5.0);
      setPeakTariff(0.54); setOffpeakTariff(0.18); setSellTariff(0.07);
    }
  };

  const simulate = async (targetHorizon: Horizon = horizon, targetTariff: TariffMode = tariffMode) => {
    if (loading) return;
    setLoading(true);
    const baseUrl = (import.meta.env.VITE_API_URL || "https://hybrid-bess-ems-optimizer.onrender.com").replace(/\/$/, "");
    const payload = JSON.stringify({
      lat, lon, city_name: cityName, tilt_deg: tiltDeg, horizon: targetHorizon, tariff_mode: targetTariff,
      currency_symbol: currencySymbol, load_profile: loadProfile, monthly_kwh: monthlyKwh > 0 ? monthlyKwh : null, eps_load_pct: epsLoadPct, pv_kwp: pvKwp,
      bat_cap_kwh: batKwh, inverter_kva: invKva, contracted_demand_kw: contractedDemand,
      peak_tariff: peakTariff, offpeak_tariff: offpeakTariff, sell_tariff: sellTariff, motors
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(`${baseUrl}/api/simulate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        setData(json);
        setActiveHorizon(targetHorizon);
        setSimulatedBloc(activeBloc);
        break;
      } catch {
        if (attempt < 3) await new Promise(r => setTimeout(r, 10000));
      }
    }
    setLoading(false);
  };

  useEffect(() => { simulate("days", "tou_br"); }, []);
  const changeHorizon = (h: Horizon) => { setHorizon(h); simulate(h, tariffMode); };

  const exportCsv = () => {
    if (!data?.dispatch) return;
    const unit = data.meta.unit;
    const headers = ["Timestamp", `${t.s_pv}_${unit}`, `${t.s_load}_${unit}`, `${t.s_charge}_${unit}`, `${t.s_discharge}_${unit}`, `${t.s_grid_import}_${unit}`, `${t.s_curtail}_${unit}`, "SOC_kWh"];
    const rows = data.dispatch.map((r: any) => [r.tooltip_label || r.label.replace("\n", " "), r.pv, r.load, r.charge, r.discharge, r.grid_import, r.curtail, r.soc].join(";"));
    const blob = new Blob(["\uFEFF" + [headers.join(";"), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = `bess-ems-${cityName.replace(/[^a-zA-Z0-9]/g, "_")}-${activeHorizon}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const toggleSeries = (k: SeriesKey) => setVisible(prev => ({ ...prev, [k]: !prev[k] }));
  const isolateSeries = (k: SeriesKey) => setVisible({ pv: k === "pv", load: k === "load", charge: k === "charge", discharge: k === "discharge", grid_import: k === "grid_import", curtail: k === "curtail" });
  const resetSeries = () => setVisible({ pv: true, load: true, charge: true, discharge: true, grid_import: true, curtail: true });
  const isIsolated = Object.values(visible).filter(Boolean).length === 1;

  const xAxisProps = {
    dataKey: "label", stroke: "#64748b", tick: <TwoLineTick />, tickLine: { stroke: "#262932" }, axisLine: { stroke: "#262932" }, height: 44,
    interval: activeHorizon === "years" ? 0 : ("preserveStartEnd" as const),
    minTickGap: activeHorizon === "years" ? 8 : activeHorizon === "days" ? 18 : 44
  };
  const tooltipProps = {
    contentStyle: { background: "#16181D", border: "1px solid #353A47", borderRadius: 10, padding: "10px 14px", color: "#f8fafc", fontSize: 13 },
    labelFormatter: (_: any, payload: any) => payload?.[0]?.payload?.tooltip_label || ""
  };
  const activeCurrency = data?.meta?.currency || currencySymbol;

  return (
    <div className="layout">
      <div className={`top-loader ${loading ? "active" : ""}`} />
      <aside className="sidebar">
        <div className="brand">
          <h1><Zap size={20} /> Hybrid BESS EMS</h1>
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <Globe size={14} color="#94a3b8" />
            <select value={lang} onChange={e => setLang(e.target.value as Lang)} style={{ width: 92, padding: "4px 6px", fontSize: "0.73rem", fontWeight: 700 }}>
              {(Object.keys(LANG_LABELS) as Lang[]).map(code => <option key={code} value={code}>{LANG_LABELS[code]}</option>)}
            </select>
          </div>
        </div>
        <div>
          <div className="section-title">{t.quickScenarios}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
            <button disabled={loading} className={`preset-btn ${activeBloc === "br" ? "active" : ""}`} onClick={() => applyPreset("br")}>{t.b_br}</button>
            <button disabled={loading} className={`preset-btn ${activeBloc === "us" ? "active" : ""}`} onClick={() => applyPreset("us")}>{t.b_us}</button>
            <button disabled={loading} className={`preset-btn ${activeBloc === "eu" ? "active" : ""}`} onClick={() => applyPreset("eu")}>{t.b_eu}</button>
            <button disabled={loading} className={`preset-btn ${activeBloc === "cn" ? "active" : ""}`} onClick={() => applyPreset("cn")}>{t.b_cn}</button>
            <button disabled={loading} className={`preset-btn ${activeBloc === "jp" ? "active" : ""}`} onClick={() => applyPreset("jp")}>{t.b_jp}</button>
            <button disabled={loading} className={`preset-btn ${activeBloc === "au" ? "active" : ""}`} onClick={() => applyPreset("au")}>{t.b_au}</button>
          </div>
        </div>
        <div>
          <div className="section-title">{t.plantAndLoad}</div>
          <div className="field" style={{ position: "relative" }}>
            <label>{t.searchCity}: <strong style={{ color: "#A5B4FC" }}>{cityName}</strong></label>
            <div style={{ position: "relative" }}>
              <input type="text" placeholder={t.cityPlaceholder} value={cityQuery} onChange={e => searchCities(e.target.value)} />
              <Search size={14} color="#64748b" style={{ position: "absolute", right: 10, top: 11 }} />
            </div>
            {geoResults.length > 0 && (
              <div style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 50, background: "#16181D", border: "1px solid #353A47", borderRadius: 8, marginTop: 4, maxHeight: 190, overflowY: "auto", boxShadow: "0 10px 25px rgba(0,0,0,0.5)" }}>
                {geoResults.map(g => (
                  <div key={g.id} onClick={() => selectCity(g)} style={{ padding: "8px 10px", fontSize: "0.8rem", cursor: "pointer", borderBottom: "1px solid #262932", color: "#F8FAFC" }}>
                    <strong>{g.name}</strong>{g.admin1 ? `, ${g.admin1}` : ""} • <span style={{ color: "#A5B4FC" }}>{g.country}</span>
                    <div style={{ fontSize: "0.7rem", color: "#64748b" }}>{g.latitude.toFixed(2)}, {g.longitude.toFixed(2)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="field">
            <label>{t.loadProfile}</label>
            <select value={loadProfile} onChange={e => setLoadProfile(e.target.value as LoadProfile)}>
              <option value="residential">{t.resProfile}</option>
              <option value="commercial">{t.comProfile}</option>
              <option value="industrial">{t.indProfile}</option>
            </select>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>{t.monthlyKwh}</label>
              <input type="number" min="0" step="50" placeholder={t.monthlyPlaceholder} value={monthlyKwh || ""} onChange={e => setMonthlyKwh(+e.target.value)} />
            </div>
            <div className="field">
              <label>{t.epsPct}</label>
              <input type="number" min="5" max="100" step="5" value={epsLoadPct} onChange={e => setEpsLoadPct(+e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field"><label>{t.pvKwp}</label><input type="number" step="0.5" value={pvKwp} onChange={e => setPvKwp(+e.target.value)} /></div>
            <div className="field"><label>{t.tiltDeg} ({lat < 0 ? "N" : "S"})</label><input type="number" min="0" max="60" step="1" value={tiltDeg} onChange={e => setTiltDeg(+e.target.value)} /></div>
          </div>
          <div className="grid-2">
            <div className="field"><label>{t.invKva}</label><input type="number" step="1" value={invKva} onChange={e => setInvKva(+e.target.value)} /></div>
            <div className="field"><label>{t.batKwh}</label><input type="number" step="1.28" value={batKwh} onChange={e => setBatKwh(+e.target.value)} /></div>
          </div>
          <div className="field"><label>{t.gridCap}</label><input type="number" step="0.5" value={contractedDemand} onChange={e => setContractedDemand(+e.target.value)} /></div>
        </div>
        <div>
          <div className="section-title">{t.tariffModel}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: 12 }}>
            <div className="field">
              <label>{t.priceRegime}</label>
              <select value={tariffMode} onChange={e => setTariffMode(e.target.value as TariffMode)}>
                <option value="tou_br">{t.r_br}</option>
                <option value="tou_us_ca">{t.r_us}</option>
                <option value="spot_eu">{t.r_eu}</option>
                <option value="tou_cn">{t.r_cn}</option>
                <option value="tou_jp">{t.r_jp}</option>
                <option value="tou_au">{t.r_au}</option>
              </select>
            </div>
            <div className="field">
              <label>{t.currency}</label>
              <select value={currencySymbol} onChange={e => setCurrencySymbol(e.target.value)}>
                <option value="R$">R$</option><option value="US$">US$</option><option value="€">€</option>
                <option value="CN¥">CN¥</option><option value="JP¥">JP¥</option><option value="A$">A$</option>
              </select>
            </div>
          </div>
          {tariffMode !== "spot_eu" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, alignItems: "end" }}>
              <div className="field"><label>{t.peakPrice}</label><input type="number" step="0.05" value={peakTariff} onChange={e => setPeakTariff(+e.target.value)} /></div>
              <div className="field"><label>{t.offpeakPrice}</label><input type="number" step="0.05" value={offpeakTariff} onChange={e => setOffpeakTariff(+e.target.value)} /></div>
              <div className="field"><label>{t.exportPrice}</label><input type="number" step="0.05" value={sellTariff} onChange={e => setSellTariff(+e.target.value)} /></div>
            </div>
          )}
        </div>
        <div>
          <div className="section-title">
            <span>{t.inductiveLoads}</span>
            <button className="btn-icon" onClick={() => setMotors([...motors, { name: t.defAux, rated_power_kw: 1.5, power_factor: 0.85, starting_method: "direct" }])}><Plus size={13} /> {t.addMotor}</button>
          </div>
          {motors.map((m, i) => (
            <div key={i} className="motor-box">
              <div style={{ display: "flex", gap: 8 }}>
                <input style={{ width: "64%" }} value={m.name} onChange={e => { const c = [...motors]; c[i].name = e.target.value; setMotors(c); }} />
                <input style={{ width: "36%" }} type="number" step="0.1" value={m.rated_power_kw} onChange={e => { const c = [...motors]; c[i].rated_power_kw = +e.target.value; setMotors(c); }} />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <select style={{ flex: 1 }} value={m.starting_method} onChange={e => { const c = [...motors]; c[i].starting_method = e.target.value; setMotors(c); }}>
                  <option value="direct">{t.m_dol}</option><option value="star_delta">{t.m_sd}</option>
                  <option value="soft_starter">{t.m_ss}</option><option value="frequency_inverter">{t.m_vfd}</option>
                </select>
                <button className="btn-icon" onClick={() => setMotors(motors.filter((_, idx) => idx !== i))}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
        <button className="btn-primary" onClick={() => simulate(horizon, tariffMode)} disabled={loading}>
          {loading ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
          {loading ? t.optimizing : t.runSim}
        </button>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="topbar-info">
            <div className="page-title">{t.pageTitle}</div>
            <div className="page-sub">
              {loading && <Loader2 size={14} className="spin" color="#818CF8" />}
              <span className={`smooth-block ${loading ? "updating" : ""}`}>{loading ? t.recalculating : data ? `${(simulatedBloc ? t[`c_${simulatedBloc}`] : data.meta.city_name)} • ${t[`src_${activeHorizon}`]} • ${t[tariffMode === "spot_eu" ? "r_eu" : tariffMode === "tou_us_ca" ? "r_us" : tariffMode === "tou_cn" ? "r_cn" : tariffMode === "tou_jp" ? "r_jp" : tariffMode === "tou_au" ? "r_au" : "r_br"]}` : ""}</span>
            </div>
          </div>
          <div className="topbar-actions">
            <button className="btn-icon" style={{ padding: "8px 12px", fontSize: "0.82rem" }} onClick={exportCsv} disabled={!data || loading}>
              <Download size={14} /> {t.exportCsv}
            </button>
            <div className="segmented">
              {(["days", "weeks", "months", "years"] as Horizon[]).map(h => (
                <button key={h} disabled={loading} className={`seg-btn ${horizon === h ? "active" : ""}`} onClick={() => changeHorizon(h)}>
                  {h === "days" ? t.days3 : h === "weeks" ? t.weeks14 : h === "months" ? t.months30 : t.years365}
                </button>
              ))}
            </div>
          </div>
        </div>
        {data && (
          <>
            <div className="kpis">
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">{t.costNoBess}</div>
                <div className="kpi-val"><AnimatedNumber value={data.kpis.cost_without_bess} prefix={`${activeCurrency} `} /></div>
                <div className="kpi-sub">{t.refLabel} • ~{data.meta.effective_monthly_kwh} kWh/m</div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">{t.costWithEms}</div>
                <div className="kpi-val ok"><AnimatedNumber value={data.kpis.cost_with_ems} prefix={`${activeCurrency} `} /></div>
                <div className="kpi-sub">Imp: {data.kpis.imported_kwh} kWh • Exp: {data.kpis.exported_kwh} kWh</div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">{t.netSavings}</div>
                <div className="kpi-val ok"><AnimatedNumber value={data.kpis.savings} prefix={`${activeCurrency} `} /></div>
                <div className="kpi-sub">{t.billReduction}: {data.kpis.savings_pct}% (Total: {activeCurrency} {data.kpis.total_savings_vs_grid})</div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">{t.creditsTitle}</div>
                <div className="kpi-val" style={{ color: "#A5B4FC" }}><AnimatedNumber value={data.kpis.net_credits_kwh} suffix=" kWh" decimals={1} /></div>
                <div className="kpi-sub">{t.creditsLbl}: {activeCurrency} {data.kpis.credit_balance_value} • {t.epsAutonomy}: <strong>{data.meta.eps_autonomy_hours}h</strong> ({data.meta.eps_load_pct}%)</div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">{t.inrushTitle}</div>
                <div className={`kpi-val ${data.physics_check.is_feasible ? "ok" : "warn"}`} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {data.physics_check.is_feasible ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
                  <span><AnimatedNumber value={data.physics_check.peak_transient_kva} /> / {data.physics_check.inverter_surge_limit_kva} kVA</span>
                </div>
                <div className="kpi-sub">{data.physics_check.is_feasible ? t.inrushOk : `${t.inrushFail}: ${data.physics_check.critical_motor}`}</div>
              </div>
            </div>
            <div className={`card smooth-block ${loading ? "updating" : ""}`}>
              <div className="chart-header">
                <div>
                  <div className="chart-title">{t.energyFlow} ({data.meta.unit})</div>
                  <div className="kpi-sub">{t.bmsAvg}: <strong>{data.meta.avg_bms_chg_kw} / {data.meta.nom_bms_chg_kw} kW</strong> ({t.thermalDerating}) • {t.gridPeak}: <strong>{data.meta.peak_grid_kw} kW</strong></div>
                </div>
                <div className="series-bar">
                  {SERIES_KEYS.map(s => (
                    <div key={s.key} className={`series-chip ${!visible[s.key] ? "off" : ""}`}>
                      <span onClick={() => toggleSeries(s.key)} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <span className="dot" style={{ background: s.color }} /> {t[`s_${s.key}`]}
                      </span>
                      <span className="isolate-tag" onClick={() => isolateSeries(s.key)}><Eye size={12} /> {t.isolate}</span>
                    </div>
                  ))}
                  {isIsolated && <button className="btn-icon" onClick={resetSeries}><RotateCcw size={13} /> {t.allSeries}</button>}
                  <div className="segmented" style={{ marginLeft: 4 }}>
                    <button className={`seg-btn ${chartType === "line" ? "active" : ""}`} style={{ padding: "5px 12px", fontSize: "0.78rem" }} onClick={() => setChartType("line")}>{t.lineChart}</button>
                    <button className={`seg-btn ${chartType === "bar" ? "active" : ""}`} style={{ padding: "5px 12px", fontSize: "0.78rem" }} onClick={() => setChartType("bar")}>{t.barChart}</button>
                  </div>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={340}>
                {chartType === "line" ? (
                  <LineChart data={data.dispatch} margin={{ top: 10, right: 24, left: 10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#252832" vertical={false} />
                    <XAxis {...xAxisProps} /><YAxis stroke="#64748b" tick={{ fill: "#8E95A5", fontSize: 12 }} axisLine={false} tickLine={false} unit={` ${data.meta.unit}`} width={98} />
                    <Tooltip {...tooltipProps} />
                    {SERIES_KEYS.map(s => visible[s.key] && <Line key={s.key} type="monotone" dataKey={s.key} name={`${t[`s_${s.key}`]} (${data.meta.unit})`} stroke={s.color} dot={activeHorizon === "years"} strokeWidth={2.1} animationDuration={600} />)}
                  </LineChart>
                ) : (
                  <BarChart data={data.dispatch} margin={{ top: 10, right: 24, left: 10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#252832" vertical={false} />
                    <XAxis {...xAxisProps} /><YAxis stroke="#64748b" tick={{ fill: "#8E95A5", fontSize: 12 }} axisLine={false} tickLine={false} unit={` ${data.meta.unit}`} width={98} />
                    <Tooltip {...tooltipProps} />
                    {SERIES_KEYS.map(s => visible[s.key] && <Bar key={s.key} dataKey={s.key} name={`${t[`s_${s.key}`]} (${data.meta.unit})`} fill={s.color} radius={[4, 4, 0, 0]} animationDuration={600} />)}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
            <div className={`card smooth-block ${loading ? "updating" : ""}`}>
              <div className="chart-header" style={{ marginBottom: 14 }}>
                <div>
                  <div className="chart-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><BatteryCharging size={18} color="#818CF8" /> {t.socTitle}</div>
                  <div className="kpi-sub">{t.socSub}</div>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={250}>
                <AreaChart data={data.dispatch} margin={{ top: 10, right: 24, left: 10, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#252832" vertical={false} />
                  <XAxis {...xAxisProps} /><YAxis stroke="#64748b" tick={{ fill: "#8E95A5", fontSize: 12 }} axisLine={false} tickLine={false} unit=" kWh" width={78} />
                  <Tooltip {...tooltipProps} />
                  <defs><linearGradient id="socGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#10B981" stopOpacity={0.32}/><stop offset="95%" stopColor="#10B981" stopOpacity={0.02}/></linearGradient></defs><Area type="monotone" dataKey="soc" name="SOC (kWh)" stroke="#10B981" fill="url(#socGrad)" strokeWidth={2.2} animationDuration={600} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
