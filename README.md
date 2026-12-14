<div align="center">

# Hybrid BESS EMS Optimizer

**Full-Stack Energy Management System (EMS) & Techno-Economic Dispatch Simulator for Solar PV + LiFePO₄ Battery Storage**

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://hybrid-bess-ems-optimizer.vercel.app)
[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-OpenAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)

[Live Application](https://hybrid-bess-ems-optimizer.vercel.app) • [System Architecture](#system-architecture) • [Quick Start](#quick-start-docker-compose)

</div>

---

## Overview

**Hybrid BESS EMS Optimizer** is a high-performance techno-economic simulation platform and dispatch controller designed for hybrid photovoltaic (PV) and Lithium Iron Phosphate ($\text{LiFePO}_4$) Battery Energy Storage Systems (BESS).

Unlike simplified spreadsheet estimators, the platform formulates hourly dispatch across an entire year ($8,760\text{ hours}$) as a **sparse Mixed-Integer Linear Programming (MILP)** model solved in **under 150 ms**, combining real-time global climate telemetry, regional electricity market tariffs, electrochemical thermal derating, and inductive motor inrush transient validation.

> **Live Preview:** [https://hybrid-bess-ems-optimizer.vercel.app](https://hybrid-bess-ems-optimizer.vercel.app)

![Dashboard Overview](docs/images/dashboard-overview.png)

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client ["Frontend (TypeScript / React)"]
        UI[Interactive Dashboard & Charts]
        I18N[7-Language i18n Engine]
        CSV[CSV Report Exporter]
    end

    subgraph API ["Backend (Python / FastAPI)"]
        REST[REST Endpoints & Validation]
        CACHE[Local Telemetry & Tariff Cache]
        SOLVER[Sparse MILP Engine<br/>SciPy CSC Matrix / HiGHS]
        PHYS[BMS Thermal & Motor Inrush Validator]
    end

    subgraph External ["External Telemetry & Market APIs"]
        METEO[Open-Meteo Geocoding & GTI Solar API]
        SMARD[EPEX SPOT / SMARD Market Feeds]
    end

    UI <-->|JSON / OpenAPI| REST
    REST --> CACHE
    CACHE <--> METEO
    CACHE <--> SMARD
    REST --> SOLVER
    SOLVER --> PHYS
```

---

## Core Engineering & Software Capabilities

* **Sparse MILP Dispatch Engine (`< 150 ms` for `8,760h`):** Formulates multi-horizon (`3d`, `14d`, `30d`, `365d`) energy dispatch using `scipy.sparse.csc_matrix` and HiGHS, solving full-year hourly optimization in a single pass.
* **Global Geocoding & Plane-of-Array (`GTI`) Solar Transposition:** Queries worldwide locations via `Open-Meteo Geocoding API` and computes tilted irradiance (`global_tilted_irradiance`) with hemisphere-aware azimuth alignment and adjustable tilt ($0^\circ\text{–}60^\circ$).
* **6 Global Power Blocs & Market Regimes:**
  * **Brazil (`BR`):** White Tariff ToU ($\text{R\$}$, peak `18h–21h`).
  * **USA — California (`US-CA`):** CAISO / NEM 3.0 ($\text{US\$}$, evening peak `16h–21h` & reduced midday export).
  * **Europe (`EU`):** Real Day-Ahead EPEX SPOT / SMARD (€) with negative-price BESS charging and active PV curtailment ($P_{\text{curtail}}$).
  * **China (`CN`):** State Grid C&I ToU ($\text{CN¥}$, dual peak windows + overnight valley).
  * **Japan (`JP`):** TEPCO / METI ToU ($\text{JP¥}$, daytime block + overnight valley).
  * **Australia (`AU`):** NEM Solar Sponge ($\text{A\$}$, ultra-low midday solar tariff + evening peak).
* **Electrochemical BMS Thermal Derating:** Dynamically constrains hourly charge/discharge C-rates from ambient temperature telemetry to prevent lithium plating below $12\,^\circ\text{C}$ and thermal degradation above $38\,^\circ\text{C}$.
* **C&I Peak Shaving & Inductive Motor Inrush Validation:** Enforces contracted grid demand caps ($P_{\text{contract}}$) and validates transient apparent power ($S_{\text{inrush}}$) across DOL ($7.0\times$), Star-Delta ($2.33\times$), Soft-Starter ($2.5\times$), and VFD ($1.2\times$) topologies.
* **Accounting, Autonomy & Localization:** Monthly $\text{kWh}$ scaling, EPS backup autonomy modeling, full 7-language internationalization (`PT`, `EN`, `ES`, `DE`, `FR`, `ZH`, `JA`), and semicolon-delimited CSV reporting.

---

## Project Structure

```text
hybrid-bess-ems-optimizer/
├── .github/workflows/      # CI regression test pipeline
├── docs/images/            # Dashboard screenshots
├── frontend/               # TypeScript + React SPA & i18n modules
├── src/                    # FastAPI services, MILP solver, tariff & physics engines
├── tests/                  # Automated unit & full regression test suite
├── Dockerfile.backend      # Production Python/FastAPI container
├── Dockerfile.frontend     # Multi-stage frontend build container
├── docker-compose.yml      # Full-stack local orchestration
├── main.py                 # API entry point
└── pyproject.toml          # Build system & dependency metadata
```

---

## Quick Start (Docker Compose)

```bash
git clone [https://github.com/4st4C/hybrid-bess-ems-optimizer.git](https://github.com/4st4C/hybrid-bess-ems-optimizer.git)
cd hybrid-bess-ems-optimizer
docker compose up --build
```

* **Dashboard UI:** `http://localhost:8080`
* **FastAPI OpenAPI Docs:** `http://localhost:8000/docs`

### Running Locally Without Docker

```bash
# 1. Backend
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000

# 2. Frontend (in a second terminal)
cd frontend
npm install
npm run dev
```

### Running the Test Suite

```bash
pytest tests/ -v
```