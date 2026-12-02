# Hybrid BESS & Microgrid EMS Optimizer

Full-stack Mixed-Integer Linear Programming (MILP) Energy Management System (EMS) and physical inductive transient validation platform for hybrid PV + BESS installations.

![Dashboard Preview](docs/dashboard-preview.png)

## Architecture & Engineering Modules
- **MILP Economic Dispatch (`src/optimizer/milp_dispatch.py`):** 72-hour rolling horizon optimization (`scipy.optimize.milp`) minimizing net grid cost with dynamic Time-of-Use (ToU) arbitrage, conversion efficiency losses, and cycling degradation penalties.
- **Weather-Aware EPS Reserve (`src/connectors/weather.py`):** Real-time hourly Global Horizontal Irradiance (GHI) and precipitation forecasts via Open-Meteo API, automatically raising minimum battery SOC reserve to 85% ahead of severe storms.
- **Inductive Inrush Validation (`src/simulation/inverter_physics.py`):** Models apparent power ($S$) and starting overcurrent multipliers across motor starting topologies—Direct-On-Line (`7.0x`), Star-Delta (`2.33x`), Soft-Starter (`2.5x`), and Variable Frequency Drive (`1.2x`)—against hybrid inverter surge limits.
- **REST API (`src/api/app.py`):** FastAPI microservice exposing `/api/simulate` with Pydantic schema validation and interactive OpenAPI docs (`/docs`).
- **Interactive Dashboard (`frontend/`):** React + TypeScript + Recharts web interface for configuring PV/BESS sizing, inductive motor loads, and visualizing 72-hour dispatch and SOC trajectories.
- **Automated CI (`pytest` + GitHub Actions):** Continuous verification of nodal power balance, SOC bounds, and transient surge constraints.

## Running Locally

### 1. Back-end API (Python / FastAPI)
1. `python3 -m venv .venv && source .venv/bin/activate`
2. `pip install -r requirements.txt`
3. `uvicorn src.api.app:app --reload --port 8000`
4. `pytest -v`

### 2. Front-end Dashboard (React / TypeScript)
1. `cd frontend && npm install`
2. `npm run dev` (open `http://localhost:5173`)
