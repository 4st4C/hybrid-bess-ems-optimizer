import numpy as np
from src.connectors.weather import fetch_solar_forecast
from src.optimizer.milp_dispatch import optimize_bess_dispatch

def run_simulation():
    # 1. Puxa previsão real de 3 dias (72 horas) para Maringá
    df_weather = fetch_solar_forecast(lat=-23.4205, lon=-51.9333, days=3)
    T = len(df_weather)

    # 2. Converte irradiância GHI (W/m²) em geração FV estimada (arranjo de 8 kWp, PR = 0.80)
    pv_kw = (df_weather["ghi_wm2"].values / 1000.0) * 8.0 * 0.80

    # 3. Simula curva de carga típica (base 1.2 kW + pico comercial/residencial à noite)
    hours = df_weather["timestamp"].dt.hour.values
    load_kw = np.where((hours >= 18) & (hours <= 22), 3.8, 1.2)

    # 4. Simula tarifa horária dinâmica (ponta cara entre 18h e 21h)
    buy_price = np.where((hours >= 18) & (hours <= 21), 1.45, 0.55)
    sell_price = np.full(T, 0.35)

    # 5. Alerta de tempestade automático quando probabilidade de chuva >= 75%
    storm_alert = df_weather["precip_prob"].values >= 75

    # 6. Roda o otimizador MILP
    df_dispatch = optimize_bess_dispatch(pv_kw, load_kw, buy_price, sell_price, storm_alert)
    result = df_weather[["timestamp", "ghi_wm2", "precip_prob"]].join(df_dispatch)
    result["pv_kw"] = pv_kw.round(2)
    result["load_kw"] = load_kw.round(2)

    # Comparativo financeiro (Sem bateria vs. Com EMS inteligente)
    net_no_bat = load_kw - pv_kw
    cost_no_bat = np.sum(np.maximum(net_no_bat, 0) * buy_price - np.maximum(-net_no_bat, 0) * sell_price)
    cost_with_ems = np.sum(result["p_import_kw"] * buy_price - result["p_export_kw"] * sell_price)

    print("\n--- RESUMO DE DESPACHO (PRIMEIRAS 24H) ---")
    print(result.head(24).to_string(index=False))
    print(f"\nCusto 72h SEM BESS: R$ {cost_no_bat:.2f}")
    print(f"Custo 72h COM EMS Inteligente: R$ {cost_with_ems:.2f}")
    print(f"Economia Gerada pelo Algoritmo: R$ {cost_no_bat - cost_with_ems:.2f}")

if __name__ == "__main__":
    run_simulation()