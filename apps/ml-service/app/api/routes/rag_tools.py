"""
FastAPI Router for Free & Open-Source RAG Pipeline, Internet Document Ingestion,
LangChain Tool Registry, and LangGraph Research Agent.
"""

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.agent_research_graph import run_research_agent
from app.services.llm_provider import check_llm_status
from app.services.pcmc_external_tools import call_tool_by_name, get_tool_registry_metadata
from app.services.rag_pipeline import get_rag_pipeline

router = APIRouter(tags=["RAG, Tools & LangGraph Agent"])


class RAGQueryRequest(BaseModel):
    query: str = Field(..., min_length=2)
    k: int = Field(default=4, ge=1, le=20)
    source_types: Optional[List[str]] = None


class IngestURLRequest(BaseModel):
    url: str = Field(..., min_length=8)
    source_type: str = "web_document"
    tags: Optional[List[str]] = None


class IngestWebSearchRequest(BaseModel):
    query: str = Field(..., min_length=2)
    max_results: int = Field(default=3, ge=1, le=8)
    fetch_full_pages: bool = True


class IngestWikiRequest(BaseModel):
    topic: str = Field(..., min_length=2)
    max_results: int = Field(default=2, ge=1, le=5)


class IngestArxivRequest(BaseModel):
    query: str = Field(..., min_length=2)
    max_results: int = Field(default=3, ge=1, le=8)


class IngestTextRequest(BaseModel):
    title: str = Field(..., min_length=2)
    text: str = Field(..., min_length=20)
    source_type: str = "custom"
    url: Optional[str] = None
    metadata: Optional[Dict[str, Any]] = None


class ToolCallRequest(BaseModel):
    tool_name: str
    args: Dict[str, Any] = Field(default_factory=dict)


class AgentResearchRequest(BaseModel):
    query: str = Field(..., min_length=3)
    region: str = "PCMC Municipal Area"
    auto_ingest_web: bool = True
    max_web_results: int = Field(default=3, ge=1, le=5)
    urls_to_fetch: Optional[List[str]] = None


@router.get("/api/v1/rag/status")
def rag_status():
    """Returns status of the open-source RAG vector store, embedding backend, and local Ollama LLM."""
    rag = get_rag_pipeline()
    return {
        "success": True,
        "rag": rag.stats(),
        "llm": check_llm_status(),
    }


@router.get("/api/v1/rag/sources")
def list_rag_sources():
    """Lists all indexed documents in the local FAISS RAG store."""
    rag = get_rag_pipeline()
    sources = rag.list_sources()
    return {"success": True, "count": len(sources), "sources": sources}


@router.delete("/api/v1/rag/sources/{source_id}")
def delete_rag_source(source_id: str):
    """Deletes a document source and rebuilds the FAISS index."""
    rag = get_rag_pipeline()
    deleted = rag.delete_source(source_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"RAG source '{source_id}' not found")
    return {"success": True, "deleted_source_id": source_id}


@router.post("/api/v1/rag/query")
def query_rag(payload: RAGQueryRequest):
    """Performs semantic retrieval over indexed policy, uploaded, and internet documents."""
    rag = get_rag_pipeline()
    matches = rag.retrieve(payload.query, k=payload.k, source_types=payload.source_types)
    return {"success": True, "query": payload.query, "count": len(matches), "matches": matches}


@router.post("/api/v1/rag/ingest/url")
def ingest_url(payload: IngestURLRequest):
    """Fetches a public HTML/PDF document from the internet, chunks it, and stores it in FAISS RAG."""
    try:
        rec = get_rag_pipeline().ingest_url(payload.url, source_type=payload.source_type, tags=payload.tags)
        return {"success": True, "source": rec}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch or ingest URL: {exc}")


@router.post("/api/v1/rag/ingest/web")
def ingest_web_search(payload: IngestWebSearchRequest):
    """Searches DuckDuckGo (free, no key) and ingests top web results into the RAG vector store."""
    try:
        result = get_rag_pipeline().ingest_web_search(
            payload.query,
            max_results=payload.max_results,
            fetch_full_pages=payload.fetch_full_pages,
        )
        return {"success": True, **result}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Web search ingestion failed: {exc}")


@router.post("/api/v1/rag/ingest/wikipedia")
def ingest_wikipedia(payload: IngestWikiRequest):
    """Fetches free Wikipedia summaries and ingests them into the RAG vector store."""
    try:
        result = get_rag_pipeline().ingest_wikipedia(payload.topic, max_results=payload.max_results)
        return {"success": True, **result}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Wikipedia ingestion failed: {exc}")


@router.post("/api/v1/rag/ingest/arxiv")
def ingest_arxiv(payload: IngestArxivRequest):
    """Fetches open-access arXiv paper abstracts and ingests them into the RAG vector store."""
    try:
        result = get_rag_pipeline().ingest_arxiv(payload.query, max_results=payload.max_results)
        return {"success": True, **result}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"arXiv ingestion failed: {exc}")


@router.post("/api/v1/rag/ingest/text")
def ingest_text(payload: IngestTextRequest):
    """Ingests custom text/policy content directly into the RAG vector store."""
    try:
        rec = get_rag_pipeline().ingest_text(
            text=payload.text,
            title=payload.title,
            source_type=payload.source_type,
            url=payload.url,
            extra_metadata=payload.metadata,
        )
        return {"success": True, "source": rec}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/api/v1/rag/seed")
def seed_rag_from_db():
    """(Re)indexes PostgreSQL climate rules, tree species, historical projects & uploaded files."""
    try:
        result = get_rag_pipeline().seed_from_postgres()
        return {"success": True, **result}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"RAG seed failed: {exc}")


@router.get("/api/v1/tools")
def list_tools():
    """Lists all registered free & open-source LangChain tools (zero paid API keys)."""
    tools = get_tool_registry_metadata()
    return {"success": True, "count": len(tools), "tools": tools}


@router.post("/api/v1/tools/call")
def execute_tool(payload: ToolCallRequest):
    """Directly executes any registered LangChain tool by name with JSON arguments."""
    try:
        return {"success": True, **call_tool_by_name(payload.tool_name, payload.args)}
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Tool execution failed: {exc}")


@router.post("/api/v1/agent/research")
def agent_research(payload: AgentResearchRequest):
    """Runs the compiled LangGraph multi-tool research & RAG agent."""
    try:
        return run_research_agent(
            query=payload.query,
            region=payload.region,
            auto_ingest_web=payload.auto_ingest_web,
            max_web_results=payload.max_web_results,
            urls_to_fetch=payload.urls_to_fetch,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Research agent failed: {exc}")
