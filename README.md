# DataFlow Studio 📊

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)
![SQL](https://img.shields.io/badge/SQL-4479A1?style=for-the-badge&logo=postgresql&logoColor=white)
![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-222222?style=for-the-badge&logo=githubpages&logoColor=white)

## What is this?

**DataFlow Studio** is an interactive **Enterprise Data Management, ETL Pipeline, Quality & Governance Dashboard** that runs 100% locally in your browser with zero backend setup and zero data leaving your device.

View the [Live Demo](https://kaustubhbendre.github.io/dataflow-studio/).

**This project is open source and free to use.** You can fork, customize, or upload your own CSV/JSON files to profile data quality, run ETL stages, query with SQL, and inspect governance lineage. Please leave a ⭐ if you find it useful!

![DataFlow Studio Preview](assets/dataflow-preview.jpg)

## Features

- ✅ **Executive KPI Overview** — Dynamic metrics (total records, weighted quality score, completeness %, primary numeric total), category bar charts, and status distributions
- ✅ **Animated 5-Stage ETL Pipeline DAG** — Interactive `Extract → Quality Gate → Transform & Mask → Load Warehouse → Serve Analytics` run simulation with latency & throughput metrics
- ✅ **Automated Data Quality & Column Profiler** — 5 live assertions (`Completeness`, `Duplicate Guard`, `PK Uniqueness`, `Schema Contract`, `PII Classification`) plus null %, cardinality, min/max/avg bounds
- ✅ **One-Click Deduplication** — Cleans exact duplicate rows and immediately refreshes quality scores, charts, and audit logs
- ✅ **Local CSV / JSON Upload** — Drag-and-drop custom datasets processed 100% inside browser memory (privacy-first)
- ✅ **Interactive SQL Playground** — Safe client-side query engine supporting `WHERE` (`=`, `!=`, `>`, `<`, `>=`, `<=`, `CONTAINS`), `ORDER BY`, and `LIMIT`, plus governed CSV/JSON export
- ✅ **Data Lineage & Role-Based PII Masking** — End-to-end table lineage cards and live RBAC toggle (`Admin` / `Data Engineer` / `Analyst`) that redacts email/phone/ID fields across tables & exports
- ✅ **Immutable Audit Trail** — Chronological event log tracking pipeline runs, deduplications, role switches, SQL queries, uploads, and exports
- ✅ **Dark & Light Theme + Responsive Design** — Clean cyber-blueprint UI built for desktop, tablet, and mobile

## Sample Datasets Included

1. **E-Commerce Orders Pipeline** (`postgres_prod.public.orders`) — Includes intentional missing emails & duplicate row so recruiters can watch quality checks catch issues and fix them live.
2. **SaaS Revenue & Churn Mart** (`stripe_api.subscriptions`) — Active MRR, seats, health scores, and renewal risk.
3. **IT Ops & SLA Incident Stream** (`sentinel_ai.incidents`) — Severity levels, MTTR, team ownership, and SLA compliance.

## Project Structure

```text
dataflow-studio/
├── index.html                   # App shell & 5 dashboard views
├── css/
│   └── style.css                # Dark/Light theme, DAG animations, responsive grid
├── js/
│   ├── sample-data.js           # 3 realistic enterprise datasets & pipeline stages
│   ├── profiler.js              # CSV parser, type/PII inference, quality rules, SQL runner
│   └── app.js                   # Interactive controller, DAG animation, RBAC & audit log
├── assets/
│   └── dataflow-preview.jpg     # Preview banner
├── .github/workflows/pages.yml  # GitHub Pages deployment workflow
├── LICENSE                      # MIT License
└── README.md
```

## Quick Start

No build step or dependencies required — just clone and open `index.html`:

```bash
git clone https://github.com/kaustubhbendre/dataflow-studio.git
cd dataflow-studio
# Open index.html in any modern browser
```

## Why Recruiters Notice This Project

Modern data teams evaluate candidates on whether they understand the **full data lifecycle**, not just charts. DataFlow Studio demonstrates:
- **Pipeline Orchestration & SLA Awareness** (5-stage DAG, throughput, schedule contracts)
- **Data Quality & Observability** (automated assertions, profiling, deduplication)
- **Governance & Privacy-by-Design** (table lineage, RBAC PII masking, audit logging, zero-egress client processing)
- **Clean Modular JavaScript & SQL** (zero external bloat, readable human-friendly code)

## Author

**Kaustubh Bendre** — B.Sc. IT (3rd Year, 6th Semester), University of Mumbai  
[Portfolio](https://kaustubhbendre.github.io/devdeck-portfolio/) · [GitHub](https://github.com/kaustubhbendre) · [LinkedIn](https://www.linkedin.com/in/kaustubh-bendre-47b0502a9/)

## License

Licensed under the [MIT License](LICENSE).
