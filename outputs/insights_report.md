# AI-Powered Dashboard Insights Report

- **Generated At:** 2026-12-07T11:30:28.444166+00:00
- **Dataset Rows Processed:** 31
- **Filter Combinations Processed:** 16

## Batch Executive Summary

- **Health Breakdown:** {"healthy": 6, "watch": 5, "critical": 4, "incomplete": 1, "missing": 0}
- **Total Data Quality Alerts:** 11

### Top Performing Combinations
- **Summer | Cell A | India | Supplier 1** (Score: 100.0/100) — For Summer | Cell A | India | Supplier 1, current vs. historical performance reflects strong positive momentum: 5 improvement(s), 0 concern(s), and 0 stable metric(s).
- **Winter | Cell A | India | Supplier 1** (Score: 100.0/100) — For Winter | Cell A | India | Supplier 1, current vs. historical performance reflects strong positive momentum: 5 improvement(s), 0 concern(s), and 0 stable metric(s).
- **Winter | Cell B | India | Supplier 1** (Score: 100.0/100) — For Winter | Cell B | India | Supplier 1, current vs. historical performance reflects strong positive momentum: 5 improvement(s), 0 concern(s), and 0 stable metric(s).

### Highest Risk Combinations
- **Summer | Cell B | USA | Supplier 2** (Score: 0.0/100) — For Summer | Cell B | USA | Supplier 2, current vs. historical performance reflects significant operational concerns requiring immediate intervention: 0 improvement(s), 5 concern(s), and 0 stable metric(s).
- **Winter | Cell A | USA | Supplier 2** (Score: 0.0/100) — For Winter | Cell A | USA | Supplier 2, current vs. historical performance reflects significant operational concerns requiring immediate intervention: 0 improvement(s), 5 concern(s), and 0 stable metric(s).
- **Summer | Cell A | India | Supplier 2** (Score: 21.0/100) — For Summer | Cell A | India | Supplier 2, current vs. historical performance reflects significant operational concerns requiring immediate intervention: 1 improvement(s), 4 concern(s), and 0 stable metric(s).

## Sample Filter Combination Insights (Highlighted Scenarios)

### Summer | Cell A | India | Supplier 1 — `HEALTHY` (100.0/100)
- **Executive Summary:** For Summer | Cell A | India | Supplier 1, current vs. historical performance reflects strong positive momentum: 5 improvement(s), 0 concern(s), and 0 stable metric(s).
- **Verification Mode:** `verified_deterministic` (passed=True)
- **Metric Comparison (Previous vs. Current):**
  - **Total Production:** 12,000 units -> 14,220 units | Delta: +2,220 units (+18.5%) | Outcome: `improvement` (significant)
  - **Total Revenue:** $480,000 -> $586,080 | Delta: +$106,080 (+22.1%) | Outcome: `improvement` (critical)
  - **Defect Rate:** 3.4% -> 1.9% | Delta: -1.50 pp (-44.1%) | Outcome: `improvement` (significant)
  - **Production Efficiency:** 84.2% -> 90.0% | Delta: +5.80 pp (+6.9%) | Outcome: `improvement` (significant)
  - **Supplier Performance:** 82.0 pts -> 89.0 pts | Delta: +7.00 pts (+8.5%) | Outcome: `improvement` (significant)
- **Detected Patterns:**
  - **Broad Operational Excellence:** 5 tracked metrics improved with zero regressions, reflecting balanced gains across throughput, commercial value, quality, and vendor execution.
- **Recommended Actions:**
  - Document and replicate best practices from Summer | Cell A | India | Supplier 1 across peer cells and suppliers.

### Summer | Cell A | India | Supplier 2 — `CRITICAL` (21.0/100)
- **Executive Summary:** For Summer | Cell A | India | Supplier 2, current vs. historical performance reflects significant operational concerns requiring immediate intervention: 1 improvement(s), 4 concern(s), and 0 stable metric(s).
- **Verification Mode:** `verified_deterministic` (passed=True)
- **Metric Comparison (Previous vs. Current):**
  - **Total Production:** 11,500 units -> 11,983 units | Delta: +483 units (+4.2%) | Outcome: `improvement` (moderate)
  - **Total Revenue:** $455,000 -> $425,425 | Delta: -$29,575 (-6.5%) | Outcome: `concern` (moderate)
  - **Defect Rate:** 2.8% -> 6.4% | Delta: +3.60 pp (+128.6%) | Outcome: `concern` (critical)
  - **Production Efficiency:** 86.5% -> 82.0% | Delta: -4.50 pp (-5.2%) | Outcome: `concern` (significant)
  - **Supplier Performance:** 87.5 pts -> 78.3 pts | Delta: -9.20 pts (-10.5%) | Outcome: `concern` (critical)
- **Detected Patterns:**
  - **Revenue-per-Unit Compression:** Total Production rose (+483 units (+4.2%)) while Total Revenue declined (-$29,575 (-6.5%)), indicating potential pricing pressure, product-mix shift, or discounting.
  - **Supplier-Driven Quality Risk:** Supplier Performance declined (-9.20 pts (-10.5%)) alongside rising Defect Rate (+3.60 pp (+128.6%)), pointing toward upstream raw-material or vendor SLAs.
  - **Systemic Performance Decline:** 4 of 5 comparable metrics deteriorated simultaneously, warranting immediate root-cause investigation across cell operations and supplier inputs.
- **Recommended Actions:**
  - Audit quality control checkpoints in Cell A (India) and inspect incoming batches from Supplier 2 to curb the Defect Rate increase (+3.60 pp (+128.6%)).
  - Initiate a vendor performance review with Supplier 2 for Summer (India) addressing the -9.20 pts (-10.5%) score drop.
  - Review line downtime, changeover times, and staffing utilization in Cell A to recover Production Efficiency (-4.50 pp (-5.2%)).
  - Evaluate realized unit pricing, order mix, and discount leakage since output held steady or grew while Total Revenue contracted.

### Summer | Cell A | USA | Supplier 2 — `WATCH` (65.0/100)
- **Executive Summary:** For Summer | Cell A | USA | Supplier 2, current vs. historical performance reflects mixed performance requiring targeted attention: 1 improvement(s), 1 concern(s), and 1 stable metric(s).
- **Verification Mode:** `verified_deterministic` (passed=True)
- **Data Quality Alerts:**
  - `[normalized_label]` Normalized 'Season' value '  summer ' -> 'Summer'.
  - `[normalized_label]` Normalized 'Cell' value 'cell a' -> 'Cell A'.
  - `[normalized_label]` Normalized 'Country' value 'usa' -> 'USA'.
  - `[normalized_label]` Normalized 'Supplier' value 'supplier 2' -> 'Supplier 2'.
  - `[invalid_out_of_range]` Invalid negative/out-of-range 'Total Production' value (-450.0) in Previous period (row 7, expected >= 0.0); excluded from calculation.
  - `[invalid_out_of_range]` Invalid out-of-range 'Defect Rate' value (112.5) in Current period (row 8, expected <= 100.0); excluded from calculation.
- **Metric Comparison (Previous vs. Current):**
  - **Total Production:** N/A -> 10,900 units | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
  - **Total Revenue:** $510,000 -> $534,100 | Delta: +$24,100 (+4.7%) | Outcome: `improvement` (moderate)
  - **Defect Rate:** 3.1% -> N/A | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
  - **Production Efficiency:** 85.0% -> 84.5% | Delta: -0.50 pp (-0.6%) | Outcome: `stable` (minor)
  - **Supplier Performance:** 83.0 pts -> 81.0 pts | Delta: -2.00 pts (-2.4%) | Outcome: `concern` (moderate)
- **Recommended Actions:**
  - Initiate a vendor performance review with Supplier 2 for Summer (USA) addressing the -2.00 pts (-2.4%) score drop.
  - Remediate 6 data quality issue(s) flagged for Summer | Cell A | USA | Supplier 2 in upstream ETL pipelines before executive sign-off.

### Summer | Cell B | India | Supplier 1 — `INCOMPLETE` (50.0/100)
- **Executive Summary:** For Summer | Cell B | India | Supplier 1, only Current period metrics are available; historical comparison cannot be completed until Previous period records are supplied.
- **Verification Mode:** `verified_deterministic` (passed=True)
- **Data Quality Alerts:**
  - `[missing_historical_period]` Missing 'Previous' historical record for Summer | Cell B | India | Supplier 1.
- **Metric Comparison (Previous vs. Current):**
  - **Total Production:** N/A -> 9,800 units | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
  - **Total Revenue:** N/A -> $392,000 | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
  - **Defect Rate:** N/A -> 2.5% | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
  - **Production Efficiency:** N/A -> 87.2% | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
  - **Supplier Performance:** N/A -> 86.0 pts | Delta: N/A (incomplete data) | Outcome: `incomplete` (unavailable)
