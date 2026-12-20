"""
PCMC Infrastructure Decision API
Endpoints for the infrastructure decision intelligence workflow.
"""
from fastapi import APIRouter, HTTPException
from app.db import query_one
from app.schemas.pcmc_infra import InfraRequestInput, SimulateInput
from app.services.pcmc_langgraph_workflow import run_pipeline
from app.services.pcmc_optimizer import generate_candidates, load_tree_species_catalog
from app.services.pcmc_nlp_parser import get_parser
from app.services.pcmc_ai_explainer import get_explainer

router = APIRouter(prefix="/api/v1/infra", tags=["PCMC Infrastructure"])


@router.post("/analyze")
async def analyze_request(payload: InfraRequestInput):
    """
    Full pipeline: parse NL request -> enrich with PostGIS & GIS -> rules -> optimize -> explain.
    """
    try:
        result = run_pipeline(
            raw_request=payload.raw_request,
            officer_name=payload.officer_name,
            enable_web_research=payload.enable_web_research,
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/parse")
async def parse_request(payload: InfraRequestInput):
    """Parse a free-text request into structured fields only."""
    try:
        parser = get_parser()
        parsed = parser.parse(payload.raw_request)
        return {"success": True, "data": parsed.model_dump()}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/simulate")
async def simulate(payload: SimulateInput):
    """Run optimizer directly with explicit parameters (for UI simulator)."""
    try:
        candidates = generate_candidates(
            project_type=payload.project_type,
            length_km=payload.length_km,
            budget_crores=payload.budget_crores,
            deadline_months=payload.deadline_months,
            priority_flood=payload.weights.priority_flood,
            priority_heat=payload.weights.priority_heat,
            priority_traffic=payload.weights.priority_traffic,
            priority_cost=payload.weights.priority_cost,
            green_infra_requested=payload.green_infra_requested,
            road_width_target_m=payload.road_width_target_m,
            tree_strip_width_m=payload.tree_strip_width_m,
            permeable_paving_pct=payload.permeable_paving_pct,
            tree_species=payload.tree_species,
            area_hectares=payload.area_hectares,
            spatial_form=payload.spatial_form,
        )
        explainer = get_explainer()
        display_type = payload.custom_label or payload.project_type
        explained = []
        for i, cand in enumerate(candidates):
            brief = explainer.explain_candidate(
                candidate=cand,
                project_type=display_type,
                location="Custom Simulation",
                budget_crores=payload.budget_crores,
                rank=i + 1,
                is_recommended=(i == 0),
            )
            explained.append(
                {
                    **cand,
                    "brief": brief,
                    "rank": i + 1,
                    "is_recommended": (i == 0),
                }
            )
        return {"success": True, "data": {"candidates": explained, "count": len(explained)}}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/tree-species")
async def get_tree_species():
    """Return the tree species catalog from PostgreSQL."""
    try:
        catalog = load_tree_species_catalog()
        return {"success": True, "data": catalog}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/climate-rules/{project_type}")
async def get_climate_rules(project_type: str):
    """Return PCMC climate rules for a given project type from PostgreSQL."""
    row = query_one(
        """
        SELECT
            rule_name,
            project_type,
            min_tree_strip_m::float,
            min_green_cover_pct::float,
            max_impervious_pct::float,
            max_road_width_m::float,
            required_permeable_paving_pct::float AS required_permeable_pct,
            min_carbon_offset_t_per_km::float,
            max_flood_risk_increase_pct::float,
            notes
        FROM climate.rules
        WHERE project_type = %s
        LIMIT 1
        """,
        (project_type,),
    )
    if not row:
        raise HTTPException(status_code=404, detail=f"No rules found for project type '{project_type}'")
    return {"success": True, "project_type": project_type, "rules": row}
