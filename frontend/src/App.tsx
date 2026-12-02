import { useState, useEffect } from "react";
import { LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { Zap, BatteryCharging, AlertTriangle, CheckCircle2, Play, Plus, Trash2 } from "lucide-react";
import "./App.css";

interface Motor { name: string; rated_power_kw: number; power_factor: number; starting_method: string; }

export default function App() {
  const [city, setCity] = useState("mga");
  const [lat, setLat] = useState(-23.4205);
  const [lon, setLon] = useState(-51.9333);
  const [pvKwp, setPvKwp] = useState(8.0);
  const [batKwh, setBatKwh] = useState(15.36);
  const [invKva, setInvKva] = useState(6.0);
  const [motors, setMotors] = useState<Motor[]>([
    { name: "Bomba Hidraulica", rated_power_kw: 2.2, power_factor: 0.82, starting_method: "soft_starter" }
  ]);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const handleCity = (c: string) => {
    setCity(c);
    if (c === "mga") { setLat(-23.4205); setLon(-51.9333); }
    else { setLat(47.3769); setLon(8.5417); }
  };

  const simulate = async () => {
    setLoading(true);
    try {
      const res = await fetch("http://localhost:8000/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat, lon, days: 3, pv_kwp: pvKwp, bat_cap_kwh: batKwh, inverter_kva: invKva, motors })
      });
      setData(await res.json());
    } catch (e) { alert("Erro ao conectar na API (verifique se uvicorn esta rodando na porta 8000)"); }
    setLoading(false);
  };

  useEffect(() => { simulate(); }, []);

  return (
    <div className="layout">
      <aside className="sidebar">
        <h1><Zap size={20} /> Hybrid BESS EMS</h1>
        <div>
          <h2>Planta & Localidade</h2>
          <div className="field">
            <label>Localidade (Open-Meteo)</label>
            <select value={city} onChange={e => handleCity(e.target.value)}>
              <option value="mga">Maringa, PR (-23.42, -51.93)</option>
              <option value="zrh">Zurique, CH (47.37, 8.54)</option>
            </select>
          </div>
          <div className="field"><label>Arranjo FV (kWp)</label><input type="number" step="0.5" value={pvKwp} onChange={e => setPvKwp(+e.target.value)} /></div>
          <div className="field"><label>Banco BESS (kWh)</label><input type="number" step="1.28" value={batKwh} onChange={e => setBatKwh(+e.target.value)} /></div>
          <div className="field"><label>Inversor Hibrido (kVA)</label><input type="number" step="1" value={invKva} onChange={e => setInvKva(+e.target.value)} /></div>
        </div>

        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <h2 style={{ margin: 0 }}>Cargas Indutivas</h2>
            <button className="btn-sm" onClick={() => setMotors([...motors, { name: "Motor Aux", rated_power_kw: 1.5, power_factor: 0.85, starting_method: "direct" }])}><Plus size={14} /></button>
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
                <button className="btn-sm" onClick={() => setMotors(motors.filter((_, idx) => idx !== i))}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>

        <button className="btn" onClick={simulate} disabled={loading}><Play size={16} /> {loading ? "Otimizando MILP..." : "Executar Simulacao"}</button>
      </aside>

      <main className="main">
        {data && (
          <>
            <div className="kpis">
              <div className="card"><h2>Custo Sem BESS (72h)</h2><div className="kpi-val">R$ {data.kpis.cost_without_bess.toFixed(2)}</div></div>
              <div className="card"><h2>Custo Com EMS (72h)</h2><div className="kpi-val ok">R$ {data.kpis.cost_with_ems.toFixed(2)}</div></div>
              <div className="card"><h2>Economia Arbitragem</h2><div className="kpi-val ok">R$ {data.kpis.savings.toFixed(2)}</div></div>
              <div className="card">
                <h2>Surto Inrush vs Limite</h2>
                <div className={`kpi-val ${data.physics_check.is_feasible ? "ok" : "warn"}`} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {data.physics_check.is_feasible ? <CheckCircle2 size={22} /> : <AlertTriangle size={22} />}
                  {data.physics_check.peak_transient_kva} / {data.physics_check.inverter_surge_limit_kva} kVA
                </div>
              </div>
            </div>

            <div className="card">
              <h2>Despacho Otimo de Potencia Active (72h)</h2>
              <ResponsiveContainer width="100%" height={270}>
                <LineChart data={data.dispatch.map((d: any) => ({ ...d, hora: d.timestamp.slice(5, 13) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                  <XAxis dataKey="hora" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} unit=" kW" />
                  <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155" }} />
                  <Legend />
                  <Line type="monotone" dataKey="pv_kw" name="Solar FV (kW)" stroke="#facc15" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="load_kw" name="Carga (kW)" stroke="#f87171" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="p_discharge_kw" name="Descarga BESS (kW)" stroke="#34d399" dot={false} strokeWidth={2} />
                  <Line type="monotone" dataKey="p_import_kw" name="Compra Rede (kW)" stroke="#38bdf8" dot={false} strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="card">
              <h2><BatteryCharging size={15} style={{ verticalAlign: "middle" }} /> Estado de Carga BESS (SOC kWh) & Reserva EPS</h2>
              <ResponsiveContainer width="100%" height={220}>
                <AreaChart data={data.dispatch.map((d: any) => ({ ...d, hora: d.timestamp.slice(5, 13) }))}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                  <XAxis dataKey="hora" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} unit=" kWh" />
                  <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155" }} />
                  <Area type="monotone" dataKey="soc_kwh" name="Energia Armazenada (kWh)" stroke="#38bdf8" fill="#0284c7" fillOpacity={0.3} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
