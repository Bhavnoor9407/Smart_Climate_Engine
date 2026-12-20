"""
Free & Open-Source RAG Pipeline for Smart Climate Engine
Stack (100% Free, Open-Source, Zero Paid API Keys):
- Text Splitting : langchain_text_splitters.RecursiveCharacterTextSplitter
- Embeddings     : fastembed (BAAI/bge-small-en-v1.5, ONNX Runtime, Apache-2.0)
                   with automatic TF-IDF fallback if offline / unavailable
- Vector Store   : FAISS (langchain_community.vectorstores.FAISS) persisted to disk
- Internet Fetch : httpx + BeautifulSoup4 (HTML) + pypdf (PDF) + DuckDuckGo +
                   Wikipedia REST API + arXiv Atom API
- Local Sources  : PostgreSQL (climate.rules, tree_species, projects.historical,
                   environmental.uploaded_files) + uploaded PDF/CSV/GeoJSON/TXT files
"""

import datetime
import hashlib
import io
import ipaddress
import json
import logging
import os
import re
import socket
import threading
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import httpx
import numpy as np
from langchain_core.documents import Document
from langchain_core.embeddings import Embeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter

logger = logging.getLogger(__name__)

# Optional open-source dependencies (degrade gracefully if missing)
try:
    from bs4 import BeautifulSoup

    HAS_BS4 = True
except ImportError:
    HAS_BS4 = False

try:
    import lxml  # noqa: F401

    HAS_LXML = True
except ImportError:
    HAS_LXML = False

try:
    from pypdf import PdfReader

    HAS_PYPDF = True
except ImportError:
    HAS_PYPDF = False

try:
    from duckduckgo_search import DDGS

    HAS_DDGS = True
except ImportError:
    try:
        from ddgs import DDGS  # type: ignore

        HAS_DDGS = True
    except ImportError:
        HAS_DDGS = False

try:
    from langchain_community.vectorstores import FAISS

    HAS_FAISS = True
except ImportError:
    HAS_FAISS = False

try:
    from fastembed import TextEmbedding

    HAS_FASTEMBED = True
except ImportError:
    HAS_FASTEMBED = False

try:
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.metrics.pairwise import cosine_similarity

    HAS_SKLEARN = True
except ImportError:
    HAS_SKLEARN = False

DEFAULT_RAG_DIR = "/app/data/rag_index"
DEFAULT_EMBEDDING_MODEL = "BAAI/bge-small-en-v1.5"
HTTP_USER_AGENT = "SmartClimateEngine-OpenSourceRAG/1.0 (+https://github.com/smart-climate-engine)"


def _is_safe_public_url(url: str) -> Tuple[bool, str]:
    """Basic SSRF protection: allow only http/https pointing to non-private IPs."""
    try:
        parsed = urllib.parse.urlparse(url.strip())
    except Exception:
        return False, "Invalid URL syntax"

    if parsed.scheme not in ("http", "https"):
        return False, "Only http:// and https:// URLs are allowed"
    if not parsed.hostname:
        return False, "Missing hostname in URL"

    hostname = parsed.hostname.lower()
    if hostname in ("localhost", "localhost.localdomain", "metadata.google.internal"):
        return False, "Blocked internal/localhost hostname"

    try:
        addr_info = socket.getaddrinfo(hostname, None)
        for info in addr_info:
            ip_str = info[4][0]
            ip = ipaddress.ip_address(ip_str)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return False, f"Blocked non-public IP address ({ip_str})"
    except socket.gaierror:
        return False, f"Could not resolve hostname '{hostname}'"
    except Exception as exc:
        return False, f"URL validation error: {exc}"

    return True, "ok"


def _clean_text(text: str) -> str:
    text = re.sub(r"\r\n?", "\n", text or "")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _extract_html_text(html: str, url: str = "") -> Tuple[str, str]:
    """Extracts readable title and main body text from raw HTML."""
    if HAS_BS4:
        soup = BeautifulSoup(html, "lxml" if HAS_LXML else "html.parser")
        title = soup.title.string.strip() if (soup.title and soup.title.string) else url
        for tag in soup(["script", "style", "noscript", "svg", "header", "footer", "nav", "aside", "form"]):
            tag.decompose()
        main = soup.find("main") or soup.find("article") or soup.body or soup
        text = main.get_text(separator="\n")
        return _clean_text(title)[:200], _clean_text(text)

    # Minimal regex fallback when bs4 isn't available
    title_match = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
    title = _clean_text(re.sub(r"<[^>]+>", "", title_match.group(1))) if title_match else url
    stripped = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.I | re.S)
    stripped = re.sub(r"<[^>]+>", "\n", stripped)
    return title[:200], _clean_text(stripped)


def extract_pdf_text(pdf_bytes: bytes, max_pages: int = 30) -> str:
    """Extracts text from PDF bytes using free open-source pypdf."""
    if not HAS_PYPDF:
        raise RuntimeError("pypdf is not installed; cannot extract PDF text.")
    reader = PdfReader(io.BytesIO(pdf_bytes))
    pages_text: List[str] = []
    for idx, page in enumerate(reader.pages):
        if idx >= max_pages:
            break
        try:
            content = page.extract_text() or ""
            if content.strip():
                pages_text.append(content.strip())
        except Exception:
            continue
    return _clean_text("\n\n".join(pages_text))


class FastEmbedLangChainEmbeddings(Embeddings):
    """Lightweight open-source LangChain Embeddings wrapper using fastembed (ONNX)."""

    def __init__(self, model_name: str = DEFAULT_EMBEDDING_MODEL, cache_dir: Optional[str] = None):
        self.model_name = model_name
        kwargs: Dict[str, Any] = {"model_name": model_name}
        if cache_dir:
            kwargs["cache_dir"] = cache_dir
        self._model = TextEmbedding(**kwargs)

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        if not texts:
            return []
        return [vec.tolist() for vec in self._model.embed(texts)]

    def embed_query(self, text: str) -> List[float]:
        return next(self._model.embed([text])).tolist()


def fetch_url_content(url: str, timeout: float = 12.0, max_bytes: int = 8 * 1024 * 1024) -> Dict[str, Any]:
    """Fetches a public web URL (HTML, PDF, JSON, plain text) and returns extracted text + metadata."""
    safe, reason = _is_safe_public_url(url)
    if not safe:
        raise ValueError(f"Refused URL '{url}': {reason}")

    headers = {"User-Agent": HTTP_USER_AGENT, "Accept": "text/html,application/pdf,text/plain,application/json;q=0.9,*/*;q=0.5"}
    with httpx.Client(timeout=timeout, follow_redirects=True, max_redirects=4) as client:
        with client.stream("GET", url, headers=headers) as resp:
            resp.raise_for_status()
            final_url = str(resp.url)
            safe_final, reason_final = _is_safe_public_url(final_url)
            if not safe_final:
                raise ValueError(f"Refused redirected URL '{final_url}': {reason_final}")

            content_type = (resp.headers.get("content-type") or "").lower()
            chunks: List[bytes] = []
            total = 0
            for chunk in resp.iter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    break
                chunks.append(chunk)
            raw_bytes = b"".join(chunks)

    if "application/pdf" in content_type or final_url.lower().endswith(".pdf"):
        text = extract_pdf_text(raw_bytes)
        title = Path(urllib.parse.urlparse(final_url).path).name or final_url
        doc_format = "pdf"
    elif "html" in content_type or raw_bytes[:512].lstrip().lower().startswith((b"<!doctype", b"<html")):
        decoded = raw_bytes.decode("utf-8", errors="ignore")
        title, text = _extract_html_text(decoded, final_url)
        doc_format = "html"
    elif "json" in content_type:
        decoded = raw_bytes.decode("utf-8", errors="ignore")
        try:
            text = json.dumps(json.loads(decoded), indent=2)[:50000]
        except Exception:
            text = _clean_text(decoded)[:50000]
        title = Path(urllib.parse.urlparse(final_url).path).name or final_url
        doc_format = "json"
    else:
        text = _clean_text(raw_bytes.decode("utf-8", errors="ignore"))[:50000]
        title = Path(urllib.parse.urlparse(final_url).path).name or final_url
        doc_format = "text"

    return {
        "url": final_url,
        "title": title,
        "format": doc_format,
        "content_type": content_type,
        "text": text[:60000],
        "char_count": len(text),
    }


def search_duckduckgo(query: str, max_results: int = 5) -> List[Dict[str, str]]:
    """Free, keyless internet search via DuckDuckGo."""
    if not HAS_DDGS:
        return []
    results: List[Dict[str, str]] = []
    try:
        with DDGS() as ddgs:
            for item in ddgs.text(query, max_results=max_results):
                results.append(
                    {
                        "title": (item.get("title") or "").strip(),
                        "url": (item.get("href") or item.get("url") or "").strip(),
                        "snippet": (item.get("body") or item.get("snippet") or "").strip(),
                    }
                )
    except Exception as exc:
        logger.warning("DuckDuckGo search error for '%s': %s", query, exc)
    return results


def search_wikipedia(topic: str, max_results: int = 2) -> List[Dict[str, str]]:
    """Free, keyless Wikipedia REST API lookup (summary + full extract)."""
    results: List[Dict[str, str]] = []
    headers = {"User-Agent": HTTP_USER_AGENT}
    try:
        with httpx.Client(timeout=8.0, headers=headers) as client:
            search_res = client.get(
                "https://en.wikipedia.org/w/api.php",
                params={
                    "action": "query",
                    "list": "search",
                    "srsearch": topic,
                    "srlimit": max_results,
                    "format": "json",
                },
            )
            search_res.raise_for_status()
            hits = search_res.json().get("query", {}).get("search", [])
            for hit in hits:
                page_title = hit.get("title", "")
                if not page_title:
                    continue
                encoded = urllib.parse.quote(page_title.replace(" ", "_"))
                sum_res = client.get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{encoded}")
                if sum_res.status_code == 200:
                    sdata = sum_res.json()
                    extract = (sdata.get("extract") or "").strip()
                    page_url = (
                        sdata.get("content_urls", {}).get("desktop", {}).get("page")
                        or f"https://en.wikipedia.org/wiki/{encoded}"
                    )
                    if extract:
                        results.append(
                            {
                                "title": f"Wikipedia: {page_title}",
                                "url": page_url,
                                "text": extract,
                            }
                        )
    except Exception as exc:
        logger.warning("Wikipedia API error for '%s': %s", topic, exc)
    return results


def search_arxiv(query: str, max_results: int = 3) -> List[Dict[str, str]]:
    """Free, open-access arXiv paper search via official Atom XML API."""
    results: List[Dict[str, str]] = []
    headers = {"User-Agent": HTTP_USER_AGENT}
    try:
        with httpx.Client(timeout=10.0, headers=headers) as client:
            res = client.get(
                "https://export.arxiv.org/api/query",
                params={
                    "search_query": f"all:{query}",
                    "start": 0,
                    "max_results": max_results,
                    "sortBy": "relevance",
                    "sortOrder": "descending",
                },
            )
            res.raise_for_status()
            root = ET.fromstring(res.text)
            ns = {"atom": "http://www.w3.org/2005/Atom"}
            for entry in root.findall("atom:entry", ns):
                title = _clean_text(entry.findtext("atom:title", default="", namespaces=ns))
                summary = _clean_text(entry.findtext("atom:summary", default="", namespaces=ns))
                link = entry.findtext("atom:id", default="", namespaces=ns).strip()
                published = entry.findtext("atom:published", default="", namespaces=ns)[:10]
                authors = [
                    a.findtext("atom:name", default="", namespaces=ns).strip()
                    for a in entry.findall("atom:author", ns)
                ]
                if title and summary:
                    author_str = ", ".join(a for a in authors[:4] if a)
                    full_text = f"Title: {title}\nAuthors: {author_str}\nPublished: {published}\n\nAbstract:\n{summary}"
                    results.append(
                        {
                            "title": f"arXiv: {title}",
                            "url": link,
                            "published": published,
                            "authors": author_str,
                            "text": full_text,
                        }
                    )
    except Exception as exc:
        logger.warning("arXiv API error for '%s': %s", query, exc)
    return results


class ClimateRAGPipeline:
    """
    Persistent free/open-source RAG pipeline managing:
    - Chunking via LangChain RecursiveCharacterTextSplitter
    - Embeddings via FastEmbed (ONNX BAAI/bge-small-en-v1.5) with TF-IDF fallback
    - Vector persistence via FAISS + JSON source catalog
    """

    def __init__(self, index_dir: Optional[str] = None):
        self.index_dir = Path(index_dir or os.getenv("RAG_INDEX_DIR", DEFAULT_RAG_DIR))
        self.index_dir.mkdir(parents=True, exist_ok=True)
        self.faiss_dir = self.index_dir / "faiss"
        self.chunks_file = self.index_dir / "chunks.jsonl"
        self.sources_file = self.index_dir / "sources.json"
        self.embed_cache_dir = str(self.index_dir / "embed_cache")

        self._lock = threading.RLock()
        self.splitter = RecursiveCharacterTextSplitter(
            chunk_size=750,
            chunk_overlap=120,
            separators=["\n\n", "\n", ". ", " ", ""],
        )

        self._embeddings: Optional[Embeddings] = None
        self._embedding_backend: str = "uninitialized"
        self._embedding_model: str = os.getenv("EMBEDDING_MODEL", DEFAULT_EMBEDDING_MODEL)
        self._vector_store: Any = None
        self._chunks: List[Dict[str, Any]] = []
        self._sources: Dict[str, Dict[str, Any]] = {}

        # TF-IDF fallback state
        self._tfidf_vectorizer: Any = None
        self._tfidf_matrix: Any = None

        self._load_state()

    def _init_embeddings(self) -> Optional[Embeddings]:
        if self._embeddings is not None:
            return self._embeddings
        if self._embedding_backend == "tfidf_fallback":
            return None

        pref = os.getenv("EMBEDDING_PROVIDER", "fastembed").strip().lower()
        if pref == "tfidf":
            self._embedding_backend = "tfidf_fallback"
            return None

        if pref == "ollama":
            try:
                from langchain_community.embeddings import OllamaEmbeddings

                base_url = os.getenv("OLLAMA_BASE_URL", "http://host.docker.internal:11434").rstrip("/")
                emb_model = os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")
                emb = OllamaEmbeddings(base_url=base_url, model=emb_model)
                _ = emb.embed_query("healthcheck")
                self._embeddings = emb
                self._embedding_backend = "ollama"
                self._embedding_model = emb_model
                return emb
            except Exception as exc:
                logger.warning("Ollama embeddings unavailable (%s); trying FastEmbed.", exc)

        if HAS_FASTEMBED and HAS_FAISS:
            try:
                Path(self.embed_cache_dir).mkdir(parents=True, exist_ok=True)
                emb = FastEmbedLangChainEmbeddings(
                    model_name=self._embedding_model,
                    cache_dir=self.embed_cache_dir,
                )
                self._embeddings = emb
                self._embedding_backend = "fastembed"
                logger.info("Initialized FastEmbed (%s) + FAISS vector store.", self._embedding_model)
                return emb
            except Exception as exc:
                logger.warning("FastEmbed initialization failed (%s); falling back to TF-IDF.", exc)

        self._embedding_backend = "tfidf_fallback"
        return None

    def _load_state(self) -> None:
        with self._lock:
            if self.sources_file.exists():
                try:
                    self._sources = json.loads(self.sources_file.read_text(encoding="utf-8"))
                except Exception:
                    self._sources = {}

            if self.chunks_file.exists():
                loaded: List[Dict[str, Any]] = []
                for line in self.chunks_file.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        loaded.append(json.loads(line))
                    except Exception:
                        continue
                self._chunks = loaded

            # Try loading existing FAISS index if present and FastEmbed is available
            if self._chunks and (self.faiss_dir / "index.faiss").exists() and HAS_FAISS:
                emb = self._init_embeddings()
                if emb is not None:
                    try:
                        self._vector_store = FAISS.load_local(
                            str(self.faiss_dir),
                            emb,
                            allow_dangerous_deserialization=True,
                        )
                        return
                    except Exception as exc:
                        logger.warning("Failed loading FAISS index (%s); will rebuild lazily.", exc)

            if self._chunks:
                self._rebuild_tfidf()

    def _save_metadata(self) -> None:
        self.sources_file.write_text(json.dumps(self._sources, indent=2), encoding="utf-8")
        with self.chunks_file.open("w", encoding="utf-8") as f:
            for ch in self._chunks:
                f.write(json.dumps(ch, ensure_ascii=False) + "\n")

    def _rebuild_tfidf(self) -> None:
        if not HAS_SKLEARN or not self._chunks:
            self._tfidf_vectorizer = None
            self._tfidf_matrix = None
            return
        texts = [c["text"] for c in self._chunks]
        self._tfidf_vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=20000)
        self._tfidf_matrix = self._tfidf_vectorizer.fit_transform(texts)

    def _rebuild_vector_store(self) -> None:
        self._save_metadata()
        self._rebuild_tfidf()

        emb = self._init_embeddings()
        if emb is not None and HAS_FAISS and self._chunks:
            docs = [Document(page_content=c["text"], metadata=c["metadata"]) for c in self._chunks]
            self._vector_store = FAISS.from_documents(docs, emb)
            self.faiss_dir.mkdir(parents=True, exist_ok=True)
            self._vector_store.save_local(str(self.faiss_dir))
        elif not self._chunks:
            self._vector_store = None
            if self.faiss_dir.exists():
                for p in self.faiss_dir.glob("*"):
                    try:
                        p.unlink()
                    except Exception:
                        pass

    def _make_source_id(self, key: str) -> str:
        return hashlib.sha256(key.encode("utf-8")).hexdigest()[:16]

    def ingest_text(
        self,
        text: str,
        title: str,
        source_type: str = "custom",
        url: Optional[str] = None,
        extra_metadata: Optional[Dict[str, Any]] = None,
        source_key: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Chunks, embeds, and indexes a text document with deduplication by source_key/url/title."""
        cleaned = _clean_text(text)
        if not cleaned or len(cleaned) < 20:
            raise ValueError("Document text is too short to index (min 20 characters).")

        dedup_key = source_key or url or f"{source_type}:{title}"
        source_id = self._make_source_id(dedup_key)
        content_hash = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:16]

        with self._lock:
            existing = self._sources.get(source_id)
            if existing and existing.get("content_hash") == content_hash:
                return {**existing, "status": "already_indexed"}

            # Remove stale chunks if updating an existing source
            if existing:
                self._chunks = [c for c in self._chunks if c.get("metadata", {}).get("source_id") != source_id]

            now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
            base_meta = {
                "source_id": source_id,
                "title": title[:200],
                "source_type": source_type,
                "url": url or "",
                "ingested_at": now_iso,
                **(extra_metadata or {}),
            }

            raw_docs = [Document(page_content=cleaned, metadata=base_meta)]
            split_docs = self.splitter.split_documents(raw_docs)

            new_chunks: List[Dict[str, Any]] = []
            for idx, d in enumerate(split_docs):
                meta = {**d.metadata, "chunk_index": idx}
                new_chunks.append({"text": d.page_content, "metadata": meta})

            self._chunks.extend(new_chunks)
            source_record = {
                "source_id": source_id,
                "title": title[:200],
                "source_type": source_type,
                "url": url or "",
                "chunk_count": len(new_chunks),
                "char_count": len(cleaned),
                "content_hash": content_hash,
                "ingested_at": now_iso,
                "status": "updated" if existing else "indexed",
            }
            self._sources[source_id] = source_record

            # Incremental add to FAISS if updating is not needed, otherwise rebuild
            emb = self._init_embeddings()
            if existing or self._vector_store is None:
                self._rebuild_vector_store()
            else:
                self._save_metadata()
                self._rebuild_tfidf()
                if emb is not None and HAS_FAISS:
                    lc_docs = [Document(page_content=c["text"], metadata=c["metadata"]) for c in new_chunks]
                    self._vector_store.add_documents(lc_docs)
                    self.faiss_dir.mkdir(parents=True, exist_ok=True)
                    self._vector_store.save_local(str(self.faiss_dir))

            return source_record

    def ingest_url(self, url: str, source_type: str = "web_document", tags: Optional[List[str]] = None) -> Dict[str, Any]:
        """Downloads a public HTML/PDF/text URL from the internet and indexes it into RAG."""
        fetched = fetch_url_content(url)
        if not fetched["text"] or len(fetched["text"]) < 40:
            raise ValueError(f"Could not extract meaningful text from {url}")
        return self.ingest_text(
            text=fetched["text"],
            title=fetched["title"],
            source_type=source_type,
            url=fetched["url"],
            extra_metadata={"format": fetched["format"], "tags": tags or []},
            source_key=fetched["url"],
        )

    def ingest_web_search(self, query: str, max_results: int = 3, fetch_full_pages: bool = True) -> Dict[str, Any]:
        """Searches DuckDuckGo (free) and ingests top snippets or full fetched pages into RAG."""
        hits = search_duckduckgo(query, max_results=max_results)
        ingested: List[Dict[str, Any]] = []
        errors: List[Dict[str, str]] = []

        for hit in hits:
            url = hit.get("url", "")
            title = hit.get("title") or url
            snippet = hit.get("snippet", "")
            if not url:
                continue

            if fetch_full_pages:
                try:
                    rec = self.ingest_url(url, source_type="web_search", tags=[query])
                    ingested.append(rec)
                    continue
                except Exception as exc:
                    errors.append({"url": url, "reason": f"Full fetch failed ({exc}); fell back to snippet"})

            if snippet and len(snippet) >= 30:
                try:
                    rec = self.ingest_text(
                        text=f"{title}\n\n{snippet}\n\nSource: {url}",
                        title=title,
                        source_type="web_snippet",
                        url=url,
                        extra_metadata={"search_query": query},
                        source_key=url,
                    )
                    ingested.append(rec)
                except Exception as exc:
                    errors.append({"url": url, "reason": str(exc)})

        return {"query": query, "hits_found": len(hits), "ingested": ingested, "warnings": errors}

    def ingest_wikipedia(self, topic: str, max_results: int = 2) -> Dict[str, Any]:
        """Fetches Wikipedia summaries via free REST API and indexes them into RAG."""
        articles = search_wikipedia(topic, max_results=max_results)
        ingested: List[Dict[str, Any]] = []
        for art in articles:
            rec = self.ingest_text(
                text=art["text"],
                title=art["title"],
                source_type="wikipedia",
                url=art["url"],
                extra_metadata={"topic": topic},
                source_key=art["url"],
            )
            ingested.append(rec)
        return {"topic": topic, "found": len(articles), "ingested": ingested}

    def ingest_arxiv(self, query: str, max_results: int = 3) -> Dict[str, Any]:
        """Fetches open-access arXiv paper abstracts and indexes them into RAG."""
        papers = search_arxiv(query, max_results=max_results)
        ingested: List[Dict[str, Any]] = []
        for paper in papers:
            rec = self.ingest_text(
                text=paper["text"],
                title=paper["title"],
                source_type="arxiv",
                url=paper["url"],
                extra_metadata={
                    "authors": paper.get("authors", ""),
                    "published": paper.get("published", ""),
                    "query": query,
                },
                source_key=paper["url"],
            )
            ingested.append(rec)
        return {"query": query, "found": len(papers), "ingested": ingested}

    def seed_from_postgres(self) -> Dict[str, Any]:
        """Indexes PCMC climate rules, tree species, historical projects & uploaded files from PostgreSQL."""
        from app.db import query_all

        seeded: List[Dict[str, Any]] = []

        # 1. Climate Rules
        try:
            rules = query_all("SELECT * FROM climate.rules ORDER BY project_type")
            if rules:
                lines = [
                    f"PCMC Climate Rule — {r.get('rule_name')} (Project type: {r.get('project_type')}): "
                    f"min tree strip {r.get('min_tree_strip_m')} m, min green cover {r.get('min_green_cover_pct')}%, "
                    f"max impervious {r.get('max_impervious_pct')}%, required permeable paving "
                    f"{r.get('required_permeable_paving_pct')}%, max road width {r.get('max_road_width_m')} m, "
                    f"min carbon offset {r.get('min_carbon_offset_t_per_km')} t/km, "
                    f"max flood risk increase {r.get('max_flood_risk_increase_pct')}%. "
                    f"Notes: {r.get('notes') or ''}"
                    for r in rules
                ]
                seeded.append(
                    self.ingest_text(
                        text="\n\n".join(lines),
                        title="PCMC Climate Action Plan Policy Rules",
                        source_type="postgres_policy",
                        url="postgres://climate.rules",
                        source_key="pg:climate.rules",
                    )
                )
        except Exception as exc:
            logger.warning("RAG seed skipped climate.rules: %s", exc)

        # 2. Tree Species Catalog
        try:
            species = query_all("SELECT * FROM infrastructure.tree_species ORDER BY species_name")
            if species:
                lines = [
                    f"{s.get('local_name')} ({s.get('species_name')}): canopy radius {s.get('mature_canopy_radius_m')}m, "
                    f"CO2 sequestration {s.get('co2_sequestration_kg_per_yr')} kg/yr, heat factor "
                    f"{s.get('heat_reduction_factor')} C per 100m2, water {s.get('water_requirement_lt_per_day')} L/day, "
                    f"cost INR {s.get('cost_per_sapling_inr')}/sapling, "
                    f"native={s.get('native_to_maharashtra')}, road_suitable={s.get('suitable_for_roads')}, "
                    f"metro_suitable={s.get('suitable_for_metro')}."
                    for s in species
                ]
                seeded.append(
                    self.ingest_text(
                        text="\n\n".join(lines),
                        title="PCMC Municipal Tree Species Catalog",
                        source_type="postgres_catalog",
                        url="postgres://infrastructure.tree_species",
                        source_key="pg:infrastructure.tree_species",
                    )
                )
        except Exception as exc:
            logger.warning("RAG seed skipped tree_species: %s", exc)

        # 3. Completed Historical Projects
        try:
            hist = query_all(
                """
                SELECT project_name, project_type, location_description, ward_no, length_km,
                       budget_crores, actual_cost_crores, duration_months, trees_planted,
                       heat_reduction_c, traffic_change_pct, flood_risk_change_pct,
                       carbon_offset_t_per_yr, completed_at, notes
                FROM projects.historical
                ORDER BY completed_at DESC
                """
            )
            if hist:
                lines = [
                    f"{h.get('project_name')} ({h.get('project_type')}, {h.get('ward_no')}, "
                    f"{h.get('location_description')}, completed {h.get('completed_at')}): "
                    f"length {h.get('length_km')} km, budget Rs. {h.get('budget_crores')} Cr, "
                    f"actual Rs. {h.get('actual_cost_crores')} Cr, duration {h.get('duration_months')} mo, "
                    f"trees planted {h.get('trees_planted')}, heat reduction {h.get('heat_reduction_c')} C, "
                    f"flood change {h.get('flood_risk_change_pct')}%, traffic change {h.get('traffic_change_pct')}%, "
                    f"carbon offset {h.get('carbon_offset_t_per_yr')} t/yr. Notes: {h.get('notes') or ''}"
                    for h in hist
                ]
                seeded.append(
                    self.ingest_text(
                        text="\n\n".join(lines),
                        title="PCMC Completed Historical Infrastructure Projects (2018-2025)",
                        source_type="postgres_historical",
                        url="postgres://projects.historical",
                        source_key="pg:projects.historical",
                    )
                )
        except Exception as exc:
            logger.warning("RAG seed skipped projects.historical: %s", exc)

        # 4. Uploaded Document Summaries
        try:
            files = query_all("SELECT original_name, region, summary, uploaded_at FROM environmental.uploaded_files LIMIT 50")
            for f in files:
                if f.get("summary"):
                    seeded.append(
                        self.ingest_text(
                            text=f"Uploaded Document: {f['original_name']}\nRegion: {f.get('region')}\nSummary: {f['summary']}",
                            title=f["original_name"],
                            source_type="uploaded_document",
                            url=f"upload://{f['original_name']}",
                            source_key=f"upload:{f['original_name']}",
                        )
                    )
        except Exception as exc:
            logger.warning("RAG seed skipped uploaded_files: %s", exc)

        return {"seeded_sources": len(seeded), "sources": seeded}

    def retrieve(
        self,
        query: str,
        k: int = 4,
        source_types: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        """Semantic retrieval using FAISS + FastEmbed (with automatic TF-IDF fallback)."""
        if not query or not query.strip():
            return []

        with self._lock:
            if not self._chunks:
                return []

            results: List[Dict[str, Any]] = []
            emb = self._init_embeddings()

            if self._vector_store is not None and emb is not None:
                try:
                    fetch_k = min(len(self._chunks), max(k * 3, 10))
                    pairs = self._vector_store.similarity_search_with_score(query, k=fetch_k)
                    for doc, distance in pairs:
                        st = doc.metadata.get("source_type")
                        if source_types and st not in source_types:
                            continue
                        # Convert L2 distance into a bounded similarity score (0-1)
                        score = round(float(1.0 / (1.0 + max(0.0, float(distance)))), 4)
                        results.append(
                            {
                                "title": doc.metadata.get("title", "Unknown"),
                                "url": doc.metadata.get("url", ""),
                                "source_type": st or "unknown",
                                "source_id": doc.metadata.get("source_id", ""),
                                "chunk_index": doc.metadata.get("chunk_index", 0),
                                "score": score,
                                "snippet": doc.page_content,
                                "backend": f"faiss+{self._embedding_backend}",
                            }
                        )
                        if len(results) >= k:
                            break
                    return results
                except Exception as exc:
                    logger.warning("FAISS retrieval failed (%s); falling back to TF-IDF.", exc)

            # TF-IDF fallback
            if self._tfidf_vectorizer is None or self._tfidf_matrix is None:
                self._rebuild_tfidf()
            if self._tfidf_vectorizer is not None and self._tfidf_matrix is not None:
                q_vec = self._tfidf_vectorizer.transform([query])
                sims = cosine_similarity(q_vec, self._tfidf_matrix).flatten()
                ranked_idx = np.argsort(-sims)
                for idx in ranked_idx:
                    score = float(sims[idx])
                    if score <= 0.0:
                        continue
                    chunk = self._chunks[int(idx)]
                    st = chunk["metadata"].get("source_type")
                    if source_types and st not in source_types:
                        continue
                    results.append(
                        {
                            "title": chunk["metadata"].get("title", "Unknown"),
                            "url": chunk["metadata"].get("url", ""),
                            "source_type": st or "unknown",
                            "source_id": chunk["metadata"].get("source_id", ""),
                            "chunk_index": chunk["metadata"].get("chunk_index", 0),
                            "score": round(score, 4),
                            "snippet": chunk["text"],
                            "backend": "tfidf_fallback",
                        }
                    )
                    if len(results) >= k:
                        break
            return results

    def list_sources(self) -> List[Dict[str, Any]]:
        with self._lock:
            return sorted(
                self._sources.values(),
                key=lambda s: s.get("ingested_at", ""),
                reverse=True,
            )

    def delete_source(self, source_id: str) -> bool:
        with self._lock:
            if source_id not in self._sources:
                return False
            del self._sources[source_id]
            self._chunks = [c for c in self._chunks if c.get("metadata", {}).get("source_id") != source_id]
            self._rebuild_vector_store()
            return True

    def stats(self) -> Dict[str, Any]:
        with self._lock:
            return {
                "total_sources": len(self._sources),
                "total_chunks": len(self._chunks),
                "embedding_backend": self._embedding_backend,
                "embedding_model": self._embedding_model if self._embedding_backend != "tfidf_fallback" else "sklearn-tfidf",
                "vector_store": "faiss" if self._vector_store is not None else "tfidf_fallback",
                "index_dir": str(self.index_dir),
                "capabilities": {
                    "faiss": HAS_FAISS,
                    "fastembed": HAS_FASTEMBED,
                    "duckduckgo_search": HAS_DDGS,
                    "beautifulsoup4": HAS_BS4,
                    "pypdf": HAS_PYPDF,
                },
            }


_rag_singleton: Optional[ClimateRAGPipeline] = None
_rag_singleton_lock = threading.Lock()


def get_rag_pipeline() -> ClimateRAGPipeline:
    global _rag_singleton
    if _rag_singleton is None:
        with _rag_singleton_lock:
            if _rag_singleton is None:
                _rag_singleton = ClimateRAGPipeline()
                if not _rag_singleton.list_sources():
                    try:
                        _rag_singleton.seed_from_postgres()
                    except Exception as exc:
                        logger.warning("Initial RAG Postgres seed skipped: %s", exc)
    return _rag_singleton
