# Contributing to Smart Climate Engine

Welcome! This guide gets you running locally, shows you **where to make changes** for common tasks, and lists real code quirks/bugs discovered in the repository so you don't get tripped up.

For deep dives:
- [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — system diagram, two pipelines, data flows, DB ER diagram, env vars
- [docs/MODULES.md](./docs/MODULES.md) — every file, class, and function across all 4 layers
- [docs/API_REFERENCE.md](./docs/API_REFERENCE.md) — complete Express & FastAPI route reference

---

## 1. Local Setup

### Prerequisites
- Docker & Docker Compose v2 *(recommended)*
- Or for host-only dev: Node.js 20+, Python 3.11+, PostgreSQL 16 with PostGIS 3.4, Redis 7

### Option A: Docker Compose (Recommended)

```bash
git clone <repo-url> "Smart Climate Engine"
cd "Smart Climate Engine"
cp .env.example .env
docker compose up --build -d
docker compose ps
```

Service URLs:
- Web Dashboard: http://localhost:3000
- Express API Gateway: http://localhost:4000/health
- FastAPI Decision Engine: http://localhost:8000/docs
- PostgreSQL + PostGIS (from host): `localhost:5433` (`climate_db`, default `POSTGRES_PORT=5433` in `docker-compose.yml`)
- Redis: `localhost:6379`

> **Tip:** To enable optional local LLM reasoning for the LangGraph pipeline and research agent, run [Ollama](https://ollama.com) on your host with `llama3:8b` (`OLLAMA_BASE_URL=http://host.docker.internal:11434`). Everything still works without an LLM via deterministic fallbacks.

### Option B: Without Docker

1. Start PostGIS (`5432`) and Redis (`6379`), then run [infra/db/init/01_init.sql](./infra/db/init/01_init.sql) and [infra/db/init/02_pcmc_infra.sql](./infra/db/init/02_pcmc_infra.sql) against `climate_db`.
2. Ensure `DATABASE_URL` in `.env` matches your local Postgres port (`5432` locally vs `5433` for Dockerized Postgres).
3. Start each app in its own terminal:
   ```bash
   # Terminal 1: ML Service
   cd apps/ml-service && pip install -r requirements.txt
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

   # Terminal 2: Express API Gateway
   cd apps/api-express && npm install && npm run dev

   # Terminal 3: Next.js Web Dashboard
   cd apps/web && npm install && npm run dev
   ```

---

## 2. "Where Do I Edit If I Want To...?"

| Goal | Files to Edit |
|---|---|
| Add a new infrastructure project type (e.g., `flyover`, `solar_microgrid`) | 1. Add a rule row in `infra/db/init/02_pcmc_infra.sql` (`climate.rules`)<br/>2. Keywords in `apps/ml-service/app/services/pcmc_nlp_parser.py`<br/>3. Cost/impact method in `apps/ml-service/app/services/pcmc_estimator.py`<br/>4. Candidate generation branch in `apps/ml-service/app/services/pcmc_optimizer.py`<br/>5. Brief template in `apps/ml-service/app/services/pcmc_ai_explainer.py`<br/>6. Category option in `apps/web/src/components/ScenarioSimulator.tsx` |
| Adjust cost rates or cooling/flood formulas | `apps/ml-service/app/services/pcmc_estimator.py` (and keep aligned with `PCMC_BENCHMARKS` / `PCMCTreeHeatModelTool` in `pcmc_external_tools.py`) |
| Add a new LangChain tool for the research agent | `build_langchain_tools()` in `apps/ml-service/app/services/pcmc_external_tools.py`, plus keyword routing in `_deterministic_plan()` inside `agent_research_graph.py` |
| Change RAG chunking, embeddings, or web/PDF ingestion | `apps/ml-service/app/services/rag_pipeline.py` |
| Switch the chat assistant's LLM provider or prompt | `apps/ml-service/app/services/chat_decision_service.py` (currently tries `invoke_open_source_llm` from `llm_provider.py` + `rag_pipeline.py` first, with optional legacy Nugen AI fallback) |
| Expose RAG/Research Agent endpoints to the web app | Add proxy handlers in `apps/api-express/src/routes/index.ts` (+ a controller), then add helpers in `apps/web/src/lib/api.ts` |
| Add a new Express REST endpoint | Controller in `apps/api-express/src/controllers/`, route in `apps/api-express/src/routes/index.ts`, client method in `apps/web/src/lib/api.ts` or `infra-api.ts` |
| Add a new frontend tab / view | Create component in `apps/web/src/components/`, register tab button in `Navbar.tsx`, render conditionally in `apps/web/src/app/page.tsx` |
| Change the database schema | Add a new numbered SQL file in `infra/db/init/` (note: init scripts only run on an empty Postgres volume; for existing DBs run manually with `psql`) |

---

## 3. Development Workflow & Quality Checks

### Branching & PRs
1. Branch off `main` (e.g., `feat/fix-paving-units`, `docs/update-api`).
2. Keep changes scoped to one feature/fix — avoid mixing UI redesigns with backend formula changes.
3. Never commit `.env`, secrets, uploaded files (`apps/api-express/uploads/`), or generated RAG indexes.
4. Before opening a PR, run the relevant checks for the layer you touched:

| Layer | Commands |
|---|---|
| `apps/web` | `npm run lint` and `npm run build` |
| `apps/api-express` | `npm run build` (`tsc`) *(note: `eslint`/`prettier` scripts exist in `package.json` but aren't installed in `devDependencies` yet)* |
| `apps/ml-service` | Test endpoints against `http://localhost:8000/docs` and check syntax with `python -m compileall app` *(dev Docker image also includes `pytest`, though no test suite exists yet)* |

### Code Conventions
- **TypeScript (`api-express`):** Validate request inputs with `zod`, use `AppError` for HTTP errors, and wrap `fetch` calls to `ml-service` with `try/catch` and `AbortSignal.timeout(...)`.
- **Python (`ml-service`):** Define request/response schemas with Pydantic, use `app.db.query_one`/`query_all` with parameterized `%s` queries, and avoid introducing paid-API-only dependencies without a free/deterministic fallback.
- **Frontend (`web`):** Keep all API calls inside `src/lib/` targeting `NEXT_PUBLIC_API_URL` (Express), never port `8000` directly. Use the CSS variable tokens defined in `src/app/globals.css` so dark mode works cleanly.

---

## 4. Known Quirks, Bugs & Tech Debt

These are real issues found during codebase documentation. They make great starter PRs — please keep them in mind when debugging!

### High-Priority Calculation & Logic Bugs
1. **Permeable paving cost is 100× too low** — `apps/ml-service/app/services/pcmc_estimator.py` multiplies area by `0.000003` Cr/m² (₹30/m²) instead of `0.0003` Cr/m² (₹3,000/m²). Same `0.0000025` issue in `estimate_general`.
2. **Lakhs parsed as Crores (100× inflation)** — `apps/ml-service/app/services/pcmc_nlp_parser.py` matches `lac(h)s?` in the same regex as `cr(ore)s?` without dividing by 100.
3. **Corridor start/end order swapped** — `pcmc_nlp_parser.py` iterates `PCMC_LOCATIONS` in list order rather than order of appearance in the prompt (e.g., *"from Wakad to Nigdi"* becomes `Nigdi to Wakad`).
4. **Hardcoded `green_infra_requested=True`** — `pcmc_langgraph_workflow.py` (`stage_optimize_and_model`) ignores `parsed["green_infra_requested"]`.
5. **Unknown project type fallback** — `pcmc_estimator.py` `estimate()` falls back to `estimate_road()` instead of `estimate_general()`.
6. **Heat model ignores ambient UHI input** — `PCMCTreeHeatModelTool.compute_heat_mitigation()` in `pcmc_external_tools.py` caps at hardcoded `2.5` instead of `ambient_uhi_severity_c`.
7. **Benchmark/formula drift** — `pcmc_estimator.py` and `pcmc_external_tools.py` (`PCMC_BENCHMARKS`, `PCMCTreeHeatModelTool`) define different unit costs and cooling formulas.
8. **Negative traffic signs masked** — `pcmc_ai_explainer.py` uses `+{abs(traffic)}%`; `DecisionMatrix.tsx`, `ScenarioSimulator.tsx`, and `InfraRequestForm.tsx` unconditionally prefix `+` to `traffic_change_pct`.
9. **KML uploads fail silently** — `document_intelligence_service.py` sends `.kml` (XML) files to `json.loads()`.
10. **Legacy parser & risk bugs** — `query_understanding_service.py` grabs the first number in text when `cr` abbreviation is used; `risk_analysis_service.py` can divide by zero when `drainage_capacity_m3_per_hour == 0`.
11. **Chat context gaps** — `chat_decision_service.py` now uses `agent_research_graph.py`, `rag_pipeline.py`, and `llm_provider.py` (Ollama) with Nugen AI as optional legacy fallback, but still ignores `priorities`/`uploaded_files_context` and omits `rules`/`latest_project` from the LLM context summary.

### Database, API & Security Caveats
- **No authentication / authorization** on any endpoint (including file upload, approval, and deletion).
- **Unrestricted file uploads** in `files.controller.ts` (no MIME/extension allowlist; reads full file into memory just to slice 16 KB).
- **Hardcoded fallback DB/Redis credentials** in `apps/api-express/src/config/env.ts` and `apps/ml-service/app/db.py`.
- **No DB connection pooling in Python** (`db.py` creates a fresh `psycopg2` connection per query) and **4 Uvicorn workers** in prod duplicate in-process RAG state.
- **Non-idempotent SQL seeds**: `ON CONFLICT DO NOTHING` in `01_init.sql` / `02_pcmc_infra.sql` lacks unique natural keys on most tables (re-running duplicates rows).
- **Missing `ON DELETE CASCADE`** on `decisions.chosen.candidate_id` and `decisions.feedback.chosen_id`.
- **No UUID validation** on `:id` route params in Express (malformed IDs return `500`).
- **Missing/inconsistent timeouts**: `generateRecommendation` has no fetch timeout; `infra-api.ts` `requestJson` has no timeout.
- **SSRF redirect gap** in `rag_pipeline.py`: `follow_redirects=True` checks initial and final URLs only, not intermediate redirect hops.
- **`createScenario` drops `region` polygon** on SQL `INSERT`.
- **Redis outages cause `500`s** on cached Express routes (`environmental`, `scenarios`).

### Frontend Minor Quirks
- `ProjectHistory.tsx` renders `"Open"` in both active/inactive ternary branches.
- `GeospatialMap.tsx` lacks `key={activeProject?.request_id}` in `page.tsx`, so inspector/focus mode can stay stale across project switches.
- `TradeoffRadar` in `InfraResultDashboard.tsx` uses `Math.abs(flood_risk_change_pct)`, which scores flood risk *increases* positively.
- `Navbar.tsx` dark mode preference is not persisted to `localStorage`.
- `page.tsx` only logs approval/deletion errors to `console.error` (no visible error banner).
- Unused dependencies/code exist: `ws`, `http-proxy-middleware`, `morgan` (`api-express`); `clsx`, `class-variance-authority` (`web`); legacy routes in `ml-service`.

### Docs Note
- `apps/web/AGENTS.md` is auto-generated by `next dev` (Next.js 16) — leave it committed so `git diff` stays clean.
