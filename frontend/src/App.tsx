import { useState, useEffect, useRef } from "react";
import { LineChart, Line, BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Zap, BatteryCharging, AlertTriangle, CheckCircle2, Play, Plus, Trash2, Eye, RotateCcw, Loader2, Download } from "lucide-react";
import "./App.css";

interface Motor { name: string; rated_power_kw: number; power_factor: number; starting_method: string; }
type Horizon = "days" | "weeks" | "months" | "years";
type TariffMode = "tou_br" | "spot_eu";
type LoadProfile = "residential" | "commercial" | "industrial";
type SeriesKey = "pv" | "load" | "discharge" | "grid_import" | "curtail";

const SERIES_META: { key: SeriesKey; label: string; color: string }[] = [
  { key: "pv", label: "Solar FV", color: "#fbbf24" },
  { key: "load", label: "Carga", color: "#f87171" },
  { key: "discharge", label: "Descarga BESS", color: "#34d399" },
  { key: "grid_import", label: "Compra Rede", color: "#60a5fa" },
  { key: "curtail", label: "Curtailment FV", color: "#c084fc" }
];

function AnimatedNumber({
  value,
  prefix = "",
  suffix = "",
  decimals = 2,
  duration = 550
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  duration?: number;
}) {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const startVal = prevRef.current;
    const endVal = value;
    if (startVal === endVal) return;

    let frameId: number;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (endVal - startVal) * eased;
      setDisplay(current);

      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevRef.current = endVal;
        setDisplay(endVal);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [value, duration]);

  const formatted = display.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });

  return (
    <>
      {prefix}
      {formatted}
      {suffix}
    </>
  );
}

const TwoLineTick = ({ x, y, payload }: any) => {
  if (!payload?.value) return null;
  const parts = String(payload.value).split("\n");
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={14} textAnchor="middle" fill="#cbd5e1" fontSize={11} fontWeight={600}>
        {parts[0]}
      </text>
      {parts[1] && (
        <text x={0} y={0} dy={28} textAnchor="middle" fill="#64748b" fontSize={10}>
          {parts[1]}
        </text>
      )}
    </g>
  );
};

export default function App() {
  const [city, setCity] = useState("mga");
  const [lat, setLat] = useState(-23.4205);
  const [lon, setLon] = useState(-51.9333);
  const [horizon, setHorizon] = useState<Horizon>("days");
  const [activeHorizon, setActiveHorizon] = useState<Horizon>("days");
  const [tariffMode, setTariffMode] = useState<TariffMode>("tou_br");
  const [loadProfile, setLoadProfile] = useState<LoadProfile>("residential");
  const [pvKwp, setPvKwp] = useState(8.0);
  const [batKwh, setBatKwh] = useState(15.36);
  const [invKva, setInvKva] = useState(12.0);
  const [contractedDemand, setContractedDemand] = useState(4.5);
  const [peakTariff, setPeakTariff] = useState(1.45);
  const [offpeakTariff, setOffpeakTariff] = useState(0.55);
  const [motors, setMotors] = useState<Motor[]>([
    { name: "Bomba Hidraulica", rated_power_kw: 2.2, power_factor: 0.82, starting_method: "soft_starter" }
  ]);
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({
    pv: true, load: true, discharge: true, grid_import: true, curtail: true
  });
  const [chartType, setChartType] = useState<"line" | "bar">("line");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const handleCity = (c: string) => {
    setCity(c);
    if (c === "mga") {
      setLat(-23.4205); setLon(-51.9333); setTariffMode("tou_br");
    } else {
      setLat(47.3769); setLon(8.5417); setTariffMode("spot_eu");
    }
  };

  const applyPreset = (type: "res" | "epex" | "ci") => {
    if (type === "res") {
      setCity("mga"); setLat(-23.4205); setLon(-51.9333); setTariffMode("tou_br"); setLoadProfile("residential");
      setPvKwp(6.0); setBatKwh(10.24); setInvKva(6.0); setContractedDemand(4.5);
      setMotors([{ name: "Bomba Piscina", rated_power_kw: 1.1, power_factor: 0.85, starting_method: "soft_starter" }]);
    }
    if (type === "epex") {
      setCity("zrh"); setLat(47.3769); setLon(8.5417); setTariffMode("spot_eu"); setLoadProfile("residential");
      setPvKwp(14.0); setBatKwh(15.36); setInvKva(12.0); setContractedDemand(4.5);
      setMotors([{ name: "Bomba Calor (Heat Pump)", rated_power_kw: 3.0, power_factor: 0.90, starting_method: "frequency_inverter" }]);
    }
    if (type === "ci") {
      setCity("mga"); setLat(-23.4205); setLon(-51.9333); setTariffMode("tou_br"); setLoadProfile("commercial");
      setPvKwp(20.0); setBatKwh(30.72); setInvKva(20.0); setContractedDemand(7.5);
      setMotors([{ name: "Chiller HVAC", rated_power_kw: 4.5, power_factor: 0.85, starting_method: "frequency_inverter" }]);
    }
  };

  const simulate = async (targetHorizon: Horizon = horizon, targetTariff: TariffMode = tariffMode) => {
    if (loading) return;
    setLoading(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL || "http://localhost:8000"}/api/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat, lon, horizon: targetHorizon, tariff_mode: targetTariff, load_profile: loadProfile,
          pv_kwp: pvKwp, bat_cap_kwh: batKwh, inverter_kva: invKva,
          contracted_demand_kw: contractedDemand,
          peak_tariff: peakTariff, offpeak_tariff: offpeakTariff, motors
        })
      });
      const json = await res.json();
      setData(json);
      setActiveHorizon(targetHorizon);
    } catch {
      alert("Erro ao conectar na API (verifique se uvicorn esta rodando na porta 8000)");
    }
    setLoading(false);
  };

  useEffect(() => { simulate("days", "tou_br"); }, []);

  const changeHorizon = (h: Horizon) => {
    setHorizon(h);
    simulate(h, tariffMode);
  };

  const exportCsv = () => {
    if (!data?.dispatch) return;
    const unit = data.meta.unit;
    const headers = ["Timestamp", `Solar_PV_${unit}`, `Load_${unit}`, `BESS_Discharge_${unit}`, `Grid_Import_${unit}`, `PV_Curtailment_${unit}`, "SOC_kWh"];
    const rows = data.dispatch.map((r: any) => [
      r.tooltip_label || r.label.replace("\n", " "),
      r.pv, r.load, r.discharge, r.grid_import, r.curtail, r.soc
    ].join(";"));
    const csvContent = "\uFEFF" + [headers.join(";"), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hybrid-bess-ems-${city}-${horizon}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSeries = (k: SeriesKey) => setVisible(prev => ({ ...prev, [k]: !prev[k] }));
  const isolateSeries = (k: SeriesKey) => setVisible({
    pv: k === "pv", load: k === "load", discharge: k === "discharge", grid_import: k === "grid_import", curtail: k === "curtail"
  });
  const resetSeries = () => setVisible({ pv: true, load: true, discharge: true, grid_import: true, curtail: true });
  const isIsolated = Object.values(visible).filter(Boolean).length === 1;

  const xAxisProps = {
    dataKey: "label",
    stroke: "#64748b",
    tick: <TwoLineTick />,
    tickLine: { stroke: "#334155" },
    axisLine: { stroke: "#334155" },
    height: 44,
    interval: activeHorizon === "years" ? 0 : ("preserveStartEnd" as const),
    minTickGap: activeHorizon === "years" ? 8 : activeHorizon === "days" ? 18 : 44
  };

  const tooltipProps = {
    contentStyle: { background: "#0f172a", border: "1px solid #334155", borderRadius: 10, padding: "10px 14px", color: "#f8fafc", fontSize: 13 },
    labelFormatter: (_: any, payload: any) => payload?.[0]?.payload?.tooltip_label || ""
  };

  const currency = data?.meta?.currency || "R$";

  return (
    <div className="layout">
      <div className={`top-loader ${loading ? "active" : ""}`} />

      <aside className="sidebar">
        <div className="brand">
          <h1><Zap size={20} /> Hybrid BESS EMS</h1>
          <span className="badge">MILP v3.3</span>
        </div>

        <div>
          <div className="section-title">Cenarios Rapidos</div>
          <div className="presets">
            <button disabled={loading} className="preset-btn" onClick={() => applyPreset("res")}>Brasil ToU</button>
            <button disabled={loading} className="preset-btn" onClick={() => applyPreset("epex")}>EPEX Europa</button>
            <button disabled={loading} className="preset-btn" onClick={() => applyPreset("ci")}>Comercial C&I</button>
          </div>
        </div>

        <div>
          <div className="section-title">Planta & Perfil de Carga</div>
          <div className="field">
            <label>Localidade (Open-Meteo)</label>
            <select value={city} onChange={e => handleCity(e.target.value)}>
              <option value="mga">Maringa, PR (-23.42, -51.93)</option>
              <option value="zrh">Zurique, CH (47.37, 8.54)</option>
            </select>
          </div>
          <div className="field">
            <label>Perfil de Consumo</label>
            <select value={loadProfile} onChange={e => setLoadProfile(e.target.value as LoadProfile)}>
              <option value="residential">Residencial (Pico Noturno)</option>
              <option value="commercial">Comercial / Escritorio (08h-18h)</option>
              <option value="industrial">Industrial Leve (2 Turnos)</option>
            </select>
          </div>
          <div className="grid-2">
            <div className="field"><label>Solar FV (kWp)</label><input type="number" step="0.5" value={pvKwp} onChange={e => setPvKwp(+e.target.value)} /></div>
            <div className="field"><label>Inversor (kVA)</label><input type="number" step="1" value={invKva} onChange={e => setInvKva(+e.target.value)} /></div>
          </div>
          <div className="grid-2">
            <div className="field"><label>BESS (kWh)</label><input type="number" step="1.28" value={batKwh} onChange={e => setBatKwh(+e.target.value)} /></div>
            <div className="field"><label>Teto Rede (kW)</label><input type="number" step="0.5" value={contractedDemand} onChange={e => setContractedDemand(+e.target.value)} /></div>
          </div>
        </div>

        <div>
          <div className="section-title">Modelo Tarifario</div>
          <div className="field">
            <label>Regime de Precos</label>
            <select value={tariffMode} onChange={e => setTariffMode(e.target.value as TariffMode)}>
              <option value="tou_br">Tarifa Branca / ToU (Brasil)</option>
              <option value="spot_eu">Mercado Spot EPEX / SMARD (Europa)</option>
            </select>
          </div>
          {tariffMode === "tou_br" ? (
            <div className="grid-2">
              <div className="field"><label>Ponta (18h-21h)</label><input type="number" step="0.05" value={peakTariff} onChange={e => setPeakTariff(+e.target.value)} /></div>
              <div className="field"><label>Fora Ponta</label><input type="number" step="0.05" value={offpeakTariff} onChange={e => setOffpeakTariff(+e.target.value)} /></div>
            </div>
          ) : (
            <div className="kpi-sub" style={{ background: "#161f32", padding: "8px 10px", borderRadius: 7, border: "1px solid #263248", color: "#cbd5e1" }}>
              Precos horarios reais Day-Ahead (DE-LU) via SMARD em EUR/kWh com protecao contra precos negativos.
            </div>
          )}
        </div>

        <div>
          <div className="section-title">
            <span>Cargas Indutivas</span>
            <button className="btn-icon" onClick={() => setMotors([...motors, { name: "Motor Aux", rated_power_kw: 1.5, power_factor: 0.85, starting_method: "direct" }])}><Plus size={13} /> Add</button>
          </div>
          {motors.map((m, i) => (
            <div key={i} className="motor-box">
              <div style={{ display: "flex", gap: 8 }}>
                <input style={{ width: "64%" }} value={m.name} onChange={e => { const c = [...motors]; c[i].name = e.target.value; setMotors(c); }} />
                <input style={{ width: "36%" }} type="number" step="0.1" value={m.rated_power_kw} onChange={e => { const c = [...motors]; c[i].rated_power_kw = +e.target.value; setMotors(c); }} />
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <select style={{ flex: 1 }} value={m.starting_method} onChange={e => { const c = [...motors]; c[i].starting_method = e.target.value; setMotors(c); }}>
                  <option value="direct">Partida Direta (7.0x)</option>
                  <option value="star_delta">Estrela-Triangulo (2.33x)</option>
                  <option value="soft_starter">Soft-Starter (2.5x)</option>
                  <option value="frequency_inverter">Inversor Freq. (1.2x)</option>
                </select>
                <button className="btn-icon" onClick={() => setMotors(motors.filter((_, idx) => idx !== i))}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>

        <button className="btn-primary" onClick={() => simulate(horizon, tariffMode)} disabled={loading}>
          {loading ? <Loader2 size={16} className="spin" /> : <Play size={16} />}
          {loading ? "Otimizando MILP..." : "Executar Simulacao"}
        </button>
      </aside>

      <main className="main">
        <div className="topbar">
          <div className="topbar-info">
            <div className="page-title">Analise de Despacho & Viabilidade Transitoria</div>
            <div className="page-sub">
              {loading && <Loader2 size={14} className="spin" color="#60a5fa" />}
              <span className={`smooth-block ${loading ? "updating" : ""}`}>
                {loading
                  ? "Recalculando despacho MILP, derating termico BMS e perfil de carga..."
                  : data?.meta
                  ? `${data.meta.horizon_label} • ${data.meta.source_mode}`
                  : "Inicializando simulacao..."}
              </span>
            </div>
          </div>

          <div className="topbar-actions">
            <button className="btn-icon" style={{ padding: "8px 12px", fontSize: "0.82rem" }} onClick={exportCsv} disabled={!data || loading}>
              <Download size={14} /> Exportar CSV
            </button>
            <div className="segmented">
              {(["days", "weeks", "months", "years"] as Horizon[]).map(h => (
                <button key={h} disabled={loading} className={`seg-btn ${horizon === h ? "active" : ""}`} onClick={() => changeHorizon(h)}>
                  {h === "days" ? "Dias (3d)" : h === "weeks" ? "Semanas (14d)" : h === "months" ? "Meses (30d)" : "Anos (365d)"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {data && (
          <>
            <div className="kpis">
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">Custo Sem BESS</div>
                <div className="kpi-val">
                  <AnimatedNumber value={data.kpis.cost_without_bess} prefix={`${currency} `} />
                </div>
                <div className="kpi-sub">Referencia {data.meta.horizon_label}</div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">Custo Com EMS</div>
                <div className="kpi-val ok">
                  <AnimatedNumber value={data.kpis.cost_with_ems} prefix={`${currency} `} />
                </div>
                <div className="kpi-sub">
                  Curtailment: <AnimatedNumber value={data.meta.curtailed_kwh} suffix=" kWh" decimals={1} /> ({data.meta.negative_price_hours}h spot &lt; 0)
                </div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">Economia Liquida</div>
                <div className="kpi-val ok">
                  <AnimatedNumber value={data.kpis.savings} prefix={`${currency} `} />
                </div>
                <div className="kpi-sub">
                  Reducao de <AnimatedNumber value={data.kpis.savings_pct} suffix="%" decimals={1} /> na fatura
                </div>
              </div>
              <div className={`card smooth-block ${loading ? "updating" : ""}`}>
                <div className="kpi-label">Surto Inrush vs Limite</div>
                <div className={`kpi-val ${data.physics_check.is_feasible ? "ok" : "warn"}`} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {data.physics_check.is_feasible ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
                  <span>
                    <AnimatedNumber value={data.physics_check.peak_transient_kva} /> / {data.physics_check.inverter_surge_limit_kva} kVA
                  </span>
                </div>
                <div className="kpi-sub">{data.physics_check.is_feasible ? "Partida suportada pelo inversor" : `Sobrecarga: ${data.physics_check.critical_motor}`}</div>
              </div>
            </div>

            <div className={`card smooth-block ${loading ? "updating" : ""}`}>
              <div className="chart-header">
                <div>
                  <div className="chart-title">Fluxo Energetico ({data.meta.unit})</div>
                  <div className="kpi-sub">
                    BMS Carga Media: <strong>{data.meta.avg_bms_chg_kw} / {data.meta.nom_bms_chg_kw} kW</strong> (derating termico) • Pico Rede: <strong>{data.meta.peak_grid_kw} kW</strong>
                  </div>
                </div>

                <div className="series-bar">
                  {SERIES_META.map(s => (
                    <div key={s.key} className={`series-chip ${!visible[s.key] ? "off" : ""}`}>
                      <span onClick={() => toggleSeries(s.key)} style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                        <span className="dot" style={{ background: s.color }} /> {s.label}
                      </span>
                      <span className="isolate-tag" title="Isolar apenas esta curva" onClick={() => isolateSeries(s.key)}>
                        <Eye size={12} /> Isolar
                      </span>
                    </div>
                  ))}
                  {isIsolated && (
                    <button className="btn-icon" onClick={resetSeries}><RotateCcw size={13} /> Todas</button>
                  )}
                  <div className="segmented" style={{ marginLeft: 4 }}>
                    <button className={`seg-btn ${chartType === "line" ? "active" : ""}`} style={{ padding: "5px 12px", fontSize: "0.78rem" }} onClick={() => setChartType("line")}>Linha</button>
                    <button className={`seg-btn ${chartType === "bar" ? "active" : ""}`} style={{ padding: "5px 12px", fontSize: "0.78rem" }} onClick={() => setChartType("bar")}>Barras</button>
                  </div>
                </div>
              </div>

              <ResponsiveContainer width="100%" height={340}>
                {chartType === "line" ? (
                  <LineChart data={data.dispatch} margin={{ top: 10, right: 24, left: 10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis {...xAxisProps} />
                    <YAxis stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 12 }} axisLine={false} tickLine={false} unit={` ${data.meta.unit}`} width={98} />
                    <Tooltip {...tooltipProps} />
                    {SERIES_META.map(s => visible[s.key] && (
                      <Line key={s.key} type="monotone" dataKey={s.key} name={`${s.label} (${data.meta.unit})`} stroke={s.color} dot={activeHorizon === "years"} strokeWidth={2.2} animationDuration={600} />
                    ))}
                  </LineChart>
                ) : (
                  <BarChart data={data.dispatch} margin={{ top: 10, right: 24, left: 10, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis {...xAxisProps} />
                    <YAxis stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 12 }} axisLine={false} tickLine={false} unit={` ${data.meta.unit}`} width={98} />
                    <Tooltip {...tooltipProps} />
                    {SERIES_META.map(s => visible[s.key] && (
                      <Bar key={s.key} dataKey={s.key} name={`${s.label} (${data.meta.unit})`} fill={s.color} radius={[4, 4, 0, 0]} animationDuration={600} />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>

            <div className="card">
              <div className="chart-header" style={{ marginBottom: 14 }}>
                <div>
                  <div className="chart-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <BatteryCharging size={18} color="#60a5fa" /> Estado de Carga BESS (SOC Medio em kWh)
                  </div>
                  <div className="kpi-sub">Evolucao da reserva energetica e elevacao preventiva antes de tempestades</div>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={250}>
                <AreaChart data={data.dispatch} margin={{ top: 10, right: 24, left: 10, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                  <XAxis {...xAxisProps} />
                  <YAxis stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 12 }} axisLine={false} tickLine={false} unit=" kWh" width={78} />
                  <Tooltip {...tooltipProps} />
                  <Area type="monotone" dataKey="soc" name="SOC (kWh)" stroke="#60a5fa" fill="#2563eb" fillOpacity={0.22} strokeWidth={2} animationDuration={600} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
