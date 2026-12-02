# Hybrid BESS EMS Optimizer

A full-stack **Energy Management System (EMS)** and techno-economic simulation platform for hybrid solar PV + Lithium Iron Phosphate ($\text{LiFePO}_4$) Battery Energy Storage Systems (BESS). Built with a sparse **Mixed-Integer Linear Programming (MILP)** dispatch engine (`SciPy / HiGHS`), global climate and Plane-of-Array (`GTI`) irradiance modeling, multi-region electricity tariff regimes across 6 major economic blocs, electrochemical BMS thermal derating, and motor inrush transient validation.

## Core Engineering Capabilities

- **Sparse MILP Dispatch Engine (`< 150 ms` for `8,760h`):** Formulates multi-horizon (`3d`, `14d`, `30d`, `365d`) energy dispatch as a sparse linear program (`scipy.sparse.csc_matrix`), solving full-year hourly optimization in a single pass.
- **Global Geocoding & Plane-of-Array (`GTI`) Solar Transposition:** Searches any city worldwide (`Open-Meteo Geocoding API`) and computes tilted irradiance (`global_tilted_irradiance`) with automatic hemisphere azimuth alignment and user-adjustable panel tilt (`0°–60°`).
- **6 Global Power Blocs & Market Regimes:**
  - **Brazil (`BR`):** White Tariff ToU (`R$`, peak `18h–21h`).
  - **USA — California (`US-CA`):** CAISO / NEM 3.0 (`US$`, evening peak `16h–21h` and reduced midday export compensation).
  - **Europe (`EU`):** Real Day-Ahead EPEX SPOT / SMARD (`€`) with negative-price BESS charging and active PV curtailment ($P_{\text{curtail}}$).
  - **China (`CN`):** State Grid C&I ToU (`CN¥`, dual peak windows + deep overnight valley).
  - **Japan (`JP`):** TEPCO / METI ToU (`JP¥`, daytime block + overnight valley).
  - **Australia (`AU`):** NEM Solar Sponge (`A$`, ultra-low midday solar tariff + evening peak).
- **Electrochemical BMS Thermal Derating:** Dynamically constrains hourly charge/discharge C-rates using ambient temperature telemetry to prevent lithium plating below $12\,^\circ\text{C}$ and thermal degradation above $38\,^\circ\text{C}$.
- **C&I Peak Shaving & Inductive Motor Inrush Validation:** Enforces contracted grid demand caps ($P_{\text{contract}}$) and checks transient apparent power ($S_{\text{inrush}}$) across DOL (`7.0x`), Star-Delta (`2.33x`), Soft-Starter (`2.5x`), and VFD (`1.2x`) topologies.
- **7-Language Internationalization (`i18n`) & CSV Export:** Full UI localization in `PT`, `EN`, `ES`, `DE`, `FR`, `ZH`, and `JA` with semicolon-delimited CSV reporting.

## Quick Start (Docker Compose)

    git clone https://github.com/4st4C/hybrid-bess-ems-optimizer.git
    cd hybrid-bess-ems-optimizer
    docker compose up --build

- Dashboard UI: http://localhost:8080
- FastAPI OpenAPI Docs: http://localhost:8000/docs
