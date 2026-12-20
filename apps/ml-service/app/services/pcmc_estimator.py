"""
PCMC Predictive Estimators
Parametric engineering & climate impact models calibrated on PCMC Schedule of Rates and historical projects.
"""
import math
from typing import Optional

# --- Cost Estimator (INR Crore, PCMC CSR 2024-25 rates) ---
ROAD_COST_PER_KM_PER_M = 0.8
DRAINAGE_COST_PER_KM = 2.5
BRIDGE_COST_PER_KM = 18.0
WATER_LINE_COST_PER_KM = 2.1
PARK_COST_PER_HECTARE = 0.95

TREE_PLANTING_OVERHEAD_PER_SAPLING = 150  # INR (labour, guards, watering)
TRAFFIC_GAIN_PER_M_WIDTH = 8.0            # %
DEFAULT_CO2_KG_PER_TREE_PER_YR = 20.0


class PCMCEstimator:
    """Parametric models for PCMC infrastructure cost and climate impact estimation."""

    def estimate_road(
        self,
        length_km: float,
        width_increase_m: float,
        tree_strip_width_m: float = 0,
        tree_cost_per_sapling: float = 350,
        mature_canopy_radius_m: float = 6.0,
        co2_kg_per_yr: float = DEFAULT_CO2_KG_PER_TREE_PER_YR,
        heat_reduction_factor: float = 0.0040,
        permeable_paving_pct: float = 0,
        budget_crores: Optional[float] = None,
    ) -> dict:
        construction = length_km * width_increase_m * ROAD_COST_PER_KM_PER_M
        perm_area = (length_km * 1000) * width_increase_m * (permeable_paving_pct / 100)
        perm_cost = perm_area * 0.000003  # Rs 3000/m2 -> Cr

        trees_count = int((length_km * 1000 * 2) / 8) if tree_strip_width_m > 0 else 0
        tree_cost = trees_count * (tree_cost_per_sapling + TREE_PLANTING_OVERHEAD_PER_SAPLING) / 1e7
        total_cost = construction + perm_cost + tree_cost

        corridor_area_m2 = max(
            5000.0,
            length_km * 1000.0 * (width_increase_m + tree_strip_width_m * 2 + 10.0),
        )
        canopy_area_m2 = trees_count * math.pi * (mature_canopy_radius_m ** 2)
        canopy_ratio = min(1.0, canopy_area_m2 / corridor_area_m2)
        species_scale = heat_reduction_factor / 0.0040
        heat_reduction = (
            round(min(2.6, 2.1 * (canopy_ratio ** 0.6) * species_scale), 2)
            if trees_count > 0
            else 0.0
        )

        traffic_gain_pct = width_increase_m * TRAFFIC_GAIN_PER_M_WIDTH
        carbon_offset_t_per_yr = trees_count * co2_kg_per_yr / 1000.0
        flood_risk_change = -1 * (permeable_paving_pct * 0.12) - (tree_strip_width_m * 0.6)
        headroom = (budget_crores - total_cost) if budget_crores is not None else None

        return {
            "estimated_cost_crores": round(total_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": round(heat_reduction, 2),
            "traffic_change_pct": round(traffic_gain_pct, 1),
            "carbon_offset_t_per_yr": round(carbon_offset_t_per_yr, 1),
            "flood_risk_change_pct": round(flood_risk_change, 1),
            "trees_count": trees_count,
            "canopy_area_m2": round(canopy_area_m2, 0),
            "permeable_area_m2": round(perm_area, 0),
        }

    def estimate_metro(
        self,
        length_km: float,
        stations: int = 0,
        alignment: str = "elevated",
        budget_crores: Optional[float] = None,
    ) -> dict:
        rate_per_km = 125.0 if alignment == "elevated" else 260.0
        base_cost = length_km * rate_per_km + stations * 18.0
        traffic_change = round(min(38.0, length_km * 6.5), 1)  # corridor congestion relief %
        carbon_offset = round(length_km * 120.0, 1)
        heat_reduction = round(min(0.8, 0.2 + stations * 0.08), 2)
        headroom = (budget_crores - base_cost) if budget_crores is not None else None
        trees_count = int(length_km * 80)

        return {
            "estimated_cost_crores": round(base_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": heat_reduction,
            "traffic_change_pct": traffic_change,
            "carbon_offset_t_per_yr": carbon_offset,
            "flood_risk_change_pct": -3.0,
            "trees_count": trees_count,
            "alignment": alignment,
        }

    def estimate_drainage(
        self,
        length_km: float,
        budget_crores: Optional[float] = None,
    ) -> dict:
        base_cost = length_km * DRAINAGE_COST_PER_KM
        headroom = (budget_crores - base_cost) if budget_crores is not None else None
        return {
            "estimated_cost_crores": round(base_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": 0.2,
            "traffic_change_pct": 0.0,
            "carbon_offset_t_per_yr": 0.0,
            "flood_risk_change_pct": -30.0,
            "trees_count": 0,
        }

    def estimate_park(
        self,
        area_hectares: float,
        budget_crores: Optional[float] = None,
    ) -> dict:
        base_cost = area_hectares * PARK_COST_PER_HECTARE
        trees_count = int(area_hectares * 140)
        heat_reduction = round(min(2.5, 0.95 * math.sqrt(area_hectares)), 2)
        carbon_offset = round(trees_count * DEFAULT_CO2_KG_PER_TREE_PER_YR / 1000, 1)
        headroom = (budget_crores - base_cost) if budget_crores is not None else None
        return {
            "estimated_cost_crores": round(base_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": heat_reduction,
            "traffic_change_pct": 0.0,
            "carbon_offset_t_per_yr": carbon_offset,
            "flood_risk_change_pct": -14.0,
            "trees_count": trees_count,
        }

    def estimate_bridge(
        self,
        length_km: float,
        permeable_paving_pct: float = 10.0,
        tree_strip_width_m: float = 1.5,
        budget_crores: Optional[float] = None,
    ) -> dict:
        span_km = max(0.15, min(length_km, 1.5))
        base_cost = span_km * BRIDGE_COST_PER_KM + (tree_strip_width_m * 0.25)
        trees_count = int(span_km * 120) if tree_strip_width_m > 0 else 0
        heat_reduction = round(min(1.0, 0.15 + tree_strip_width_m * 0.18), 2)
        carbon_offset = round(trees_count * DEFAULT_CO2_KG_PER_TREE_PER_YR / 1000, 1)
        flood_risk = round(-1.5 - (permeable_paving_pct * 0.08), 1)
        traffic_gain = round(min(35.0, 18.0 + span_km * 12.0), 1)
        headroom = (budget_crores - base_cost) if budget_crores is not None else None
        return {
            "estimated_cost_crores": round(base_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": heat_reduction,
            "traffic_change_pct": traffic_gain,
            "carbon_offset_t_per_yr": carbon_offset,
            "flood_risk_change_pct": flood_risk,
            "trees_count": trees_count,
            "permeable_paving_pct": permeable_paving_pct,
        }

    def estimate_water_line(
        self,
        length_km: float,
        permeable_paving_pct: float = 20.0,
        tree_strip_width_m: float = 1.0,
        budget_crores: Optional[float] = None,
    ) -> dict:
        base_cost = length_km * WATER_LINE_COST_PER_KM + (permeable_paving_pct * 0.015 * length_km)
        trees_count = int(length_km * 70) if tree_strip_width_m > 0 else 0
        heat_reduction = round(min(0.9, 0.15 + tree_strip_width_m * 0.2), 2)
        carbon_offset = round(trees_count * DEFAULT_CO2_KG_PER_TREE_PER_YR / 1000, 1)
        flood_risk = round(-2.0 - (permeable_paving_pct * 0.1), 1)
        headroom = (budget_crores - base_cost) if budget_crores is not None else None
        return {
            "estimated_cost_crores": round(base_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": heat_reduction,
            "traffic_change_pct": 0.0,
            "carbon_offset_t_per_yr": carbon_offset,
            "flood_risk_change_pct": flood_risk,
            "trees_count": trees_count,
            "permeable_paving_pct": permeable_paving_pct,
        }

    def estimate_general(
        self,
        spatial_form: str = "corridor",
        length_km: float = 2.0,
        area_hectares: float = 2.5,
        tree_strip_width_m: float = 2.0,
        tree_cost_per_sapling: float = 350,
        mature_canopy_radius_m: float = 6.0,
        co2_kg_per_yr: float = DEFAULT_CO2_KG_PER_TREE_PER_YR,
        heat_reduction_factor: float = 0.0040,
        permeable_paving_pct: float = 25.0,
        capex_intensity: float = 1.0,
        budget_crores: Optional[float] = None,
    ) -> dict:
        """Broad parametric estimator for any corridor or site/campus infrastructure project."""
        if spatial_form == "site":
            site_m2 = max(2000.0, area_hectares * 10000.0)
            base_cost = area_hectares * 4.5 * capex_intensity
            perm_area = site_m2 * (permeable_paving_pct / 100.0) * 0.45
            perm_cost = perm_area * 0.0000025
            trees_count = int(area_hectares * 65 * (max(0.5, tree_strip_width_m) / 2.0)) if tree_strip_width_m > 0 else 0
            traffic_gain = round(min(22.0, 6.0 + capex_intensity * 6.0), 1)
        else:
            corridor_m2 = max(5000.0, length_km * 1000.0 * (12.0 + tree_strip_width_m * 2))
            base_cost = length_km * 3.2 * capex_intensity
            perm_area = length_km * 1000.0 * 4.0 * (permeable_paving_pct / 100.0)
            perm_cost = perm_area * 0.0000025
            trees_count = int((length_km * 1000.0 * 2) / 9.0) if tree_strip_width_m > 0 else 0
            site_m2 = corridor_m2
            traffic_gain = round(min(30.0, 10.0 + capex_intensity * 10.0), 1)

        tree_cost = trees_count * (tree_cost_per_sapling + TREE_PLANTING_OVERHEAD_PER_SAPLING) / 1e7
        total_cost = base_cost + perm_cost + tree_cost

        canopy_area_m2 = trees_count * math.pi * (mature_canopy_radius_m ** 2)
        canopy_ratio = min(1.0, canopy_area_m2 / site_m2)
        species_scale = heat_reduction_factor / 0.0040
        heat_reduction = (
            round(min(2.5, 2.0 * (canopy_ratio ** 0.55) * species_scale), 2)
            if trees_count > 0
            else 0.0
        )

        carbon_offset_t_per_yr = trees_count * co2_kg_per_yr / 1000.0
        flood_risk_change = -1 * (permeable_paving_pct * 0.16) - (tree_strip_width_m * 1.1)
        headroom = (budget_crores - total_cost) if budget_crores is not None else None

        return {
            "estimated_cost_crores": round(total_cost, 2),
            "cost_headroom_crores": round(headroom, 2) if headroom is not None else None,
            "heat_reduction_c": round(heat_reduction, 2),
            "traffic_change_pct": traffic_gain,
            "carbon_offset_t_per_yr": round(carbon_offset_t_per_yr, 1),
            "flood_risk_change_pct": round(flood_risk_change, 1),
            "trees_count": trees_count,
            "canopy_area_m2": round(canopy_area_m2, 0),
            "permeable_area_m2": round(perm_area, 0),
        }

    def estimate(self, project_type: str, **kwargs) -> dict:
        if project_type == "road":
            return self.estimate_road(**kwargs)
        elif project_type == "metro":
            return self.estimate_metro(**kwargs)
        elif project_type == "drainage":
            return self.estimate_drainage(**kwargs)
        elif project_type == "park":
            return self.estimate_park(**kwargs)
        elif project_type == "bridge":
            return self.estimate_bridge(**kwargs)
        elif project_type == "water_line":
            return self.estimate_water_line(**kwargs)
        return self.estimate_road(**kwargs)


_estimator = None


def get_estimator() -> PCMCEstimator:
    global _estimator
    if _estimator is None:
        _estimator = PCMCEstimator()
    return _estimator
