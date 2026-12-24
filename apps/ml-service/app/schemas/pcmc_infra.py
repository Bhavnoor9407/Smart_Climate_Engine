import math
from pydantic import BaseModel, model_validator
from typing import Optional


class InfraRequestInput(BaseModel):
    raw_request: str
    officer_name: str = "PCMC Officer"
    officer_email: Optional[str] = None
    enable_web_research: bool = False


class WeightOverride(BaseModel):
    priority_flood: float = 0.25
    priority_heat: float = 0.25
    priority_traffic: float = 0.25
    priority_cost: float = 0.25


class SimulateInput(BaseModel):
    project_type: str
    length_km: float = 2.0
    area_hectares: Optional[float] = None
    spatial_form: str = "corridor"  # "corridor" | "site"
    custom_label: Optional[str] = None
    budget_crores: float = 50.0
    deadline_months: Optional[int] = None
    green_infra_requested: bool = True
    road_width_target_m: Optional[float] = None
    tree_strip_width_m: Optional[float] = None
    permeable_paving_pct: Optional[float] = None
    tree_species: Optional[str] = None
    weights: WeightOverride = WeightOverride()

    @model_validator(mode="before")
    @classmethod
    def validate_park_area(cls, data):
        if not isinstance(data, dict) or data.get("project_type") != "park":
            return data
        area = data.get("area_hectares")
        if area is None:
            return data
        if isinstance(area, bool):
            raise ValueError("area_hectares must be a positive finite number")
        try:
            value = float(area)
        except (TypeError, ValueError) as exc:
            raise ValueError("area_hectares must be a positive finite number") from exc
        if not math.isfinite(value) or value <= 0:
            raise ValueError("area_hectares must be a positive finite number")
        return data
