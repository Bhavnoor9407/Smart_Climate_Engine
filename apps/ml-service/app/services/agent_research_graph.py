"""
LangGraph Multi-Tool Climate Research & RAG Agent (100% Free & Open-Source)
Orchestrates a real LangGraph StateGraph that:
1. Plans which free/open-source LangChain tools to call (via local Ollama JSON planner when online,
   or deterministic intent router when offline).
2. Executes selected tools (Open-Meteo weather/flood/AQI, PostGIS sensors, climate rules,
   FAISS RAG search, DuckDuckGo web search, Wikipedia, arXiv, URL document fetch, tree heat model).
3. Conditionally triggers internet document ingestion into FAISS RAG if local knowledge is sparse.
4. Synthesizes a cited executive answer using Ollama (llama3:8b) or grounded deterministic formatting.
"""

import json
import logging
import re
from typing import Any, Dict, List, Optional, TypedDict

from langgraph.graph import END, StateGraph

from .llm_provider import check_llm_status, invoke_open_source_llm
from .pcmc_external_tools import call_tool_by_name, get_all_langchain_tools, map_tool
from .rag_pipeline import get_rag_pipeline

logger = logging.getLogger(__name__)


class ResearchAgentState(TypedDict):
    query: str
    region: str
    auto_ingest_web: bool
    max_web_results: int
    urls_to_fetch: List[str]
    planned_calls: List[Dict[str, Any]]
    tool_outputs: List[Dict[str, Any]]
    rag_hits: List[Dict[str, Any]]
    needs_web_fallback: bool
    web_fallback_done: bool
    final_answer: str
    llm_mode: str
    sources: List[Dict[str, Any]]


def _extract_urls(text: str) -> List[str]:
    return re.findall(r"https?://[^\s<>\"')]+", text or "")


def _extract_json_array(raw: str) -> Optional[List[Dict[str, Any]]]:
    match = re.search(r"\[.*\]", raw or "", re.S)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
        if isinstance(parsed, list):
            return [x for x in parsed if isinstance(x, dict) and "tool" in x]
    except Exception:
        return None
    return None


def _deterministic_plan(query: str, region: str, urls: List[str], auto_ingest_web: bool, max_web_results: int) -> List[Dict[str, Any]]:
    """Fast, reliable intent-based tool router when no local LLM is reachable."""
    q = query.lower()
    calls: List[Dict[str, Any]] = []

    # Resolve coordinates from region or query
    loc = map_tool.resolve_location(region or query)
    lon, lat = loc["coords"]

    # Always check RAG knowledge base first
    calls.append({"tool": "rag_knowledge_search", "args": {"query": query, "k": 4}})

    # Explicit URLs in message -> fetch & ingest into RAG
    for u in urls[:2]:
        calls.append({"tool": "fetch_web_document", "args": {"url": u, "ingest_to_rag": True}})

    if any(w in q for w in ["weather", "rain", "monsoon", "flood", "river", "discharge", "heat", "temp", "forecast", "climate", "today", "live"]):
        calls.append({"tool": "live_weather_and_flood", "args": {"latitude": lat, "longitude": lon}})

    if any(w in q for w in ["aqi", "air", "pm2.5", "pm10", "pollution", "smog", "ozone", "no2", "quality"]):
        calls.append({"tool": "live_air_quality", "args": {"latitude": lat, "longitude": lon}})

    if any(w in q for w in ["sensor", "postgis", "gauge", "station", "telemetry", "nearest"]):
        calls.append({"tool": "postgis_sensor_query", "args": {"latitude": lat, "longitude": lon, "limit": 5}})

    if any(w in q for w in ["rule", "policy", "compliance", "mandate", "strip", "permeable", "norm"]):
        pt = "road"
        for cand_pt in ("metro", "drainage", "park", "bridge", "water_line", "road"):
            if cand_pt.replace("_", " ") in q or cand_pt in q:
                pt = cand_pt
                break
        calls.append({"tool": "climate_rules_lookup", "args": {"project_type": pt}})

    if any(w in q for w in ["tree", "canopy", "neem", "peepal", "banyan", "rain tree", "cooling", "plantation"]):
        count_m = re.search(r"\b(\d{2,5})\s*(?:trees|saplings)\b", q)
        trees_count = int(count_m.group(1)) if count_m else 250
        species = "neem"
        for sp in ("banyan", "peepal", "rain_tree", "neem"):
            if sp.replace("_", " ") in q:
                species = sp
                break
        calls.append({"tool": "tree_heat_cooling_model", "args": {"trees_count": trees_count, "species_key": species}})

    if any(w in q for w in ["paper", "research", "arxiv", "study", "journal", "scientific", "literature"]):
        calls.append({"tool": "arxiv_research", "args": {"query": query, "max_results": 2, "ingest_to_rag": True}})

    if any(w in q for w in ["wiki", "wikipedia", "what is", "define", "explain", "concept"]):
        calls.append({"tool": "wikipedia_research", "args": {"topic": query, "max_results": 1, "ingest_to_rag": True}})

    if auto_ingest_web or any(w in q for w in ["search", "internet", "online", "web", "latest", "news", "guideline", "report"]):
        calls.append(
            {
                "tool": "web_search_internet",
                "args": {"query": query, "max_results": max_web_results, "ingest_to_rag": auto_ingest_web},
            }
        )

    return calls


def node_plan_tools(state: ResearchAgentState) -> ResearchAgentState:
    """LangGraph Node 1: Plan which free/open-source LangChain tools to invoke."""
    urls = list(dict.fromkeys((state.get("urls_to_fetch") or []) + _extract_urls(state["query"])))
    state["urls_to_fetch"] = urls

    status = check_llm_status()
    if status["available"]:
        tool_list = "\n".join(f"- {t.name}: {t.description}" for t in get_all_langchain_tools())
        loc = map_tool.resolve_location(state.get("region") or state["query"])
        lon, lat = loc["coords"]
        sys_prompt = (
            "You are a tool-calling planner for the Smart Climate Engine.\n"
            f"Region coordinates: latitude={lat}, longitude={lon} ({loc['matched_location']}).\n"
            "Available free open-source tools:\n"
            f"{tool_list}\n\n"
            "Respond ONLY with a valid JSON array of 2 to 4 tool calls like:\n"
            '[{"tool": "rag_knowledge_search", "args": {"query": "...", "k": 4}}]\n'
            "Always include rag_knowledge_search. Include live_weather_and_flood / live_air_quality / web_search_internet / arxiv_research / wikipedia_research when helpful."
        )
        llm_out = invoke_open_source_llm(sys_prompt, state["query"], temperature=0.0, num_predict=256)
        if llm_out:
            planned = _extract_json_array(llm_out["content"])
            valid_names = {t.name for t in get_all_langchain_tools()}
            if planned:
                filtered = [p for p in planned if p.get("tool") in valid_names][:5]
                if filtered:
                    if not any(p["tool"] == "rag_knowledge_search" for p in filtered):
                        filtered.insert(0, {"tool": "rag_knowledge_search", "args": {"query": state["query"], "k": 4}})
                    for u in urls[:2]:
                        if not any(p["tool"] == "fetch_web_document" and p.get("args", {}).get("url") == u for p in filtered):
                            filtered.append({"tool": "fetch_web_document", "args": {"url": u, "ingest_to_rag": True}})
                    state["planned_calls"] = filtered
                    state["llm_mode"] = f"{llm_out['provider']}:{llm_out['model']}"
                    return state

    state["planned_calls"] = _deterministic_plan(
        state["query"],
        state.get("region", "PCMC"),
        urls,
        state.get("auto_ingest_web", False),
        state.get("max_web_results", 3),
    )
    state["llm_mode"] = "deterministic_router"
    return state


def node_execute_tools(state: ResearchAgentState) -> ResearchAgentState:
    """LangGraph Node 2: Invoke planned LangChain tools safely and collect structured outputs + citations."""
    outputs: List[Dict[str, Any]] = list(state.get("tool_outputs") or [])
    rag_hits: List[Dict[str, Any]] = list(state.get("rag_hits") or [])
    sources: List[Dict[str, Any]] = list(state.get("sources") or [])
    seen_urls = {s.get("url") or s.get("title") for s in sources}

    for call in state.get("planned_calls") or []:
        name = call.get("tool", "")
        args = call.get("args") or {}
        try:
            res = call_tool_by_name(name, args)
            outputs.append(res)
            payload = res.get("result")

            if name == "rag_knowledge_search" and isinstance(payload, dict):
                for m in payload.get("matches", []):
                    rag_hits.append(m)
                    key = m.get("url") or m.get("title")
                    if key and key not in seen_urls:
                        seen_urls.add(key)
                        sources.append(
                            {
                                "title": m.get("title"),
                                "url": m.get("url"),
                                "source_type": m.get("source_type"),
                                "score": m.get("score"),
                            }
                        )
            elif name == "web_search_internet" and isinstance(payload, dict):
                items = payload.get("ingested") or payload.get("results") or []
                for item in items:
                    key = item.get("url") or item.get("title")
                    if key and key not in seen_urls:
                        seen_urls.add(key)
                        sources.append(
                            {
                                "title": item.get("title"),
                                "url": item.get("url"),
                                "source_type": item.get("source_type", "web_search"),
                            }
                        )
            elif name in ("fetch_web_document", "wikipedia_research", "arxiv_research") and isinstance(payload, dict):
                items = payload.get("ingested") or ([payload] if payload.get("title") else [])
                for item in items:
                    key = item.get("url") or item.get("title")
                    if key and key not in seen_urls:
                        seen_urls.add(key)
                        sources.append(
                            {
                                "title": item.get("title"),
                                "url": item.get("url"),
                                "source_type": item.get("source_type", name),
                            }
                        )
        except Exception as exc:
            logger.warning("Tool '%s' execution error: %s", name, exc)
            outputs.append({"tool": name, "args": args, "error": str(exc)})

    state["tool_outputs"] = outputs
    state["rag_hits"] = rag_hits
    state["sources"] = sources

    # Check whether we need an automatic internet RAG fallback
    top_score = max((h.get("score", 0.0) for h in rag_hits), default=0.0)
    already_searched_web = any(o.get("tool") in ("web_search_internet", "wikipedia_research", "arxiv_research") for o in outputs)
    state["needs_web_fallback"] = (
        state.get("auto_ingest_web", False)
        and not state.get("web_fallback_done", False)
        and not already_searched_web
        and (len(rag_hits) < 2 or top_score < 0.35)
    )
    return state


def route_after_tools(state: ResearchAgentState) -> str:
    """Conditional LangGraph edge: fetch internet documents into RAG if local hits are weak."""
    if state.get("needs_web_fallback"):
        return "web_rag_enrich"
    return "synthesize"


def node_web_rag_enrich(state: ResearchAgentState) -> ResearchAgentState:
    """LangGraph Node 3 (conditional): Fetch free web + Wikipedia context, index into FAISS, re-query RAG."""
    rag = get_rag_pipeline()
    outputs = list(state.get("tool_outputs") or [])
    sources = list(state.get("sources") or [])
    seen_urls = {s.get("url") or s.get("title") for s in sources}

    try:
        web_res = rag.ingest_web_search(state["query"], max_results=min(state.get("max_web_results", 3), 3), fetch_full_pages=False)
        outputs.append({"tool": "auto_web_rag_ingest", "args": {"query": state["query"]}, "result": web_res})
        for item in web_res.get("ingested", []):
            key = item.get("url") or item.get("title")
            if key and key not in seen_urls:
                seen_urls.add(key)
                sources.append({"title": item.get("title"), "url": item.get("url"), "source_type": item.get("source_type")})
    except Exception as exc:
        outputs.append({"tool": "auto_web_rag_ingest", "error": str(exc)})

    try:
        wiki_res = rag.ingest_wikipedia(state["query"], max_results=1)
        outputs.append({"tool": "auto_wikipedia_rag_ingest", "args": {"topic": state["query"]}, "result": wiki_res})
        for item in wiki_res.get("ingested", []):
            key = item.get("url") or item.get("title")
            if key and key not in seen_urls:
                seen_urls.add(key)
                sources.append({"title": item.get("title"), "url": item.get("url"), "source_type": "wikipedia"})
    except Exception as exc:
        outputs.append({"tool": "auto_wikipedia_rag_ingest", "error": str(exc)})

    state["rag_hits"] = rag.retrieve(state["query"], k=4)
    state["tool_outputs"] = outputs
    state["sources"] = sources
    state["web_fallback_done"] = True
    state["needs_web_fallback"] = False
    return state


def node_synthesize(state: ResearchAgentState) -> ResearchAgentState:
    """LangGraph Node 4: Synthesize grounded answer with citations via Ollama or deterministic template."""
    tool_outputs = state.get("tool_outputs") or []
    rag_hits = state.get("rag_hits") or []
    sources = state.get("sources") or []

    # Compact context block for local LLM
    ctx_parts: List[str] = []
    for o in tool_outputs:
        if o.get("error"):
            continue
        tool_name = o.get("tool")
        if tool_name == "rag_knowledge_search":
            continue  # rendered separately below
        serialized = json.dumps(o.get("result"), ensure_ascii=False, default=str)[:1400]
        ctx_parts.append(f"[Tool: {tool_name}]\n{serialized}")

    if rag_hits:
        rag_block = "\n\n".join(
            f"- ({h.get('source_type')}, score {h.get('score')}) {h.get('title')} [{h.get('url')}]: {h.get('snippet')[:450]}"
            for h in rag_hits[:5]
        )
        ctx_parts.append(f"[RAG Retrieved Documents]\n{rag_block}")

    context_text = "\n\n".join(ctx_parts) if ctx_parts else "No external tool outputs available."

    sys_prompt = (
        "You are the Smart Climate Engine open-source AI decision analyst for Pune & PCMC.\n"
        "Answer clearly in concise Markdown using ONLY the verified tool outputs and RAG passages below. "
        "Include inline citations to source titles or URLs when referencing retrieved documents.\n\n"
        f"{context_text}"
    )
    llm_out = invoke_open_source_llm(sys_prompt, state["query"], temperature=0.2, num_predict=600)
    if llm_out:
        state["final_answer"] = llm_out["content"]
        state["llm_mode"] = f"{llm_out['provider']}:{llm_out['model']}"
        return state

    # Grounded deterministic synthesis
    sections: List[str] = [f"### Research Summary — {state.get('region', 'PCMC')}"]

    for o in tool_outputs:
        tname = o.get("tool")
        res = o.get("result")
        if not isinstance(res, dict) or o.get("error"):
            continue
        if tname == "live_weather_and_flood":
            w = res.get("weather") or {}
            fd = res.get("flood_discharge") or {}
            if w:
                sections.append(
                    f"**Live Weather & Flood (Open-Meteo):** {w.get('temperature_c')}°C "
                    f"(humidity {w.get('relative_humidity_pct')}%, wind {w.get('wind_speed_kmh')} km/h, "
                    f"7-day rain forecast **{w.get('forecast_7d_precipitation_mm')} mm**, "
                    f"peak temp {w.get('forecast_7d_peak_temp_c')}°C)"
                    + (f" · River discharge: **{fd.get('latest_m3s')} m³/s** (7d peak {fd.get('forecast_7d_peak_m3s')} m³/s)" if fd.get("latest_m3s") is not None else "")
                )
        elif tname == "live_air_quality":
            aq = res.get("air_quality") or {}
            if aq:
                sections.append(
                    f"**Live Air Quality (Open-Meteo):** US AQI **{aq.get('us_aqi')}**, "
                    f"PM2.5 {aq.get('pm2_5_ugm3')} µg/m³, PM10 {aq.get('pm10_ugm3')} µg/m³, "
                    f"NO₂ {aq.get('no2_ugm3')} µg/m³, O₃ {aq.get('ozone_ugm3')} µg/m³"
                )
        elif tname == "climate_rules_lookup" and res.get("rules"):
            r = res["rules"]
            sections.append(
                f"**PCMC Climate Rule ({r.get('rule_name')}):** min green cover {r.get('min_green_cover_pct')}%, "
                f"min tree strip {r.get('min_tree_strip_m')} m, required permeable paving {r.get('required_permeable_pct')}%. "
                f"{r.get('notes') or ''}"
            )
        elif tname == "tree_heat_cooling_model":
            sections.append(
                f"**Tree Cooling Model ({res.get('species_name')}):** {res.get('trees_count')} trees → "
                f"**-{res.get('temperature_reduction_c')}°C**, {res.get('carbon_sequestration_t_yr')} t CO₂/yr, "
                f"{res.get('water_requirement_kld')} kL/day water demand."
            )
        elif tname == "postgis_sensor_query" and res.get("sensors"):
            lines = ", ".join(f"{s['source']} ({s['variable']}: {s['value']} {s['unit']})" for s in res["sensors"][:4])
            sections.append(f"**Nearest PostGIS Sensors:** {lines}")
        elif tname == "web_search_internet":
            items = res.get("results") or res.get("ingested") or []
            if items:
                bullets = "\n".join(
                    f"- [{it.get('title')}]({it.get('url')})" + (f" — {it['snippet'][:140]}" if it.get("snippet") else "")
                    for it in items[:4]
                )
                sections.append(f"**Web Search Results (DuckDuckGo):**\n{bullets}")

    if rag_hits:
        bullets = "\n".join(
            f"- **{h.get('title')}** (`{h.get('source_type')}`, score `{h.get('score')}`): "
            f"{h.get('snippet', '')[:220].replace(chr(10), ' ')}…"
            for h in rag_hits[:4]
        )
        sections.append(f"**RAG Knowledge Base Matches:**\n{bullets}")

    if not sources and len(sections) == 1:
        sections.append("No matching documents or live tool records were returned for this query.")

    state["final_answer"] = "\n\n".join(sections)
    state["llm_mode"] = "deterministic_fallback"
    return state


def _build_research_graph():
    graph = StateGraph(ResearchAgentState)
    graph.add_node("plan_tools", node_plan_tools)
    graph.add_node("execute_tools", node_execute_tools)
    graph.add_node("web_rag_enrich", node_web_rag_enrich)
    graph.add_node("synthesize", node_synthesize)

    graph.set_entry_point("plan_tools")
    graph.add_edge("plan_tools", "execute_tools")
    graph.add_conditional_edges(
        "execute_tools",
        route_after_tools,
        {
            "web_rag_enrich": "web_rag_enrich",
            "synthesize": "synthesize",
        },
    )
    graph.add_edge("web_rag_enrich", "synthesize")
    graph.add_edge("synthesize", END)
    return graph.compile()


_research_graph = _build_research_graph()


def run_research_agent(
    query: str,
    region: str = "PCMC Municipal Area",
    auto_ingest_web: bool = True,
    max_web_results: int = 3,
    urls_to_fetch: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Runs the compiled LangGraph multi-tool research & RAG workflow."""
    initial_state: ResearchAgentState = {
        "query": query,
        "region": region,
        "auto_ingest_web": auto_ingest_web,
        "max_web_results": max_web_results,
        "urls_to_fetch": urls_to_fetch or [],
        "planned_calls": [],
        "tool_outputs": [],
        "rag_hits": [],
        "needs_web_fallback": False,
        "web_fallback_done": False,
        "final_answer": "",
        "llm_mode": "deterministic_fallback",
        "sources": [],
    }
    final = _research_graph.invoke(initial_state)
    return {
        "success": True,
        "workflow_engine": "langgraph",
        "query": query,
        "region": region,
        "answer": final["final_answer"],
        "llm_mode": final["llm_mode"],
        "tools_called": [o.get("tool") for o in final["tool_outputs"]],
        "tool_outputs": final["tool_outputs"],
        "rag_matches": final["rag_hits"],
        "sources": final["sources"],
    }
