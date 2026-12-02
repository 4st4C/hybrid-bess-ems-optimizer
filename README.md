# Hybrid BESS & Microgrid EMS Optimizer

Mixed-Integer Linear Programming (MILP) Energy Management System and physical transient validation engine for hybrid PV + BESS installations.

## Key Features
- **MILP Economic Dispatch:** 72-hour rolling horizon optimization using `scipy.optimize.milp` with dynamic Time-of-Use (ToU) arbitrage.
- **Weather-Aware EPS Reserve:** Integrates Open-Meteo hourly solar irradiance (GHI) and precipitation forecasts to raise battery SOC reserve to 85% ahead of storms.
- **Inductive Inrush Validation:** Models apparent power and motor starting multipliers (DOL 7.0x, Star-Delta 2.33x, Soft-Starter 2.5x, VFD 1.2x) against hybrid inverter surge limits.
- **Automated Tests:** Verified via `pytest` for strict nodal power balance and SOC bounds.

## Quickstart
1. `python3 -m venv .venv && source .venv/bin/activate`
2. `pip install -r requirements.txt`
3. `python main.py`
4. `pytest -v`
