from pydantic import BaseModel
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
