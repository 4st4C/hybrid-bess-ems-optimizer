# Hybrid BESS EMS Optimizer

A full-stack **Energy Management System (EMS)** and techno-economic simulation platform for hybrid solar PV + Lithium Iron Phosphate ($\text{LiFePO}_4$) Battery Energy Storage Systems (BESS). Built with a sparse **Mixed-Integer Linear Programming (MILP)** dispatch engine (`SciPy / HiGHS`), real-time European spot market integration (**EPEX SPOT / SMARD**), electrochemical BMS thermal derating, and motor inrush transient validation.

## Core Engineering Capabilities

- **Sparse MILP Dispatch Engine (`< 150 ms` for `8,760h`):** Formulates multi-horizon (`3d`, `14d`, `30d`, `365d`) energy dispatch as a sparse linear program (`scipy.sparse.csc_matrix`), solving full-year hourly optimization in a single pass.
- **European Day-Ahead Spot Market & Active PV Curtailment:** Connects directly to the German/Luxembourg bidding zone (`SMARD / Bundesnetzagentur`) with parallel fetching and local caching. Automatically charges the BESS during negative-price hours and triggers active inverter curtailment ($P_{\text{curtail}}$) when spot prices turn negative and storage reaches upper SOC limits.
- **Electrochemical BMS Thermal Derating:** Dynamically constrains hourly charge/discharge C-rates using ambient temperature telemetry (`Open-Meteo`) to prevent lithium plating below $12\,^\circ\text{C}$ and thermal degradation above $38\,^\circ\text{C}$.
- **C&I Peak Shaving:** Enforces contracted grid demand caps ($P_{\text{contract}}$) via linear slack variables, flattening nocturnal recharge spikes.
- **Inductive Load Inrush Validation:** Evaluates transient apparent power ($S_{\text{inrush}}$) across Direct-On-Line (`7.0x`), Star-Delta (`2.33x`), Soft-Starter (`2.5x`), and VFD (`1.2x`) motor starting topologies against hybrid inverter surge ratings.
- **Interactive Analytics & CSV Export:** React + TypeScript dashboard featuring animated KPI counters, series isolation, native `EUR (€)` / `BRL (R$)` currency switching, and semicolon-delimited CSV reporting.

## Mathematical Formulation

At each hourly time step $t \in \{1, \dots, T\}$, the optimizer minimizes total net energy cost plus contracted demand exceedance penalties:

$$\min \sum_{t=1}^{T} \left( c_{\text{buy}}(t)\, P_{\text{imp}}(t) - c_{\text{sell}}(t)\, P_{\text{exp}}(t) + c_{\text{deg}}\left(P_{\text{chg}}(t) + P_{\text{dis}}(t)\right) + c_{\text{peak}}\, P_{\text{peak,ex}}(t) \right)$$

Subject to nodal power balance, battery state-of-charge (SOC) dynamics, storm reserve constraints, and contracted grid limits:

$$P_{\text{imp}}(t) - P_{\text{exp}}(t) - P_{\text{chg}}(t) + P_{\text{dis}}(t) - P_{\text{curtail}}(t) = P_{\text{load}}(t) - P_{\text{pv}}(t)$$

$$\text{SOC}(t) = \text{SOC}(t-1) + \eta_{\text{chg}}\, P_{\text{chg}}(t)\,\Delta t - \frac{1}{\eta_{\text{dis}}}\, P_{\text{dis}}(t)\,\Delta t$$

$$0 \le P_{\text{chg}}(t) \le P_{\text{BMS,chg}}^{\max}(T_{\text{cell}}(t)), \qquad 0 \le P_{\text{curtail}}(t) \le P_{\text{pv}}(t), \qquad P_{\text{imp}}(t) - P_{\text{peak,ex}}(t) \le P_{\text{contract}}$$

## Quick Start (Docker Compose)

    git clone [https://github.com/4st4C/hybrid-bess-ems-optimizer.git](https://github.com/4st4C/hybrid-bess-ems-optimizer.git)
    cd hybrid-bess-ems-optimizer
    docker compose up --build

- Dashboard UI: http://localhost:8080
- FastAPI OpenAPI Docs: http://localhost:8000/docs

## Local Development & Testing

    python3 -m venv .venv && source .venv/bin/activate
    pip install fastapi uvicorn pydantic numpy pandas scipy requests pytest
    pytest -v
    uvicorn src.api.app:app --reload --port 8000

    cd frontend && npm ci && npm run dev
