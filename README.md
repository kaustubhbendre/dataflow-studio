# DataFlow Studio ⚡

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)
![SQL](https://img.shields.io/badge/SQL-4479A1?style=for-the-badge&logo=postgresql&logoColor=white)
![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-222222?style=for-the-badge&logo=githubpages&logoColor=white)

## What is this?

**DataFlow Studio** is an all-in-one, **zero-dependency Enterprise Data Grid, ETL Pipeline, Quality Profiler, SQL DDL Generator & Governance Dashboard** — inspired by spreadsheet tools like **Handsontable** and modern data engineering platforms.

Everything runs **100% locally in your browser** (zero servers, zero accounts, zero data leaving your device). Upload any CSV/JSON, edit cells with **live spreadsheet formulas**, run **one-click cleaning**, visualize **donuts, sparklines & heatmaps**, export runnable **PostgreSQL `CREATE TABLE` + `INSERT INTO` scripts**, and switch roles to test **live PII masking**.

View the [Live Demo](https://kaustubhbendre.github.io/dataflow-studio/).

**This project is open source and free to use.** Please leave a ⭐ if you find it useful or want to fork it for your own data workflows!

![DataFlow Studio Preview](assets/dataflow-preview.jpg)

## Key Features

| Capability | What It Does |
|---|---|
| **Handsontable-Style Editable Grid** | Column letters (`A–H`), sticky row numbers (`#`), inline edits, `fx` formula bar, Arrow/Tab/Enter navigation, `Ctrl+Z` Undo, Add/Delete rows, bottom Excel-style **Sheets Bar** |
| **Safe Formula Engine (Zero `eval()`)** | Live `=SUM(F1:F5)`, `=AVG()`, `=MEDIAN()`, `=MIN()`, `=MAX()`, `=COUNT()`, `=UPPER()`, `=LOWER()`, `=TRIM()`, `=LEN()`, and math like `=F1*1.18` |
| **Heatmap & Outlier Flags** | One-click conditional formatting shades numeric cells by magnitude and highlights statistical outliers |
| **Live Animated Canvas Backdrop** | 60fps interactive data-stream constellation with glowing packet pulses, aurora mesh, architectural drafting-grid texture & micro-grain overlay |
| **3 Theme Presets** | Instant switching between **Obsidian** (dark aurora), **Horizon** (royal violet & teal), and **Light** (crisp paper cobalt) |
| **Quick Command Palette (`Ctrl+K`)** | Jump to any view, sheet, theme, role, heatmap toggle, cleaner, or export in one keystroke |
| **Automated Quality & Data Cleaning** | 5 enterprise rules (`Completeness`, `Duplicates`, `PK Uniqueness`, `Schema Contract`, `PII Guard`) + **Auto-Deduplicate**, **Trim Text**, and **Smart Fill Nulls** |
| **SVG Executive Visualizations** | Dynamic KPI cards, gradient bar charts, **SVG Donut Ring** for status share, and **Record Value Trend Sparkline** with hover tooltips |
| **SQL Playground & DDL Generator** | Safe local `WHERE` / `ORDER BY` / `LIMIT` query runner + auto-generated PostgreSQL **`CREATE TABLE` + `INSERT INTO`** `.sql` export |
| **Governance, Lineage & Persistence** | 4-stage table lineage, live **RBAC PII masking** (`Admin` vs `Analyst`/`Engineer`), immutable **Audit Trail**, and `localStorage` auto-save |

## Architecture

```mermaid
flowchart LR
  A["Local CSV / JSON / Sample Sheets"] --> B["DataProfiler\n(Types, PII, Rules)"]
  B --> C["SpreadsheetGrid + FormulaAndOps\n(Edits, Formulas, Heatmap, Cleaning)"]
  C --> D["ETL Pipeline DAG\n(Extract -> Validate -> Transform -> Load -> Serve)"]
  D --> E["Executive BI & Exports\n(KPIs, Donut, Sparkline, CSV, JSON, SQL DDL)"]
  C -.-> F["RBAC Masking + Audit Trail\n+ localStorage"]
```

## Formula Cheatsheet (Try Inside the `Data Grid` Tab!)

```text
=SUM(F1:F10)      # Total of numeric range F1 through F10
=AVG(F1:F10)      # Average of numeric range
=MEDIAN(F1:F10)   # Median value
=MIN(F1:F10)      # Minimum value
=MAX(F1:F10)      # Maximum value
=COUNT(A1:A10)    # Count non-empty cells
=F1*0.18          # Compute 18% GST/tax on cell F1
=UPPER(C1)        # Uppercase text value
=LEN(A1)          # Character length of cell A1
```

## Project Structure

```text
dataflow-studio/
├── index.html                   # App shell, 6 views & Ctrl+K Command Palette
├── css/
│   └── style.css                # 3 themes, textures, glass cards, grid & slim scrollbars
├── js/
│   ├── canvas-bg.js             # Live 60fps interactive data-stream constellation
│   ├── sample-data.js           # 3 enterprise datasets & 5-stage DAG definitions
│   ├── profiler.js              # CSV parser, type/PII inference, quality rules, SQL runner
│   ├── formulas.js              # Safe formula engine, data cleaners & SQL DDL generator
│   ├── grid.js                  # Handsontable-style grid, heatmap, undo & sheets bar
│   └── app.js                   # Controller, SVG charts, Ctrl+K palette, RBAC & localStorage
├── assets/
│   └── dataflow-preview.jpg     # Preview banner
├── .github/workflows/pages.yml  # GitHub Pages deployment workflow
├── LICENSE                      # MIT License
└── README.md
```

## Quick Start

No build step or npm install required:

```bash
git clone https://github.com/kaustubhbendre/dataflow-studio.git
cd dataflow-studio
# Open index.html in any modern browser
```

## Author

**Kaustubh Bendre** — B.Sc. IT (3rd Year, 6th Semester), University of Mumbai  
[Portfolio](https://kaustubhbendre.github.io/devdeck-portfolio/) · [GitHub](https://github.com/kaustubhbendre) · [LinkedIn](https://www.linkedin.com/in/kaustubh-bendre-47b0502a9/)

## License

Licensed under the [MIT License](LICENSE).
