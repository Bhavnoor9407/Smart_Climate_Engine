"""
PCMC LangGraph Decision Workflow (Real LangGraph StateGraph)
Orchestrates the multi-stage municipal decision intelligence pipeline:
Stage 1: NLP Query Parsing & Intent Extraction
Stage 2: External Tools Enrichment (GIS Corridor + PostGIS Sensors + Open-Meteo Live Weather/Flood/AQI)
Stage 3: RAG Knowledge Retrieval (+ conditional DuckDuckGo/Wikipedia/arXiv Internet Fetch)
Stage 4: PostgreSQL Climate Rules Compliance Auditing
Stage 5: Multi-Hazard Physics Modeling & Multi-Objective Pareto Optimization
Stage 6: Explainable AI Synthesis (Local Ollama Llama3 via LangChain or Grounded Fallback)
"""
import logging
from typing import Any, Dict, List, Optional, TypedDict

from langgraph.graph import END, StateGraph

from app.db import query_all, query_one
from .llm_provider import invoke_open_source_llm
from .pcmc_ai_explainer import get_explainer
from .pcmc_external_tools import map_tool, open_meteo_tool, web_tool
from .pcmc_nlp_parser import ParsedRequest, get_parser
from .pcmc_optimizer import generate_candidates
from .rag_pipeline import get_rag_pipeline

logger = logging.getLogger(__name__)


class PipelineState(TypedDict):
    raw_request: str
    officer_name: str
    enable_web_research: bool
    parsed: Optional[dict]
    gis_enrichment: Optional[dict]
    live_conditions: Optional[dict]
    benchmark_data: Optional[dict]
    rag_sources: Optional[List[dict]]
    climate_rules: Optional[dict]
    candidates: Optional[List[dict]]
    explained_candidates: Optional[List[dict]]
    summary: Optional[str]
    llm_mode: Optional[str]
    tool_trace: List[str]
    error: Optional[str]


def stage_parse(state: PipelineState) -> PipelineState:
    """Stage 1: NLP parsing to decompose officer query."""
    trace = list(state.get("tool_trace") or [])
    try:
        parser = get_parser()
        parsed: ParsedRequest = parser.parse(state["raw_request"])
        state["parsed"] = parsed.model_dump()
        trace.append("nlp_parser")
    except Exception as e:
        state["error"] = f"NLP Parse Error: {str(e)}"
    state["tool_trace"] = trace
    return state


def stage_enrich_external_tools(state: PipelineState) -> PipelineState:
    """Stage 2: Corridor GIS + PostGIS sensor telemetry + free Open-Meteo weather/flood/AQI."""
    trace = list(state.get("tool_trace") or [])
    parsed = state["parsed"] or {}
    start_loc = parsed.get("start_location") or "Nigdi"
    end_loc = parsed.get("end_location") or start_loc
    project_type = parsed.get("project_type", "road")

    gis_data = map_tool.compute_corridor_metrics(start_loc, end_loc)
    trace.append("geocode_and_corridor")

    c1 = gis_data["start_point"]["coords"]
    c2 = gis_data["end_point"]["coords"]
    mid_lon = (c1[0] + c2[0]) / 2.0
    mid_lat = (c1[1] + c2[1]) / 2.0

    # Query nearest real PostGIS environmental sensors to corridor midpoint
    try:
        sensors = query_all(
            """
            SELECT
                source,
                variable,
                value,
                unit,
                ROUND((ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography) / 1000.0)::numeric, 2)::float AS distance_km
            FROM environmental.data_points
            ORDER BY ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography) ASC
            LIMIT 4
            """,
            (mid_lon, mid_lat, mid_lon, mid_lat),
        )
        gis_data["nearby_sensors"] = sensors
        trace.append("postgis_sensor_query")
    except Exception as exc:
        logger.debug("PostGIS sensor lookup failed: %s", exc)
        gis_data["nearby_sensors"] = []

    # Fetch live free Open-Meteo weather, flood discharge & air quality
    live_conditions: Dict[str, Any] = {}
    try:
        wf = open_meteo_tool.get_weather_and_flood(mid_lat, mid_lon)
        live_conditions["weather"] = wf.get("weather")
        live_conditions["flood_discharge"] = wf.get("flood_discharge")
        trace.append("live_weather_and_flood")
    except Exception as exc:
        logger.debug("Open-Meteo weather/flood error: %s", exc)

    try:
        aq = open_meteo_tool.get_air_quality(mid_lat, mid_lon)
        live_conditions["air_quality"] = aq.get("air_quality")
        trace.append("live_air_quality")
    except Exception as exc:
        logger.debug("Open-Meteo AQI error: %s", exc)

    state["gis_enrichment"] = gis_data
    state["live_conditions"] = live_conditions
    state["benchmark_data"] = web_tool.get_project_benchmark(project_type)
    state["tool_trace"] = trace
    return state


def stage_rag_retrieve(state: PipelineState) -> PipelineState:
    """Stage 3a: Retrieve relevant policy, historical projects, uploaded & web docs from FAISS RAG."""
    trace = list(state.get("tool_trace") or [])
    parsed = state["parsed"] or {}
    pt = parsed.get("project_type", "road")
    loc = parsed.get("location_description") or (state.get("gis_enrichment") or {}).get("corridor") or "PCMC"
    rag_query = f"PCMC {pt} climate resilience {loc} {state['raw_request']}"

    try:
        rag = get_rag_pipeline()
        hits = rag.retrieve(rag_query, k=4)
        state["rag_sources"] = hits
        trace.append("rag_knowledge_search")
    except Exception as exc:
        logger.warning("RAG retrieve error in pipeline: %s", exc)
        state["rag_sources"] = []

    state["tool_trace"] = trace
    return state


def stage_web_rag_enrich(state: PipelineState) -> PipelineState:
    """Stage 3b (conditional): Fetch free internet docs via DuckDuckGo/Wikipedia and index into RAG."""
    trace = list(state.get("tool_trace") or [])
    parsed = state["parsed"] or {}
    pt = parsed.get("project_type", "road").replace("_", " ")
    search_query = f"PCMC Pune climate resilient {pt} green infrastructure"

    try:
        rag = get_rag_pipeline()
        rag.ingest_web_search(search_query, max_results=2, fetch_full_pages=False)
        trace.append("web_search_internet")
        state["rag_sources"] = rag.retrieve(f"{search_query} {state['raw_request']}", k=4)
    except Exception as exc:
        logger.debug("Conditional web RAG enrich failed: %s", exc)

    state["tool_trace"] = trace
    return state


def stage_climate_rules(state: PipelineState) -> PipelineState:
    """Stage 4: Load PCMC Climate Action Plan rules from PostgreSQL."""
    trace = list(state.get("tool_trace") or [])
    pt = (state["parsed"] or {}).get("project_type", "road")
    row = query_one(
        """
        SELECT
            rule_name,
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
        (pt,),
    )
    if not row:
        state["error"] = f"Missing climate.rules entry for project_type '{pt}'"
        return state

    cleaned = {k: v for k, v in row.items() if v is not None}
    state["climate_rules"] = cleaned
    trace.append("climate_rules_lookup")
    state["tool_trace"] = trace
    return state


def stage_optimize_and_model(state: PipelineState) -> PipelineState:
    """Stage 5: Run physics simulation & multi-objective Pareto optimization."""
    trace = list(state.get("tool_trace") or [])
    parsed = state["parsed"] or {}
    gis = state.get("gis_enrichment") or {}

    project_type = parsed.get("project_type", "road")
    length_km = gis.get("distance_km") or 2.0
    budget = parsed.get("budget_crores") or 25.0

    candidates = generate_candidates(
        project_type=project_type,
        length_km=length_km,
        budget_crores=budget,
        deadline_months=parsed.get("deadline_months"),
        priority_flood=0.25,
        priority_heat=0.30,
        priority_traffic=0.25,
        priority_cost=0.20,
        green_infra_requested=True,
        road_width_target_m=parsed.get("road_width_target_m"),
    )

    state["candidates"] = candidates
    trace.append("pareto_optimizer")
    state["tool_trace"] = trace
    return state


def stage_explain_and_brief(state: PipelineState) -> PipelineState:
    """Stage 6: Generate executive briefings via local Ollama (LangChain) or grounded fallback."""
    trace = list(state.get("tool_trace") or [])
    parsed = state["parsed"] or {}
    candidates = state.get("candidates") or []
    gis = state.get("gis_enrichment") or {}
    live = state.get("live_conditions") or {}
    rag_sources = state.get("rag_sources") or []
    explainer = get_explainer()

    location = parsed.get("location_description") or gis.get("corridor") or "PCMC Area"
    budget = parsed.get("budget_crores") or 25.0
    project_type = parsed.get("project_type", "road")

    explained = []
    for i, cand in enumerate(candidates):
        brief = explainer.explain_candidate(
            candidate=cand,
            project_type=project_type,
            location=location,
            budget_crores=budget,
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

    state["explained_candidates"] = explained
    base_summary = explainer.generate_summary(explained, project_type, location, budget)

    # Attempt free local Ollama executive synthesis enriched with RAG + live weather/AQI
    weather = live.get("weather") or {}
    aq = live.get("air_quality") or {}
    live_str = ""
    if weather:
        live_str += f"Live Open-Meteo weather: {weather.get('temperature_c')}°C, 7d rain {weather.get('forecast_7d_precipitation_mm')}mm. "
    if aq and aq.get("us_aqi") is not None:
        live_str += f"Live US AQI: {aq.get('us_aqi')} (PM2.5 {aq.get('pm2_5_ugm3')} µg/m³)."

    rag_str = "; ".join(f"{s.get('title')} ({s.get('source_type')})" for s in rag_sources[:3])
    llm_out = invoke_open_source_llm(
        system_prompt=(
            "You are a concise municipal climate resilience advisor for PCMC, Pune. "
            "Write a 2-3 sentence executive summary grounded ONLY in these verified figures:\n"
            f"Baseline Summary: {base_summary}\n"
            f"{live_str}\n"
            f"RAG Policy/Web Sources: {rag_str or 'None'}"
        ),
        user_prompt=f"Summarize the decision recommendation for: {state['raw_request']}",
        temperature=0.2,
        num_predict=220,
    )

    if llm_out:
        state["summary"] = llm_out["content"]
        state["llm_mode"] = f"{llm_out['provider']}:{llm_out['model']}"
        trace.append(f"llm_synthesis:{llm_out['provider']}")
    else:
        enriched = base_summary
        if live_str:
            enriched += f" {live_str.strip()}"
        state["summary"] = enriched
        state["llm_mode"] = "deterministic_fallback"

    state["tool_trace"] = trace
    return state


def _route_after_parse(state: PipelineState) -> str:
    return END if state.get("error") else "enrich_tools"


def _route_after_rag(state: PipelineState) -> str:
    if state.get("enable_web_research"):
        hits = state.get("rag_sources") or []
        top_score = max((h.get("score", 0.0) for h in hits), default=0.0)
        if len(hits) < 2 or top_score < 0.35:
            return "web_rag_enrich"
    return "audit_climate_rules"


def _route_after_rules(state: PipelineState) -> str:
    return END if state.get("error") else "optimize_and_model"


def _build_pipeline_graph():
    workflow = StateGraph(PipelineState)
    workflow.add_node("parse_request", stage_parse)
    workflow.add_node("enrich_tools", stage_enrich_external_tools)
    workflow.add_node("rag_retrieve", stage_rag_retrieve)
    workflow.add_node("web_rag_enrich", stage_web_rag_enrich)
    workflow.add_node("audit_climate_rules", stage_climate_rules)
    workflow.add_node("optimize_and_model", stage_optimize_and_model)
    workflow.add_node("explain_and_brief", stage_explain_and_brief)

    workflow.set_entry_point("parse_request")
    workflow.add_conditional_edges(
        "parse_request",
        _route_after_parse,
        {"enrich_tools": "enrich_tools", END: END},
    )
    workflow.add_edge("enrich_tools", "rag_retrieve")
    workflow.add_conditional_edges(
        "rag_retrieve",
        _route_after_rag,
        {
            "web_rag_enrich": "web_rag_enrich",
            "audit_climate_rules": "audit_climate_rules",
        },
    )
    workflow.add_edge("web_rag_enrich", "audit_climate_rules")
    workflow.add_conditional_edges(
        "audit_climate_rules",
        _route_after_rules,
        {"optimize_and_model": "optimize_and_model", END: END},
    )
    workflow.add_edge("optimize_and_model", "explain_and_brief")
    workflow.add_edge("explain_and_brief", END)
    return workflow.compile()


_compiled_pipeline = _build_pipeline_graph()


def run_pipeline(
    raw_request: str,
    officer_name: str = "PCMC Officer",
    enable_web_research: bool = False,
) -> dict:
    """Executes the compiled LangGraph 6-stage decision pipeline."""
    initial_state: PipelineState = {
        "raw_request": raw_request,
        "officer_name": officer_name,
        "enable_web_research": enable_web_research,
        "parsed": None,
        "gis_enrichment": None,
        "live_conditions": None,
        "benchmark_data": None,
        "rag_sources": None,
        "climate_rules": None,
        "candidates": None,
        "explained_candidates": None,
        "summary": None,
        "llm_mode": None,
        "tool_trace": [],
        "error": None,
    }

    state = _compiled_pipeline.invoke(initial_state)

    candidates = state.get("explained_candidates") or []
    recommended = candidates[0] if candidates else None
    gis = state.get("gis_enrichment") or {}

    return {
        "success": state.get("error") is None,
        "error": state.get("error"),
        "workflow_engine": "langgraph",
        "llm_mode": state.get("llm_mode") or "deterministic_fallback",
        "tool_trace": state.get("tool_trace") or [],
        "parsed_request": state.get("parsed"),
        "location": {
            "corridor": gis.get("corridor"),
            "estimated_length_km": gis.get("distance_km"),
            "start_coords": gis.get("start_point", {}).get("coords") if isinstance(gis.get("start_point"), dict) else None,
            "end_coords": gis.get("end_point", {}).get("coords") if isinstance(gis.get("end_point"), dict) else None,
            "uhi_baseline_severity_c": gis.get("avg_uhi_severity_c"),
            "flood_vulnerability": gis.get("dominant_vulnerability"),
            "nearby_sensors": gis.get("nearby_sensors", []),
        },
        "live_conditions": state.get("live_conditions") or {},
        "rag_sources": [
            {
                "title": s.get("title"),
                "url": s.get("url"),
                "source_type": s.get("source_type"),
                "score": s.get("score"),
            }
            for s in (state.get("rag_sources") or [])
        ],
        "climate_rules_applied": state.get("climate_rules"),
        "benchmark_data_source": (state.get("benchmark_data") or {}).get("source"),
        "candidates": candidates,
        "summary": state.get("summary"),
        "recommended": recommended,
    }
