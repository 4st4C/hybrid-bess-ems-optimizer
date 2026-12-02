from dataclasses import dataclass
from typing import List, Dict

STARTING_FACTORS: Dict[str, float] = {
    "direct": 7.0,              # Partida Direta (DOL)
    "star_delta": 2.33,         # Estrela-Triângulo
    "soft_starter": 2.5,        # Soft-Starter
    "frequency_inverter": 1.2   # Inversor de Frequência (VFD)
}

@dataclass
class InductiveLoad:
    name: str
    rated_power_kw: float
    power_factor: float = 0.85
    starting_method: str = "direct"

def validate_inverter_transient(
    loads: List[InductiveLoad],
    inverter_nominal_kva: float = 6.0,
    surge_capacity_factor: float = 2.0,  # Sobrecarga transitória típica (ex: 200% por 10s)
    conversion_eff: float = 0.90         # Eficiência de dupla conversão (DC-DC + DC-AC)
) -> dict:
    """
    Calcula a potência aparente em regime permanente e o pico de inrush na partida
    de cargas indutivas, validando a viabilidade física do inversor híbrido.
    """
    steady_apparent_kva = sum(load.rated_power_kw / load.power_factor for load in loads)
    
    # Pior caso: partida do maior motor enquanto as demais cargas operam em regime
    max_surge_delta_kva = 0.0
    critical_load = None

    for load in loads:
        if load.starting_method not in STARTING_FACTORS:
            raise ValueError(f"Topologia inválida: {load.starting_method}")
        
        s_nom = load.rated_power_kw / load.power_factor
        s_start = s_nom * STARTING_FACTORS[load.starting_method]
        delta_s = s_start - s_nom
        
        if delta_s > max_surge_delta_kva:
            max_surge_delta_kva = delta_s
            critical_load = load.name

    peak_transient_kva = steady_apparent_kva + max_surge_delta_kva
    max_inverter_surge_kva = inverter_nominal_kva * surge_capacity_factor
    dc_battery_draw_kw = (steady_apparent_kva * 0.85) / conversion_eff

    return {
        "is_feasible": (steady_apparent_kva <= inverter_nominal_kva) and (peak_transient_kva <= max_inverter_surge_kva),
        "steady_state_kva": round(steady_apparent_kva, 2),
        "peak_transient_kva": round(peak_transient_kva, 2),
        "inverter_surge_limit_kva": round(max_inverter_surge_kva, 2),
        "dc_battery_power_required_kw": round(dc_battery_draw_kw, 2),
        "critical_motor": critical_load
    }