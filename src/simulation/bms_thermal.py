import numpy as np

def compute_bms_power_limits(
    ambient_temp_c: np.ndarray,
    bat_cap_kwh: float,
    inverter_kw: float,
    nominal_c_rate: float = 0.5
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Calcula os limites horários de potência de carga e descarga (kW) impostos pelo BMS
    para células LiFePO4 (LFP) considerando aquecimento interno (+4 °C) e derating térmico.
    Retorna (max_charge_kw_t, max_discharge_kw_t, cell_temp_c).
    """
    cell_temp = np.asarray(ambient_temp_c, dtype=float) + 4.0
    p_nom_bat = bat_cap_kwh * nominal_c_rate

    # Fator de derating de carga (proteção contra lithium plating abaixo de 12 °C)
    chg_factor = np.where(
        cell_temp <= 0.0, 0.10,
        np.where(
            cell_temp < 12.0, 0.10 + 0.90 * (cell_temp / 12.0),
            np.where(cell_temp <= 38.0, 1.0, np.maximum(0.25, 1.0 - 0.05 * (cell_temp - 38.0)))
        )
    )

    # Fator de derating de descarga (LFP tolera melhor frio na descarga que na carga)
    dis_factor = np.where(
        cell_temp <= -5.0, 0.40,
        np.where(
            cell_temp < 5.0, 0.40 + 0.60 * ((cell_temp + 5.0) / 10.0),
            np.where(cell_temp <= 42.0, 1.0, np.maximum(0.30, 1.0 - 0.05 * (cell_temp - 42.0)))
        )
    )

    max_chg_kw = np.minimum(inverter_kw, p_nom_bat * chg_factor)
    max_dis_kw = np.minimum(inverter_kw, p_nom_bat * dis_factor)
    return np.round(max_chg_kw, 3), np.round(max_dis_kw, 3), np.round(cell_temp, 1)
