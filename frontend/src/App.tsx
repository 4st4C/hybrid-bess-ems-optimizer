import { useState, useEffect } from "react";
import { LineChart, Line, BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Zap, BatteryCharging, AlertTriangle, CheckCircle2, Play, Plus, Trash2, Eye, RotateCcw } from "lucide-react";
import "./App.css";

interface Motor { name: string; rated_power_kw: number; power_factor: number; starting_method: string; }
type Horizon = "days" | "weeks" | "months" | "years";
type SeriesKey = "pv" | "load" | "discharge" | "grid_import";

const SERIES_META: { key: SeriesKey; label: string; color: string }[] = [
  { key: "pv", label: "Solar FV", color: "#facc15" },
  { key: "load", label: "Carga", color: "#f87171" },
  { key: "discharge", label: "Descarga BESS", color: "#34d399" },
  { key: "grid_import", label: "Compra Rede", color: "#38bdf8" }
];

export default function App() {
  const [city, setCity] = useState("mga");
  const [lat, setLat] = useState(-23.4205);
  const [lon, setLon] = useState(-51.9333);
  const [horizon, setHorizon] = useState<Horizon>("days");
  const [pvKwp, setPvKwp] = useState(8.0);
  const [batKwh, setBatKwh] = useState(15.36);
  const [invKva, setInvKva] = useState(12.0);
  const [peakTariff, setPeakTariff] = useState(1.45);
  const [offpeakTariff, setOffpeakTariff] = useState(0.55);
  const [motors, setMotors] = useState<Motor[]>([
    { name: "Bomba Hidraulica", rated_power_kw: 2.2, power_factor: 0.82, starting_method: "soft_starter" }
  ]);
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({ pv: true, load: true, discharge: true, grid_import: true });
  const [chartType, setChartType] = useState<"line" | "bar">("line");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const handleCity = (c: string) => {
    setCity(c);
    if (c === "mga") { setLat(-23.4205); setLon(-51.9333); }
    else { setLat(47.3769); setLon(8.5417); }
  };

  const applyPreset = (type: "res" | "com" | "surge") => {
    if (type === "res") { setPvKwp(6.0); setBatKwh(10.24); setInvKva(6.0); setMotors([{ name: "Bomba Piscina", rated_power_kw: 1.1, power_factor: 0.85, starting_method: "soft_starter" }]); }
    if (type === "com") { setPvKwp(15.0); setBatKwh(30.72); setInvKva(15.0); setMotors([{ name: "Compressor Camara", rated_power_kw: 3.7, power_factor: 0.82, starting_method: "frequency_inverter" }]); }
    if (type === "surge") { setPvKwp(8.0); setBatKwh(15.36); setInvKva(6.0); setMotors([{ name: "Bomba Poco 3CV", rated_power_kw: 2.2, power_factor: 0.80, starting_method: "direct" }]); }
  };

  const simulate = async (targetHorizon: Horizon = horizon) => {
    setLoading(true);
    try {
      const res = await fetch("http://localhost:8000/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat, lon, horizon: targetHorizon, pv_kwp: pvKwp, bat_cap_kwh: batKwh, inverter_kva: invKva, peak_tariff: peakTariff, offpeak_tariff: offpeakTariff, motors })
      });
      setData(await res.json());
    } catch {
      alert("Erro ao conectar na API (verifique se uvicorn esta rodando na porta 8000)");
    }
    setLoading(false);
  };

  useEffect(() => { simulate("days"); }, []);

  const changeHorizon = (h: Horizon) => {
    setHorizon(h);
    setChartType(h === "years" ? "bar" : "line");
    simulate(h);
  };

  const toggleSeries = (k: SeriesKey) => setVisible(prev => ({ ...prev, [k]: !prev[k] }));
  const isolateSeries = (k: SeriesKey) => setVisible({ pv: k === "pv", load: k === "load", discharge: k === "discharge", grid_import: k === "grid_import" });
  const resetSeries = () => setVisible({ pv: true, load: true, discharge: true, grid_import: true });
  const isIsolated = Object.values(visible).filter(Boolean).length === 1;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <h1><Zap size={20} /> Hybrid BESS EMS</h1>
          <span className="badge">MILP v2.0</span>
        </div>

        <div>
          <div className="section-title">Cenarios Rapidos</div>
          <div className="presets">
            <button className="preset-btn" onClick={() => applyPreset("res")}>Residencial 6kWp</button>
            <button className="preset-btn" onClick={() => applyPreset("com")}>Comercial 15kWp</button>
            <button className="preset-btn" onClick={() => applyPreset("surge")}>Teste Surto DOL</button>
          </div>
        </div>

        <div>
          <div className="section-title">Planta & Localidade</div>
          <div className="field">
            <label>Localidade (Open-Meteo)</label>
            <select value={city} onChange={e => handleCity(e.target.value)}>
              <option value="mga">Maringa, PR (-23.42, -51.93)</option>
              <option value="zrh">Zurique, CH (47.37, 8.54)</option>
            </select>
          </div>
          <div className="grid-2">
            <div className="field"><label>Solar FV (kWp)</label><input type="number" step="0.5" value={pvKwp} onChange={e => setPvKwp(+e.target.value)} /></div>
            <div className="field"><label>Inversor (kVA)</label><input type="number" step="1" value={invKva} onChange={e => setInvKva(+e.target.value)} /></div>
          </div>
          <div className="field"><label>Capacidade BESS (kWh)</label><input type="number" step="1.28" value={batKwh} onChange={e => setBatKwh(+e.target.value)} /></div>
        </div>

        <div>
          <div className="section-title">Tarifacao ToU (R$/kWh)</div>
          <div className="grid-2">
            <div className="field"><label>Ponta (18h-21h)</label><input type="number" step="0.05" value={peakTariff} onChange={e => setPeakTariff(+e.target.value)} /></div>
            <div className="field"><label>Fora Ponta</label><input type="number" step="0.05" value={offpeakTariff} onChange={e => setOffpeakTariff(+e.target.value)} /></div>
          </div>
        </div>

        <div>
          <div className="section-title">
            <span>Cargas Indutivas</span>
            <button className="btn-icon" onClick={() => setMotors([...motors, { name: "Motor Aux", rated_power_kw: 1.5, power_factor: 0.85, starting_method: "direct" }])}><Plus size={13} /> Add</button>
          </div>
          {motors.map((m, i) => (
            <div key={i} className="motor-box">
              <div style={{ display: "flex", gap: 6 }}>
                <input style={{ width: "65%" }} value={m.name} onChange={e => { const c = [...motors]; c[i].name = e.target.value; setMotors(c); }} />
                <input style={{ width: "35%" }} type="number" step="0.1" value={m.rated_power_kw} onChange={e => { const c = [...motors]; c[i].rated_power_kw = +e.target.value; setMotors(c); }} />
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <select style={{ flex: 1 }} value={m.starting_method} onChange={e => { const c = [...motors]; c[i].starting_method = e.target.value; setMotors(c); }}>
                  <option value="direct">Partida Direta (7.0x)</option>
                  <option value="star_delta">Estrela-Triangulo (2.33x)</option>
                  <option value="soft_starter">Soft-Starter (2.5x)</option>
                  <option value="frequency_inverter">Inversor Freq. (1.2x)</option>
                </select>
                <button className="btn-icon" onClick={() => setMotors(motors.filter((_, idx) => idx !== i))}><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>

        <button className="btn-primary" onClick={() => simulate(horizon)} disabled={loading}>
          <Play size={16} /> {loading ? "Otimizando MILP..." : "Executar Simulacao"}
        </button>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <div style={{ fontSize: "1.05rem", fontWeight: 700 }}>Analise de Despacho & Viabilidade Transitória</div>
            <div style={{ fontSize: "0.8rem", color: "#64748b" }}>Horizonte ativo: {data?.meta?.horizon_label || "Carregando..."}</div>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div className="segmented">
              {(["days", "weeks", "months", "years"] as Horizon[]).map(h => (
                <button key={h} className={`seg-btn ${horizon === h ? "active" : ""}`} onClick={() => changeHorizon(h)}>
                  {h === "days" ? "Dias (3d)" : h === "weeks" ? "Semanas (14d)" : h === "months" ? "Meses (30d)" : "Anos (365d)"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {data && (
          <>
            <div className="kpis">
              <div className="card">
                <div className="kpi-label">Custo Sem BESS</div>
                <div className="kpi-val">R$ {data.kpis.cost_without_bess.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
                <div className="kpi-sub">{data.meta.horizon_label}</div>
              </div>
              <div className="card">
                <div className="kpi-label">Custo Com EMS</div>
                <div className="kpi-val ok">R$ {data.kpis.cost_with_ems.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
                <div className="kpi-sub">Despacho MILP otimizado</div>
              </div>
              <div className="card">
                <div className="kpi-label">Economia Liquida</div>
                <div className="kpi-val ok">R$ {data.kpis.savings.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</div>
                <div className="kpi-sub">Reducao de {data.kpis.savings_pct}% na fatura</div>
              </div>
              <div className="card">
                <div className="kpi-label">Surto Inrush vs Limite</div>
                <div className={`kpi-val ${data.physics_check.is_feasible ? "ok" : "warn"}`} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {data.physics_check.is_feasible ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
                  {data.physics_check.peak_transient_kva} / {data.physics_check.inverter_surge_limit_kva} kVA
                </div>
                <div className="kpi-sub">{data.physics_check.is_feasible ? "Partida suportada pelo inversor" : `Sobrecarga: ${data.physics_check.critical_motor}`}</div>
              </div>
            </div>

            <div className="card">
              <div className="chart-header">
                <div>
                  <div className="kpi-label">Fluxo Energetico ({data.meta.unit})</div>
                  <div className="kpi-sub">Clique no nome para alternar ou em Isolar para analise individual</div>
                </div>

                <div className="series-bar">
                  {SERIES_META.map(s => (
                    <div key={s.key} className={`series-chip ${!visible[s.key] ? "off" : ""}`}>
                      <span onClick={() => toggleSeries(s.key)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <span className="dot" style={{ background: s.color }} /> {s.label}
                      </span>
                      <span className="isolate-tag" title="Isolar apenas esta curva" onClick={() => isolateSeries(s.key)}>
                        <Eye size={11} style={{ verticalAlign: "middle" }} /> Isolar
                      </span>
                    </div>
                  ))}
                  {isIsolated && (
                    <button className="btn-icon" onClick={resetSeries}><RotateCcw size={12} /> Todas</button>
                  )}
                  <div className="segmented" style={{ marginLeft: 4 }}>
                    <button className={`seg-btn ${chartType === "line" ? "active" : ""}`} style={{ padding: "4px 10px", fontSize: "0.75rem" }} onClick={() => setChartType("line")}>Linha</button>
                    <button className={`seg-btn ${chartType === "bar" ? "active" : ""}`} style={{ padding: "4px 10px", fontSize: "0.75rem" }} onClick={() => setChartType("bar")}>Barras</button>
                  </div>
                </div>
              </div>

              <ResponsiveContainer width="100%" height={290}>
                {chartType === "line" ? (
                  <LineChart data={data.dispatch}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} unit={` ${data.meta.unit}`} width={70} />
                    <Tooltip contentStyle={{ background: "#090d16", border: "1px solid #334155", borderRadius: 8 }} />
                    {SERIES_META.map(s => visible[s.key] && (
                      <Line key={s.key} type="monotone" dataKey={s.key} name={`${s.label} (${data.meta.unit})`} stroke={s.color} dot={false} strokeWidth={2.2} />
                    ))}
                  </LineChart>
                ) : (
                  <BarChart data={data.dispatch}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} unit={` ${data.meta.unit}`} width={75} />
                    <Tooltip contentStyle={{ background: "#090d16", border: "1px solid #334155", borderRadius: 8 }} />
                    {SERIES_META.map(s => visible[s.key] && (
                      <Bar key={s.key} dataKey={s.key} name={`${s.label} (${data.meta.unit})`} fill={s.color} radius={[3, 3, 0, 0]} />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>

            <div className="card">
              <div className="chart-header" style={{ marginBottom: 10 }}>
                <div>
                  <div className="kpi-label"><BatteryCharging size={14} style={{ verticalAlign: "middle" }} /> Estado de Carga BESS (SOC Medio em kWh)</div>
                  <div className="kpi-sub">Evolucao da reserva energetica e elevacao preventiva antes de tempestades</div>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={210}>
                <AreaChart data={data.dispatch}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                  <YAxis stroke="#64748b" fontSize={11} unit=" kWh" width={60} />
                  <Tooltip contentStyle={{ background: "#090d16", border: "1px solid #334155", borderRadius: 8 }} />
                  <Area type="monotone" dataKey="soc" name="SOC (kWh)" stroke="#38bdf8" fill="#0284c7" fillOpacity={0.28} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
