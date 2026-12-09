# AI-Powered Dashboard Insights Generation

## 1. Overview & Solution Architecture
This solution implements an **AI-Powered Dashboard Insights Generation** pipeline integrated directly into the Clarivo full-stack analytics platform (FastAPI backend + React/TypeScript frontend), alongside a standalone Python CLI runner (`backend/run_dashboard_insights.py`).

The system processes business performance metrics (`Total Production`, `Total Revenue`, `Defect Rate`, `Production Efficiency`, `Supplier Performance`) across dashboard filter combinations (`Season`, `Cell`, `Country`, `Supplier`), compares `Current` vs. `Previous` historical reporting periods, handles missing/invalid values gracefully, detects operational trends and multi-metric patterns, verifies AI-generated narratives against ground-truth metrics, and supports efficient batch processing.

### Key Components
1. **Sample Dataset (`dashboard_data.csv`)**:
   - 31 records spanning 16 filter combinations (`Summer`/`Winter` × `Cell A`/`Cell B` × `India`/`USA` × `Supplier 1`/`Supplier 2`) across `Current` and `Previous` periods.
   - Includes realistic growth scenarios, defect-rate spikes, supplier degradation, missing values (`""`, `"N/A"`), missing historical records, non-numeric entries (`"err"`), out-of-bounds values (`-450` production, `112.5%` defect rate), and inconsistent whitespace/casing (`"  summer "`, `"cell a"`, `"usa"`).
2. **Core Python Engine (`backend/app/services/dashboard_insights_service.py`)**:
   - **Canonical Normalization & Validation (`DashboardDatasetIndex`)**: Standardizes filter strings and `Period` labels, validates non-negativity (`Total Production`, `Total Revenue`) and `[0, 100]` bounds (`Defect Rate`, `Production Efficiency`, `Supplier Performance`), isolates invalid entries as `None` instead of fabricating/skewing averages, and records structured `data_quality_issues` per filter slice.
   - **$O(1)$ Composite Key Indexing**: Indexes cleaned records once by `(Season, Cell, Country, Supplier)` so historical lookups never leak across filters and batch runs scale cleanly.
   - **Polarity-Aware Historical Comparison & Pattern Detection**: Computes absolute and percentage deltas, classifies significance (`minor`, `moderate`, `significant`, `critical`), treats lower `Defect Rate` as an improvement and higher values as improvements for all other metrics, and detects cross-metric patterns (e.g., *Volume-Quality Trade-off*, *Revenue-per-Unit Compression*, *Supplier-Driven Quality Risk*, *Broad Operational Excellence*).
   - **Grounded Insight Synthesis & Hallucination Guardrails (`verify_ai_insight`)**: Synthesizes deterministic, fact-grounded insights offline and optionally enriches narratives via Ollama/Gemini when configured. Every narrative is checked for:
     1. **Filter Association** (references requested filters, zero cross-filter leakage),
     2. **Metric Polarity Consistency** (never labels worsening metrics as improved), and
     3. **Numeric Grounding** (every cited number matches observed values/deltas within tolerance).
     Any unverified LLM output is automatically rejected in favor of the verified deterministic narrative.
   - **Batch Processing Engine (`analyze_batch`)**: Processes multiple or all filter combinations concurrently while preserving strict `filter_key` (`Season | Cell | Country | Supplier`) binding and generating batch-level top-performer and highest-risk summaries.
3. **FastAPI Endpoints (`backend/app/api/api_v1/endpoints/dashboard_insights.py`)**:
   - `GET /api/v1/dashboard-insights/filters`
   - `POST /api/v1/dashboard-insights/analyze`
   - `POST /api/v1/dashboard-insights/batch`
   - `POST /api/v1/dashboard-insights/seed-sample-dataset`
4. **Interactive Clarivo UI (`frontend/src/modules/screens/DashboardInsights.tsx`)**:
   - **Single Filter View**: Interactive filter dropdowns, preset demo scenarios, 5 polarity-aware KPI delta cards, Recharts percentage-change bar chart, data quality alert log, AI insights, and factuality verification checklist.
   - **Batch Processor View**: Multi-select filter combinations, batch health summary cards, filter-bound expandable insight cards, and one-click CSV/JSON export.

---

## 2. Execution Steps

### Option A: Run the Full Clarivo Web Application (Backend + Frontend)
1. **Start the FastAPI Backend** (from `backend/`):
   ```bash
   cd backend
   ./venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000
   ```
   On startup, the backend initializes SQLite/DuckDB and automatically seeds `dashboard_data.csv` if no datasets exist.
2. **Start the React Frontend** (from `frontend/`):
   ```bash
   cd frontend
   npm start
   ```
3. Open **http://localhost:3000** in your browser and select **Dashboard Insights** in the top bar or left navigation sidebar.

### Option B: Run the Standalone Python CLI Batch Runner
```bash
cd backend
./venv/bin/python run_dashboard_insights.py
```
Optional flags:
- `--csv /path/to/dashboard_data.csv` — analyze a custom CSV file
- `--output-dir ../outputs` — customize output directory
- `--use-llm` — attempt Ollama/Gemini narrative enrichment (falls back safely if offline)

Generated deliverables are saved to `outputs/`:
- `outputs/sample_insights_combinations.json` — detailed insights for 4 highlighted filter combinations
- `outputs/batch_insights_all.json` — full batch insights across all 16 combinations
- `outputs/batch_insights_summary.csv` — tabular summary with deltas, health scores, and alerts
- `outputs/insights_report.md` — human-readable executive report

### Option C: Run Automated Tests
```bash
cd backend
./venv/bin/pytest tests/test_dashboard_insights.py -v
```

---

## 3. Key Assumptions
1. **Filter Granularity**: Each unique `(Season, Cell, Country, Supplier)` tuple represents an isolated business segment with at most one `Current` and one `Previous` reporting record. If duplicate period rows appear, the most complete record is retained and a duplicate warning is logged.
2. **Metric Polarity**: Higher values are favorable for `Total Production`, `Total Revenue`, `Production Efficiency`, and `Supplier Performance`, whereas lower values are favorable for `Defect Rate`.
3. **Invalid & Missing Data Policy**: Missing values (`""`, `N/A`, `null`) and invalid values (negative production/revenue, percentages/scores outside `[0, 100]`, non-numeric strings) are excluded (`None`) rather than imputed with synthetic averages so business KPIs and executive insights are never distorted.
4. **Offline-First AI Verification**: Because local LLMs (Ollama) or Gemini API keys may not be available in all environments, deterministic grounded synthesis runs by default, and any optional LLM response must pass filter-binding, polarity, and numeric-grounding checks before being shown.
