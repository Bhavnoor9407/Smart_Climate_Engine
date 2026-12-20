"""
Free & Open-Source LLM Provider (LangChain)
Supports:
1. Local Ollama (default, 100% free & private, e.g. llama3:8b, mistral, qwen2.5)
2. Any OpenAI-compatible open-source server (vLLM, LM Studio, llama.cpp, etc.) via LLM_API_BASE
3. Clean deterministic fallback when no local LLM server is reachable (never crashes)
"""

import logging
import os
import time
from typing import Any, Dict, List, Optional

import httpx
from langchain_community.chat_models import ChatOllama
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage

logger = logging.getLogger(__name__)

DEFAULT_OLLAMA_URL = "http://host.docker.internal:11434"
DEFAULT_OLLAMA_MODEL = "llama3:8b"
_HEALTH_CACHE_TTL_S = 15.0

_health_cache: Dict[str, Any] = {
    "checked_at": 0.0,
    "available": False,
    "provider": "deterministic_fallback",
    "model": None,
    "base_url": None,
    "installed_models": [],
    "detail": "Not checked yet",
}


def get_ollama_base_url() -> str:
    return os.getenv("OLLAMA_BASE_URL", DEFAULT_OLLAMA_URL).rstrip("/")


def get_ollama_model() -> str:
    return os.getenv("OLLAMA_MODEL", DEFAULT_OLLAMA_MODEL).strip()


def check_llm_status(force: bool = False) -> Dict[str, Any]:
    """
    Probes the configured free/open-source LLM endpoint with a short timeout.
    Results are cached briefly so offline environments never incur repeated latency.
    """
    now = time.monotonic()
    if not force and (now - _health_cache["checked_at"]) < _HEALTH_CACHE_TTL_S:
        return dict(_health_cache)

    provider_pref = os.getenv("LLM_PROVIDER", "ollama").strip().lower()
    base_url = get_ollama_base_url()
    configured_model = get_ollama_model()

    if provider_pref == "none" or provider_pref == "disabled":
        _health_cache.update(
            {
                "checked_at": now,
                "available": False,
                "provider": "deterministic_fallback",
                "model": None,
                "base_url": None,
                "installed_models": [],
                "detail": "LLM disabled via LLM_PROVIDER=none",
            }
        )
        return dict(_health_cache)

    # 1. Check Ollama (primary free local provider)
    try:
        with httpx.Client(timeout=1.5) as client:
            res = client.get(f"{base_url}/api/tags")
            if res.status_code == 200:
                data = res.json()
                models = [m.get("name", "") for m in data.get("models", []) if m.get("name")]
                selected_model = configured_model
                if models and configured_model not in models:
                    # Prefer llama3/qwen/mistral match before first available
                    base_prefix = configured_model.split(":")[0]
                    matched = next((m for m in models if m.startswith(base_prefix)), None)
                    selected_model = matched or models[0]

                _health_cache.update(
                    {
                        "checked_at": now,
                        "available": bool(models),
                        "provider": "ollama" if models else "deterministic_fallback",
                        "model": selected_model if models else None,
                        "base_url": base_url,
                        "installed_models": models,
                        "detail": (
                            f"Ollama online with {len(models)} model(s)"
                            if models
                            else "Ollama reachable but no models pulled"
                        ),
                    }
                )
                return dict(_health_cache)
    except Exception as exc:
        logger.debug("Ollama probe failed at %s: %s", base_url, exc)

    # 2. Optional open-source OpenAI-compatible endpoint (vLLM / llama.cpp / LM Studio)
    custom_base = os.getenv("LLM_API_BASE", "").strip().rstrip("/")
    if custom_base:
        custom_model = os.getenv("LLM_MODEL", "local-model").strip()
        try:
            with httpx.Client(timeout=1.5) as client:
                res = client.get(f"{custom_base}/models")
                if res.status_code < 500:
                    _health_cache.update(
                        {
                            "checked_at": now,
                            "available": True,
                            "provider": "openai_compatible",
                            "model": custom_model,
                            "base_url": custom_base,
                            "installed_models": [custom_model],
                            "detail": f"Open-source OpenAI-compatible endpoint online at {custom_base}",
                        }
                    )
                    return dict(_health_cache)
        except Exception as exc:
            logger.debug("Custom LLM endpoint probe failed at %s: %s", custom_base, exc)

    _health_cache.update(
        {
            "checked_at": now,
            "available": False,
            "provider": "deterministic_fallback",
            "model": None,
            "base_url": base_url,
            "installed_models": [],
            "detail": (
                f"Ollama not reachable at {base_url}. Using grounded deterministic synthesis. "
                "Start Ollama with OLLAMA_HOST=0.0.0.0 to enable local llama3 reasoning."
            ),
        }
    )
    return dict(_health_cache)


def get_chat_model(temperature: float = 0.2, num_predict: int = 512) -> Optional[BaseChatModel]:
    """Returns a LangChain ChatModel backed by local Ollama if available, else None."""
    status = check_llm_status()
    if not status["available"]:
        return None

    if status["provider"] == "ollama":
        return ChatOllama(
            base_url=status["base_url"],
            model=status["model"],
            temperature=temperature,
            num_predict=num_predict,
            timeout=25.0,
        )
    return None


def invoke_open_source_llm(
    system_prompt: str,
    user_prompt: str,
    history: Optional[List[Dict[str, str]]] = None,
    temperature: float = 0.2,
    num_predict: int = 512,
) -> Optional[Dict[str, Any]]:
    """
    Invokes the available free/open-source LLM via LangChain (or OpenAI-compatible REST).
    Returns {"content": str, "provider": str, "model": str} or None if unavailable.
    """
    status = check_llm_status()
    if not status["available"]:
        return None

    if status["provider"] == "ollama":
        llm = get_chat_model(temperature=temperature, num_predict=num_predict)
        if llm is None:
            return None
        messages: List[BaseMessage] = [SystemMessage(content=system_prompt)]
        for item in (history or [])[-6:]:
            role = item.get("role", "user")
            content = item.get("content", "")
            if not content:
                continue
            if role == "assistant":
                messages.append(AIMessage(content=content))
            elif role == "system":
                messages.append(SystemMessage(content=content))
            else:
                messages.append(HumanMessage(content=content))
        messages.append(HumanMessage(content=user_prompt))
        try:
            response = llm.invoke(messages)
            text = getattr(response, "content", str(response)).strip()
            if text:
                return {
                    "content": text,
                    "provider": "ollama",
                    "model": status["model"],
                }
        except Exception as exc:
            logger.warning("Ollama invocation failed: %s", exc)
            return None

    if status["provider"] == "openai_compatible":
        base = status["base_url"]
        api_key = os.getenv("LLM_API_KEY", "not-needed").strip()
        model = status["model"]
        msgs = [{"role": "system", "content": system_prompt}]
        for item in (history or [])[-6:]:
            if item.get("content"):
                msgs.append({"role": item.get("role", "user"), "content": item["content"]})
        msgs.append({"role": "user", "content": user_prompt})
        try:
            with httpx.Client(timeout=25.0) as client:
                res = client.post(
                    f"{base}/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json={"model": model, "messages": msgs, "temperature": temperature},
                )
                if res.status_code == 200:
                    data = res.json()
                    content = data["choices"][0]["message"]["content"].strip()
                    if content:
                        return {
                            "content": content,
                            "provider": "openai_compatible",
                            "model": model,
                        }
        except Exception as exc:
            logger.warning("OpenAI-compatible open-source LLM invocation failed: %s", exc)
            return None

    return None
