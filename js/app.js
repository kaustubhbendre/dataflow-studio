/* ============================================================================
   DataFlow Studio — Interactive Dashboard Controller
   Handles navigation, animated ETL DAG execution, CSV/JSON upload, quality
   profiling, safe SQL querying, RBAC PII masking, lineage, and audit logging.
   ============================================================================ */

(function () {
  "use strict";

  const VIEW_META = {
    overview: {
      title: "Executive Overview",
      subtitle: "Real-time pipeline health, interactive spreadsheet grid, and governed KPI summary.",
    },
    grid: {
      title: "Interactive Data Grid",
      subtitle: "Handsontable-style spreadsheet editor with inline edits, formula bar, sorting, undo, sheets & live stats.",
    },
    workflows: {
      title: "ETL Workflows & Ingestion",
      subtitle: "Orchestrate the 5-stage pipeline DAG, clean duplicates, or upload custom CSV/JSON files.",
    },
    quality: {
      title: "Data Quality & Profiling",
      subtitle: "Automated schema, completeness, uniqueness, and PII privacy assertions.",
    },
    sql: {
      title: "SQL Playground",
      subtitle: "Filter, sort, and export governed warehouse datasets locally with zero server calls.",
    },
    governance: {
      title: "Governance, Lineage & Audit",
      subtitle: "End-to-end table lineage, role-based PII masking, and immutable activity trail.",
    },
  };

  const ROLE_LABELS = {
    analyst: "Analyst (PII Masked)",
    engineer: "Data Engineer (Masked)",
    admin: "Admin (Full Access)",
  };

  const THEMES = ["obsidian", "horizon", "light"];
  const THEME_LABELS = {
    obsidian: "Theme: Obsidian",
    horizon: "Theme: Horizon",
    light: "Theme: Light",
  };

  // Clone datasets into mutable runtime state so deduplication & cell edits never mutates originals.
  const state = {
    datasets: {},
    activeDatasetId: "ecommerce",
    activeView: "overview",
    role: "analyst",
    isRunningPipeline: false,
    lastRunStats: null,
    lastQueryRows: [],
    auditLog: [],
    theme: "obsidian",
  };

  const STORAGE_KEY = "dataflow_studio_state_v1";

  function cloneSampleDatasets() {
    const out = {};
    Object.keys(SAMPLE_DATASETS).forEach((key) => {
      const src = SAMPLE_DATASETS[key];
      out[key] = { ...src, rows: src.rows.map((r) => ({ ...r })) };
    });
    return out;
  }

  function loadPersistedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function saveState() {
    try {
      const payload = {
        theme: state.theme,
        role: state.role,
        activeDatasetId: state.activeDatasetId,
        datasets: state.datasets,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota or private-mode errors cleanly.
    }
  }

  const saved = loadPersistedState();
  state.datasets = saved && saved.datasets && Object.keys(saved.datasets).length
    ? saved.datasets
    : cloneSampleDatasets();
  if (saved && saved.theme && THEMES.includes(saved.theme)) state.theme = saved.theme;
  if (saved && saved.role && ROLE_LABELS[saved.role]) state.role = saved.role;
  if (saved && saved.activeDatasetId && state.datasets[saved.activeDatasetId]) {
    state.activeDatasetId = saved.activeDatasetId;
  }

  // ── DOM helpers ────────────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function titleCase(str) {
    return String(str || "")
      .replace(/_/g, " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }

  function formatNumber(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    if (Math.abs(n) >= 100000) return `${(n / 1000).toFixed(1)}K`;
    if (Number.isInteger(n)) return n.toLocaleString("en-IN");
    return n.toLocaleString("en-IN", { maximumFractionDigits: 1 });
  }

  function toast(message) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    $("toastContainer").appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function logAudit(action, detail, severity = "INFO") {
    const now = new Date();
    const timestamp = now.toTimeString().slice(0, 8);
    state.auditLog.unshift({
      time: timestamp,
      role: state.role.toUpperCase(),
      action,
      dataset: activeDataset().name,
      detail,
      severity,
    });
    if (state.auditLog.length > 60) state.auditLog.pop();
    renderAuditTable();
  }

  function activeDataset() {
    return state.datasets[state.activeDatasetId];
  }

  function getActiveProfile() {
    const ds = activeDataset();
    return DataProfiler.profile(ds.rows, ds.piiColumns || []);
  }

  function shouldMaskColumn(colName, profile) {
    if (state.role === "admin") return false;
    const colMeta = profile.columns.find((c) => c.name === colName);
    if (colMeta) return colMeta.isPii;
    return DataProfiler.isPiiColumn(colName, activeDataset().piiColumns || []);
  }

  function maskRowsForRole(rows, profile) {
    if (state.role === "admin") return rows;
    return rows.map((row) => {
      const copy = { ...row };
      Object.keys(copy).forEach((k) => {
        if (shouldMaskColumn(k, profile)) {
          copy[k] = DataProfiler.maskValue(copy[k]);
        }
      });
      return copy;
    });
  }

  // ── Generic Table Renderer ─────────────────────────────────────────────────
  function renderDataTable(container, rows, profile, maxRows = 50) {
    if (!rows || !rows.length) {
      container.innerHTML = `<p class="muted small" style="padding:14px">No rows matched the current view or filter.</p>`;
      return;
    }
    const headers = Object.keys(rows[0]);
    const displayRows = maskRowsForRole(rows.slice(0, maxRows), profile);
    const thead = `<thead><tr>${headers
      .map((h) => {
        const isPii = shouldMaskColumn(h, profile);
        const tag = isPii ? ` <span class="pill pill-warn" style="margin-left:4px">Masked</span>` : "";
        return `<th>${escapeHtml(h)}${tag}</th>`;
      })
      .join("")}</tr></thead>`;

    const tbody = `<tbody>${displayRows
      .map(
        (r) =>
          `<tr>${headers
            .map((h) => {
              const raw = r[h];
              const isEmpty = raw === null || raw === undefined || String(raw).trim() === "";
              if (isEmpty) return `<td><span class="pill pill-bad">NULL</span></td>`;
              if (/^(status|severity|sla_met)$/i.test(h)) {
                const v = String(raw).toLowerCase();
                let cls = "pill-info";
                if (/(delivered|active|resolved|yes)/.test(v)) cls = "pill-ok";
                else if (/(delayed|at-risk|returned|escalated|critical|no|churned)/.test(v)) cls = "pill-bad";
                else if (/(shipped|high|medium|open)/.test(v)) cls = "pill-warn";
                return `<td><span class="pill ${cls}">${escapeHtml(raw)}</span></td>`;
              }
              return `<td>${escapeHtml(raw)}</td>`;
            })
            .join("")}</tr>`
      )
      .join("")}</tbody>`;

    container.innerHTML = `<table class="table">${thead}${tbody}</table>`;
  }

  // ── Navigation ─────────────────────────────────────────────────────────────
  function switchView(viewId) {
    state.activeView = viewId;
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewId);
    });
    document.querySelectorAll(".view").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewId}`);
    });
    const meta = VIEW_META[viewId] || VIEW_META.overview;
    $("pageTitle").textContent = meta.title;
    $("pageSubtitle").textContent = meta.subtitle;
  }

  // ── Render: Overview ───────────────────────────────────────────────────────
  function renderOverview(profile) {
    const ds = activeDataset();
    const scoreClass =
      profile.qualityScore >= 90 ? "kpi-emerald" : profile.qualityScore >= 75 ? "kpi-amber" : "kpi-rose";
    const primaryNum = profile.numericCols[0];
    const primarySum = primaryNum
      ? profile.columns.find((c) => c.name === primaryNum)?.stats?.sum ?? 0
      : null;
    const primaryLabel = primaryNum ? `Total ${titleCase(primaryNum)}` : "Columns Profiled";
    const primaryValue = primaryNum ? formatNumber(primarySum) : String(profile.colCount);

    $("kpiGrid").innerHTML = `
      <div class="card kpi-card">
        <span class="kpi-label">Total Records</span>
        <span class="kpi-val">${profile.rowCount.toLocaleString("en-IN")}</span>
        <span class="kpi-sub">${profile.colCount} columns &bull; ${profile.duplicateCount} duplicate(s)</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">Data Quality Score</span>
        <span class="kpi-val ${scoreClass}">${profile.qualityScore}/100</span>
        <span class="kpi-sub">${profile.qualityScore >= 90 ? "Production-ready" : "Action recommended"}</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">Completeness</span>
        <span class="kpi-val kpi-cyan">${profile.completeness.toFixed(1)}%</span>
        <span class="kpi-sub">${profile.nullCells} missing cell(s) of ${profile.totalCells}</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">${escapeHtml(primaryLabel)}</span>
        <span class="kpi-val">${escapeHtml(primaryValue)}</span>
        <span class="kpi-sub">Source: ${escapeHtml(ds.owner)}</span>
      </div>
    `;

    $("activeSchedulePill").textContent = ds.schedule;
    $("slaBadge").textContent = `SLA ≤ ${ds.slaMinutes} min`;

    // Chart 1: primary numeric metric grouped by first categorical column (or row count fallback)
    const groupCol = profile.categoryCols.find((c) => !/status|sla_met/i.test(c)) || profile.categoryCols[0];
    if (groupCol && primaryNum) {
      $("chartPrimaryTitle").textContent = `${titleCase(primaryNum)} by ${titleCase(groupCol)}`;
      $("chartPrimarySub").textContent = `Sum of ${primaryNum} grouped across ${groupCol} segments.`;
      const totals = {};
      ds.rows.forEach((r) => {
        const key = String(r[groupCol] || "Unknown");
        const val = Number(r[primaryNum]);
        totals[key] = (totals[key] || 0) + (isNaN(val) ? 0 : val);
      });
      renderBarList($("primaryBarChart"), totals, true);
    } else if (groupCol) {
      $("chartPrimaryTitle").textContent = `Records by ${titleCase(groupCol)}`;
      $("chartPrimarySub").textContent = `Distribution across ${groupCol}.`;
      const counts = {};
      ds.rows.forEach((r) => {
        const key = String(r[groupCol] || "Unknown");
        counts[key] = (counts[key] || 0) + 1;
      });
      renderBarList($("primaryBarChart"), counts, false);
    } else {
      $("chartPrimaryTitle").textContent = "Column Completeness";
      $("chartPrimarySub").textContent = "Non-null percentage by column.";
      const pct = {};
      profile.columns.slice(0, 6).forEach((c) => {
        pct[c.name] = Math.round(100 - c.nullPct);
      });
      renderBarList($("primaryBarChart"), pct, false, "%");
    }

    // Chart 2: interactive SVG Donut Ring for status / workflow breakdown
    const statusCol =
      profile.columns.find((c) => /status|severity|sla_met/i.test(c.name))?.name ||
      profile.categoryCols[1] ||
      profile.categoryCols[0];
    if (statusCol) {
      $("chartStatusTitle").textContent = `${titleCase(statusCol)} Distribution`;
      const counts = {};
      ds.rows.forEach((r) => {
        const k = String(r[statusCol] || "Unknown");
        counts[k] = (counts[k] || 0) + 1;
      });
      renderDonutChart($("statusDonutWrap"), counts);
    } else {
      $("chartStatusTitle").textContent = "Completeness Summary";
      renderDonutChart($("statusDonutWrap"), {
        Populated: profile.totalCells - profile.nullCells,
        Missing: profile.nullCells,
      });
    }

    // Trend Sparkline for primary numeric column
    renderSparkline($("sparklineWrap"), ds.rows, primaryNum, profile);

    $("previewMeta").textContent = `Showing first 8 of ${ds.rows.length} rows • Role: ${ROLE_LABELS[state.role]}`;
    renderDataTable($("overviewTableWrap"), ds.rows, profile, 8);
  }

  function renderDonutChart(container, mapObj) {
    if (!container) return;
    const palette = ["#10b981", "#22d3ee", "#6366f1", "#f59e0b", "#f43f5e", "#a855f7"];
    const entries = Object.entries(mapObj).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const total = Math.max(1, entries.reduce((sum, [, v]) => sum + v, 0));
    const r = 54;
    const c = 2 * Math.PI * r;
    let offset = 0;

    const circles = entries
      .map(([label, val], idx) => {
        const frac = val / total;
        const dash = frac * c;
        const color = palette[idx % palette.length];
        const seg = `<circle class="donut-seg" cx="76" cy="76" r="${r}" fill="none" stroke="${color}" stroke-width="18"
          stroke-dasharray="${dash.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 76 76)"><title>${escapeHtml(label)}: ${val} (${(frac * 100).toFixed(1)}%)</title></circle>`;
        offset += dash;
        return seg;
      })
      .join("");

    const legend = entries
      .map(([label, val], idx) => {
        const pct = ((val / total) * 100).toFixed(0);
        const unit = val === 1 ? "row" : "rows";
        return `
          <div class="legend-row">
            <span class="legend-left"><span class="legend-dot" style="background:${palette[idx % palette.length]}"></span>${escapeHtml(label)}</span>
            <span class="mono small"><strong>${val}</strong> <span class="muted tiny">${unit} (${pct}%)</span></span>
          </div>`;
      })
      .join("");

    container.innerHTML = `
      <div class="donut-wrap">
        <svg class="donut-svg" viewBox="0 0 152 152" role="img" aria-label="Distribution donut chart">
          <circle cx="76" cy="76" r="${r}" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="18" />
          ${circles}
          <text x="76" y="73" text-anchor="middle" fill="var(--text)" font-size="22" font-weight="800">${total}</text>
          <text x="76" y="92" text-anchor="middle" fill="var(--muted)" font-size="10" font-weight="600">RECORDS</text>
        </svg>
        <div class="donut-legend">${legend}</div>
      </div>
    `;
  }

  function renderSparkline(container, rows, colName, profile) {
    if (!container) return;
    if (!colName) {
      $("sparkTitle").textContent = "Dataset Record Trend";
      $("sparkStatsPill").textContent = `${rows.length} rows`;
      container.innerHTML = `<p class="tiny muted">No numeric column found for trend sparkline.</p>`;
      return;
    }
    const vals = rows.map((r) => Number(r[colName])).filter((n) => !isNaN(n));
    if (vals.length < 2) {
      container.innerHTML = `<p class="tiny muted">Need at least 2 numeric points to draw sparkline.</p>`;
      return;
    }
    const stats = profile.columns.find((c) => c.name === colName)?.stats;
    $("sparkTitle").textContent = `${titleCase(colName)} Trend Across Records`;
    $("sparkStatsPill").textContent = stats
      ? `Avg ${formatNumber(stats.avg)} · Peak ${formatNumber(stats.max)}`
      : `${vals.length} pts`;

    const w = 960;
    const h = 92;
    const padX = 12;
    const padY = 12;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const range = Math.max(1, max - min);

    const pts = vals.map((v, i) => {
      const x = padX + (i / (vals.length - 1)) * (w - padX * 2);
      const y = h - padY - ((v - min) / range) * (h - padY * 2);
      return [x, y, v];
    });
    const linePath = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const areaPath = `${linePath} L${pts[pts.length - 1][0].toFixed(1)},${h} L${pts[0][0].toFixed(1)},${h} Z`;
    const dots = pts
      .map(([x, y, v], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="var(--cyan)"><title>Row ${i + 1}: ${formatNumber(v)}</title></circle>`)
      .join("");

    container.innerHTML = `
      <svg class="sparkline-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Numeric trend sparkline">
        <defs>
          <linearGradient id="sparkAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.34" />
            <stop offset="100%" stop-color="#6366f1" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        <path d="${areaPath}" fill="url(#sparkAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="url(#sparkStroke)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />
        <defs>
          <linearGradient id="sparkStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#6366f1" />
            <stop offset="50%" stop-color="#22d3ee" />
            <stop offset="100%" stop-color="#10b981" />
          </linearGradient>
        </defs>
        ${dots}
      </svg>
      <div class="sparkline-meta">
        <span>Min: <strong>${formatNumber(min)}</strong></span>
        <span>Data points: <strong>${vals.length}</strong></span>
        <span>Max: <strong>${formatNumber(max)}</strong></span>
      </div>
    `;
  }

  function renderBarList(container, mapObj, compactNum, suffix = "") {
    const entries = Object.entries(mapObj).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxVal = Math.max(1, ...entries.map(([, v]) => v));
    container.innerHTML = entries
      .map(([label, value]) => {
        const pct = Math.max(4, Math.round((value / maxVal) * 100));
        const unit = suffix === "row-plural" ? (value === 1 ? " row" : " rows") : suffix;
        const valText = compactNum ? formatNumber(value) : `${formatNumber(value)}${unit}`;
        return `
          <div class="bar-row">
            <span class="bar-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            <span class="bar-val">${escapeHtml(valText)}</span>
          </div>`;
      })
      .join("");
  }

  // ── Render: ETL Workflows DAG ──────────────────────────────────────────────
  function renderWorkflows(profile) {
    const ds = activeDataset();
    $("wfDatasetName").textContent = ds.name;
    $("wfDatasetDesc").textContent = ds.description;
    $("sourceLabel").textContent = ds.source;

    if (!state.isRunningPipeline) {
      $("dagTrack").innerHTML = WORKFLOW_STAGES.map(
        (stage, idx) => `
          <div class="dag-node" id="dag-node-${stage.id}">
            <div class="dag-node-top">
              <span class="dag-num">STAGE 0${idx + 1}</span>
              <span class="pill pill-info" id="dag-status-${stage.id}">Idle</span>
            </div>
            <strong class="small">${escapeHtml(stage.label)}</strong>
            <span class="tiny muted">${escapeHtml(stage.tool)}</span>
            <p class="tiny muted">${escapeHtml(stage.desc)}</p>
            <div class="dag-meta">
              <span id="dag-time-${stage.id}">—</span>
              <span id="dag-rows-${stage.id}">${profile.rowCount} rows</span>
            </div>
            <div class="dag-progress"><div class="dag-progress-bar"></div></div>
          </div>`
      ).join("");
    }

    $("contractMeta").innerHTML = `
      <div class="rule-card">
        <span class="tiny muted">SOURCE TABLE</span>
        <strong class="mono small">${escapeHtml(ds.source)}</strong>
      </div>
      <div class="rule-card">
        <span class="tiny muted">SCHEDULE / SLA</span>
        <strong class="small">${escapeHtml(ds.schedule)} (&le; ${ds.slaMinutes}m)</strong>
      </div>
      <div class="rule-card">
        <span class="tiny muted">DOMAIN OWNER</span>
        <strong class="small">${escapeHtml(ds.owner)}</strong>
      </div>
      <div class="rule-card">
        <span class="tiny muted">DUPLICATES DETECTED</span>
        <strong class="small ${profile.duplicateCount ? "kpi-amber" : "kpi-emerald"}">${profile.duplicateCount} row(s)</strong>
      </div>
    `;
  }

  async function runPipelineSimulation() {
    if (state.isRunningPipeline) return;
    state.isRunningPipeline = true;
    const ds = activeDataset();
    const profile = getActiveProfile();
    $("runPipelineBtn").disabled = true;
    $("quickRunBtn").disabled = true;

    // Reset DAG visuals first
    WORKFLOW_STAGES.forEach((s) => {
      const node = $(`dag-node-${s.id}`);
      if (!node) return;
      node.classList.remove("running", "done");
      $(`dag-status-${s.id}`).textContent = "Queued";
      $(`dag-status-${s.id}`).className = "pill pill-info";
      $(`dag-time-${s.id}`).textContent = "—";
    });

    switchView("workflows");
    let totalMs = 0;

    for (const stage of WORKFLOW_STAGES) {
      const node = $(`dag-node-${stage.id}`);
      const badge = $(`dag-status-${stage.id}`);
      const timeEl = $(`dag-time-${stage.id}`);
      node.classList.add("running");
      badge.textContent = "Running";
      badge.className = "pill pill-warn";

      const latency = 210 + Math.floor(Math.random() * 190);
      totalMs += latency;
      await new Promise((r) => setTimeout(r, latency));

      node.classList.remove("running");
      node.classList.add("done");
      badge.textContent = "Success";
      badge.className = "pill pill-ok";
      timeEl.textContent = `${latency} ms`;
    }

    const elapsedSec = Math.max(0.05, totalMs / 1000);
    const rowsPerSec = Math.round(profile.rowCount / elapsedSec);
    state.lastRunStats = { totalMs, rowsPerSec, rowCount: profile.rowCount, qualityScore: profile.qualityScore };

    $("pipelineSummary").innerHTML = `
      <span><strong>Status:</strong> <span class="pill pill-ok">Completed</span></span>
      <span><strong>Rows Processed:</strong> ${profile.rowCount}</span>
      <span><strong>Total Latency:</strong> ${(totalMs / 1000).toFixed(2)}s</span>
      <span><strong>Throughput:</strong> ~${rowsPerSec} rows/sec</span>
      <span><strong>Quality Gate:</strong> ${profile.qualityScore}/100</span>
    `;

    logAudit("PIPELINE_RUN", `Processed ${profile.rowCount} rows in ${(totalMs / 1000).toFixed(2)}s (score ${profile.qualityScore}/100).`, "OK");
    toast(`Pipeline completed — ${profile.rowCount} rows served cleanly.`);

    state.isRunningPipeline = false;
    $("runPipelineBtn").disabled = false;
    $("quickRunBtn").disabled = false;
  }

  function handleDeduplicate() {
    const ds = activeDataset();
    const result = DataProfiler.deduplicate(ds.rows);
    if (result.removed === 0) {
      toast("No exact duplicate rows found — dataset is already clean.");
      return;
    }
    ds.rows = result.rows;
    state.lastRunStats = null;
    $("pipelineSummary").innerHTML = `
      <span><strong>Status:</strong> <span class="pill pill-info">Ready</span></span>
      <span class="muted">Dataset cleaned (${result.rows.length} unique rows). Re-run <strong>Run Pipeline DAG</strong> to refresh stage metrics.</span>
    `;
    logAudit("DEDUPLICATE", `Removed ${result.removed} exact duplicate row(s).`, "OK");
    toast(`Removed ${result.removed} duplicate row(s). Quality score updated!`);
    refreshAll();
  }

  // ── Render: Data Quality & Profiler ────────────────────────────────────────
  function renderQuality(profile) {
    const ds = activeDataset();
    const rules = DataProfiler.runQualityRules(ds.rows, profile);
    const passed = rules.filter((r) => r.status === "PASS").length;
    const piiCount = profile.columns.filter((c) => c.isPii).length;

    $("qualityKpiGrid").innerHTML = `
      <div class="card kpi-card">
        <span class="kpi-label">Quality Score</span>
        <span class="kpi-val ${profile.qualityScore >= 90 ? "kpi-emerald" : "kpi-amber"}">${profile.qualityScore}/100</span>
        <span class="kpi-sub">Weighted null &amp; duplicate index</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">Rules Passing</span>
        <span class="kpi-val kpi-cyan">${passed}/${rules.length}</span>
        <span class="kpi-sub">Automated enterprise checks</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">Duplicate Rows</span>
        <span class="kpi-val ${profile.duplicateCount ? "kpi-amber" : "kpi-emerald"}">${profile.duplicateCount}</span>
        <span class="kpi-sub">Exact row-signature match</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">PII Columns</span>
        <span class="kpi-val">${piiCount}</span>
        <span class="kpi-sub">Auto-masked for non-admins</span>
      </div>
    `;

    $("qualityRulesGrid").innerHTML = rules
      .map((rule) => {
        const cls = rule.status.toLowerCase();
        const pillCls = rule.status === "PASS" ? "pill-ok" : rule.status === "WARN" ? "pill-warn" : "pill-bad";
        return `
          <div class="rule-card ${cls}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <strong class="small">${escapeHtml(rule.name)}</strong>
              <span class="pill ${pillCls}">${escapeHtml(rule.status)}</span>
            </div>
            <span class="tiny muted">Target: ${escapeHtml(rule.expectation)}</span>
            <span class="small mono">${escapeHtml(rule.actual)}</span>
            <span class="tiny muted">${escapeHtml(rule.detail)}</span>
          </div>`;
      })
      .join("");

    $("profilerTableWrap").innerHTML = `
      <table class="table">
        <thead>
          <tr>
            <th>Column</th>
            <th>Type</th>
            <th>Nulls</th>
            <th>Unique</th>
            <th>Cardinality</th>
            <th>Min / Max / Avg</th>
            <th>Privacy</th>
          </tr>
        </thead>
        <tbody>
          ${profile.columns
            .map((c) => {
              const bounds = c.stats
                ? `${formatNumber(c.stats.min)} / ${formatNumber(c.stats.max)} / ${formatNumber(c.stats.avg)}`
                : "—";
              const privacyBadge = c.isPii
                ? `<span class="pill pill-warn">PII</span>`
                : `<span class="pill pill-ok">Standard</span>`;
              return `
                <tr>
                  <td class="mono"><strong>${escapeHtml(c.name)}</strong></td>
                  <td><span class="pill pill-info">${escapeHtml(c.type)}</span></td>
                  <td>${c.nulls} (${c.nullPct.toFixed(1)}%)</td>
                  <td>${c.uniqueCount}</td>
                  <td>${c.cardinalityPct.toFixed(1)}%</td>
                  <td class="mono">${escapeHtml(bounds)}</td>
                  <td>${privacyBadge}</td>
                </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    `;
  }

  // ── Render: SQL Playground ─────────────────────────────────────────────────
  function buildSqlPresets(profile) {
    const numCol = profile.numericCols[0];
    const catCol = profile.categoryCols[0];
    const presets = [{ label: "All Rows (Limit 25)", sql: "SELECT * FROM dataset LIMIT 25;" }];

    if (numCol) {
      const avg = Math.round(profile.columns.find((c) => c.name === numCol)?.stats?.avg || 0);
      presets.push({ label: `Top 5 by ${numCol}`, sql: `SELECT * FROM dataset ORDER BY ${numCol} DESC LIMIT 5;` });
      presets.push({ label: `${numCol} >= ${avg}`, sql: `SELECT * FROM dataset WHERE ${numCol} >= ${avg} ORDER BY ${numCol} DESC;` });
    }
    if (catCol) {
      const sampleRow = activeDataset().rows.find((r) => r[catCol]);
      if (sampleRow) {
        presets.push({
          label: `${catCol} = ${sampleRow[catCol]}`,
          sql: `SELECT * FROM dataset WHERE ${catCol} = '${sampleRow[catCol]}';`,
        });
      }
    }
    return presets;
  }

  function renderSqlPresets(profile) {
    const presets = buildSqlPresets(profile);
    $("sqlPresets").innerHTML = presets
      .map((p, i) => `<button class="preset-btn" data-preset="${i}" type="button">${escapeHtml(p.label)}</button>`)
      .join("");
    $("sqlPresets").querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("sqlInput").value = presets[Number(btn.dataset.preset)].sql;
        runSqlQuery(true);
      });
    });
  }

  function runSqlQuery(logEvent = false) {
    const ds = activeDataset();
    const profile = getActiveProfile();
    const sql = $("sqlInput").value;
    const errBox = $("sqlError");
    errBox.classList.add("hidden");

    try {
      const t0 = performance.now();
      const rows = DataProfiler.runQuery(ds.rows, sql);
      const ms = (performance.now() - t0).toFixed(2);
      state.lastQueryRows = rows;
      $("sqlRowBadge").textContent = `${rows.length} row(s)`;
      $("sqlMeta").textContent = `Returned ${rows.length} of ${ds.rows.length} row(s) in ${ms} ms (local engine).`;
      renderDataTable($("sqlTableWrap"), rows, profile, 100);
      const snippet = sql.length > 56 ? `${sql.slice(0, 56).trim()}…` : sql;
      if (logEvent) logAudit("SQL_QUERY", `${snippet} → ${rows.length} rows`, "INFO");
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    }
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // ── Render: Governance & Lineage ───────────────────────────────────────────
  function renderGovernance(profile) {
    const ds = activeDataset();
    $("lineageGrid").innerHTML = (ds.lineage || [])
      .map(
        (step) => `
          <div class="lineage-step">
            <span class="pill pill-indigo" style="align-self:flex-start">${escapeHtml(step.stage)}</span>
            <strong class="mono small mt-12">${escapeHtml(step.table)}</strong>
            <span class="tiny muted">Owner: ${escapeHtml(step.owner)} &bull; Freshness: ${escapeHtml(step.freshness)}</span>
            <p class="tiny muted">${escapeHtml(step.desc)}</p>
          </div>`
      )
      .join("");

    $("activeRolePill").textContent = `Role: ${state.role.charAt(0).toUpperCase() + state.role.slice(1)}`;
    $("roleButtons").querySelectorAll("button").forEach((btn) => {
      const isActive = btn.dataset.role === state.role;
      btn.className = isActive ? "btn btn-primary btn-sm" : "btn btn-ghost btn-sm";
    });

    const piiCols = profile.columns.filter((c) => c.isPii).map((c) => c.name);
    $("piiSummaryText").textContent = piiCols.length
      ? state.role === "admin"
        ? `Admin mode active: showing unmasked values for ${piiCols.join(", ")}.`
        : `${ROLE_LABELS[state.role]} active: automatically redacting ${piiCols.join(", ")} in all tables and exports.`
      : "No PII columns detected in the active dataset.";

    renderAuditTable();
  }

  function renderAuditTable() {
    $("auditCountPill").textContent = `${state.auditLog.length} events`;
    if (!state.auditLog.length) {
      $("auditTableWrap").innerHTML = `<p class="muted small" style="padding:12px">No events recorded yet.</p>`;
      return;
    }
    $("auditTableWrap").innerHTML = `
      <table class="table">
        <thead>
          <tr><th>Time</th><th>Role</th><th>Action</th><th>Dataset</th><th>Detail</th></tr>
        </thead>
        <tbody>
          ${state.auditLog
            .map(
              (ev) => `
                <tr>
                  <td class="mono">${escapeHtml(ev.time)}</td>
                  <td><span class="pill pill-info">${escapeHtml(ev.role)}</span></td>
                  <td><span class="pill ${ev.severity === "OK" ? "pill-ok" : "pill-indigo"}">${escapeHtml(ev.action)}</span></td>
                  <td>${escapeHtml(ev.dataset)}</td>
                  <td>${escapeHtml(ev.detail)}</td>
                </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
  }

  // ── Custom CSV / JSON Upload ───────────────────────────────────────────────
  function handleUploadedFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "");
        let parsedRows;
        if (file.name.toLowerCase().endsWith(".json")) {
          const json = JSON.parse(text);
          parsedRows = Array.isArray(json) ? json : [json];
          if (!parsedRows.length || typeof parsedRows[0] !== "object") {
            throw new Error("JSON must contain an array of row objects.");
          }
        } else {
          parsedRows = DataProfiler.parseCsv(text);
        }

        const customId = "custom_upload";
        state.datasets[customId] = {
          id: customId,
          name: file.name,
          domain: "Local Upload",
          source: `local_file.${file.name}`,
          schedule: "On-demand",
          slaMinutes: 5,
          owner: "User Workspace",
          description: `Uploaded locally (${parsedRows.length} rows). Processed 100% inside the browser with zero network calls.`,
          piiColumns: [],
          rows: parsedRows,
          lineage: [
            { stage: "Source", table: file.name, owner: "Local Upload", freshness: "Just now", desc: "Parsed safely inside browser memory." },
            { stage: "Staging", table: "stg.local_import", owner: "DataProfiler", freshness: "Live", desc: "Automatic type inference & PII detection." },
            { stage: "Warehouse", table: "dw.active_dataset", owner: "Workspace", freshness: "Live", desc: "Interactive SQL querying & deduplication." },
            { stage: "BI Layer", table: "mart.custom_kpi", owner: "Dashboard", freshness: "Live", desc: "Dynamic KPI cards & bar charts." },
          ],
        };

        const sel = $("datasetSelect");
        if (![...sel.options].some((o) => o.value === customId)) {
          const opt = document.createElement("option");
          opt.value = customId;
          opt.textContent = `Uploaded: ${file.name}`;
          sel.appendChild(opt);
        } else {
          [...sel.options].find((o) => o.value === customId).textContent = `Uploaded: ${file.name}`;
        }

        sel.value = customId;
        state.activeDatasetId = customId;
        if (typeof SpreadsheetGrid !== "undefined") SpreadsheetGrid.resetForDataset();
        logAudit("FILE_UPLOAD", `Loaded ${parsedRows.length} rows from ${file.name} locally.`, "OK");
        toast(`Loaded ${file.name} (${parsedRows.length} rows)`);
        refreshAll(true);
      } catch (err) {
        toast(`Upload failed: ${err.message}`);
      }
    };
    reader.readAsText(file);
  }

  // ── Theme Switcher (Obsidian · Horizon · Light) ────────────────────────────
  function handleTrimStandardize() {
    if (typeof FormulaAndOps === "undefined") return;
    const ds = activeDataset();
    const res = FormulaAndOps.trimStandardize(ds.rows);
    if (!res.changed) {
      toast("Text columns are already clean — no extra whitespace found.");
      return;
    }
    ds.rows = res.rows;
    logAudit("CLEAN_TRIM", `Trimmed & standardized ${res.changed} text cell(s).`, "OK");
    toast(`Cleaned ${res.changed} text cell(s)!`);
    refreshAll();
  }

  function handleImputeNulls() {
    if (typeof FormulaAndOps === "undefined") return;
    const ds = activeDataset();
    const res = FormulaAndOps.imputeNulls(ds.rows, getActiveProfile());
    if (!res.filled) {
      toast("No missing/NULL cells found — completeness is already 100%!");
      return;
    }
    ds.rows = res.rows;
    logAudit("IMPUTE_NULLS", `Filled ${res.filled} missing cell(s) using mean / safe defaults.`, "OK");
    toast(`Filled ${res.filled} missing cell(s) — completeness updated!`);
    refreshAll();
  }

  function handleResetDemo() {
    state.datasets = cloneSampleDatasets();
    state.activeDatasetId = "ecommerce";
    $("datasetSelect").value = "ecommerce";
    if (typeof SpreadsheetGrid !== "undefined") SpreadsheetGrid.resetForDataset();
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    logAudit("DEMO_RESET", "Restored original sample datasets.", "INFO");
    toast("Restored original demo datasets.");
    refreshAll(true);
  }

  function exportSqlScriptFile(rowsInput) {
    if (typeof FormulaAndOps === "undefined") return;
    const ds = activeDataset();
    const profile = getActiveProfile();
    const masked = maskRowsForRole(rowsInput || ds.rows, profile);
    const sql = FormulaAndOps.generateSqlScript(ds.id, masked, profile);
    const filename = `${ds.id}-schema-and-data.sql`;
    downloadFile(sql, filename, "text/sql;charset=utf-8;");
    logAudit("EXPORT_SQL", `Exported DDL + ${masked.length} INSERT statement(s) as ${filename}.`, "OK");
    toast(`Downloaded ${filename}`);
  }

  // ── Command Palette (Ctrl+K) ───────────────────────────────────────────────
  function buildCommands() {
    return [
      { group: "Navigate", label: "Go to Overview Dashboard", run: () => switchView("overview") },
      { group: "Navigate", label: "Go to Interactive Data Grid (Excel-style)", run: () => switchView("grid") },
      { group: "Navigate", label: "Go to ETL Workflows & Upload", run: () => switchView("workflows") },
      { group: "Navigate", label: "Go to Data Quality & Profiler", run: () => switchView("quality") },
      { group: "Navigate", label: "Go to SQL Playground & DDL", run: () => switchView("sql") },
      { group: "Navigate", label: "Go to Governance & Lineage", run: () => switchView("governance") },
      { group: "Actions", label: "Run 5-Stage ETL Pipeline DAG", run: () => runPipelineSimulation() },
      { group: "Actions", label: "Toggle Heatmap Formatting in Data Grid", run: () => { switchView("grid"); SpreadsheetGrid.toggleHeatmap(); refreshAll(false); } },
      { group: "Actions", label: "Auto-Deduplicate Active Dataset", run: () => handleDeduplicate() },
      { group: "Actions", label: "Fill Missing / NULL Cells (Smart Impute)", run: () => handleImputeNulls() },
      { group: "Actions", label: "Download Runnable SQL Schema + INSERTs (.sql)", run: () => exportSqlScriptFile(activeDataset().rows) },
      { group: "Themes", label: "Switch Theme → Obsidian Aurora (Dark)", run: () => applyTheme("obsidian") },
      { group: "Themes", label: "Switch Theme → Horizon (Violet & Teal)", run: () => applyTheme("horizon") },
      { group: "Themes", label: "Switch Theme → Classic Light", run: () => applyTheme("light") },
      { group: "Security", label: "Switch Role → Admin (Full PII Access)", run: () => setRole("admin") },
      { group: "Security", label: "Switch Role → Analyst (PII Masked)", run: () => setRole("analyst") },
      { group: "Data", label: "Switch Sheet → E-Commerce Orders", run: () => { $("datasetSelect").value = "ecommerce"; $("datasetSelect").dispatchEvent(new Event("change")); } },
      { group: "Data", label: "Switch Sheet → SaaS Revenue & Churn", run: () => { $("datasetSelect").value = "saas"; $("datasetSelect").dispatchEvent(new Event("change")); } },
      { group: "Data", label: "Switch Sheet → IT Ops & SLA Incidents", run: () => { $("datasetSelect").value = "support"; $("datasetSelect").dispatchEvent(new Event("change")); } },
    ];
  }

  function openCmdPalette() {
    const backdrop = $("cmdPalette");
    const input = $("cmdSearchInput");
    backdrop.classList.remove("hidden");
    input.value = "";
    renderCmdList("");
    setTimeout(() => input.focus(), 10);
  }

  function closeCmdPalette() {
    $("cmdPalette").classList.add("hidden");
  }

  function renderCmdList(query) {
    const q = query.trim().toLowerCase();
    const list = buildCommands().filter(
      (c) => !q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q)
    );
    const wrap = $("cmdList");
    if (!list.length) {
      wrap.innerHTML = `<p class="muted small" style="padding:14px">No matching commands found.</p>`;
      return;
    }
    wrap.innerHTML = list
      .map(
        (c, i) =>
          `<button class="cmd-item ${i === 0 ? "selected" : ""}" data-cmd-idx="${i}" type="button"><span>${escapeHtml(c.label)}</span><span class="cmd-group">${escapeHtml(c.group)}</span></button>`
      )
      .join("");
    wrap.querySelectorAll(".cmd-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        closeCmdPalette();
        list[Number(btn.dataset.cmdIdx)].run();
      });
    });
  }

  function applyTheme(themeId) {
    if (!THEMES.includes(themeId)) return;
    state.theme = themeId;
    document.body.setAttribute("data-theme", themeId);
    document.body.classList.toggle("light", themeId === "light");
    $("themeToggle").textContent = THEME_LABELS[themeId];
    document.querySelectorAll(".swatch-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setTheme === themeId);
    });
    saveState();
  }

  // ── Render: Interactive Spreadsheet Grid ───────────────────────────────────
  function renderGrid(profile, restoreGridFocus = false) {
    const host = $("spreadsheetGridHost");
    if (!host || typeof SpreadsheetGrid === "undefined") return;
    SpreadsheetGrid.render({
      container: host,
      dataset: activeDataset(),
      profile,
      role: state.role,
      allDatasets: state.datasets,
      activeId: state.activeDatasetId,
      theme: state.theme,
      hooks: {
        isPiiColumn: (name, p) => shouldMaskColumn(name, p),
        maskValue: (val) => DataProfiler.maskValue(val),
        formatNumber,
        toast,
        logAudit,
        rerenderOnly: (focusScroller = false) => {
          renderGrid(getActiveProfile(), focusScroller);
        },
        onDataChanged: (msg) => {
          if (msg) toast(msg);
          refreshAll(false);
        },
        exportRows: (rowsToExport) => {
          const masked = maskRowsForRole(rowsToExport, getActiveProfile());
          const filename = `${activeDataset().id}-grid.csv`;
          downloadFile(DataProfiler.toCsv(masked), filename, "text/csv;charset=utf-8;");
          logAudit("EXPORT_CSV", `Exported ${masked.length} row(s) from Data Grid (${state.role}).`, "OK");
          toast(`Exported ${filename}`);
        },
        exportSql: (rowsToExport) => exportSqlScriptFile(rowsToExport),
        switchDataset: (datasetId) => {
          if (!state.datasets[datasetId]) return;
          state.activeDatasetId = datasetId;
          $("datasetSelect").value = datasetId;
          state.lastRunStats = null;
          SpreadsheetGrid.resetForDataset();
          logAudit("DATASET_SWITCH", `Switched sheet to ${activeDataset().name}.`, "INFO");
          refreshAll(true);
        },
      },
    });
    if (restoreGridFocus) {
      host.querySelector("#htScroll")?.focus();
    }
  }

  // ── Full Refresh ───────────────────────────────────────────────────────────
  function refreshAll(resetSql = false) {
    const profile = getActiveProfile();
    renderOverview(profile);
    renderGrid(profile);
    renderWorkflows(profile);
    renderQuality(profile);
    renderSqlPresets(profile);
    if (resetSql) $("sqlInput").value = "SELECT * FROM dataset LIMIT 25;";
    runSqlQuery(false);
    if ($("ddlPreview") && typeof FormulaAndOps !== "undefined") {
      $("ddlPreview").textContent = FormulaAndOps.generateCreateTable(activeDataset().id, profile);
    }
    renderGovernance(profile);
    saveState();
  }

  function setRole(newRole) {
    if (!ROLE_LABELS[newRole]) return;
    state.role = newRole;
    $("roleSelect").value = newRole;
    logAudit("ROLE_SWITCH", `Switched view access to ${ROLE_LABELS[newRole]}.`, "INFO");
    toast(`Access role: ${ROLE_LABELS[newRole]}`);
    saveState();
    refreshAll(false);
  }

  // ── Wire Events ────────────────────────────────────────────────────────────
  function init() {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    $("datasetSelect").addEventListener("change", (e) => {
      state.activeDatasetId = e.target.value;
      state.lastRunStats = null;
      if (typeof SpreadsheetGrid !== "undefined") SpreadsheetGrid.resetForDataset();
      $("pipelineSummary").innerHTML = `
        <span><strong>Status:</strong> <span class="pill pill-info">Ready</span></span>
        <span class="muted">Click <strong>Run Pipeline DAG</strong> to simulate Extract &rarr; Quality Gate &rarr; Transform &rarr; Load &rarr; Serve with live throughput &amp; latency metrics.</span>
      `;
      logAudit("DATASET_SWITCH", `Loaded ${activeDataset().name}.`, "INFO");
      refreshAll(true);
    });

    $("roleSelect").addEventListener("change", (e) => setRole(e.target.value));
    $("roleButtons").querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => setRole(btn.dataset.role));
    });

    $("themeToggle").addEventListener("click", () => {
      const idx = THEMES.indexOf(state.theme);
      applyTheme(THEMES[(idx + 1) % THEMES.length]);
    });
    document.querySelectorAll(".swatch-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.setTheme));
    });

    $("quickRunBtn").addEventListener("click", runPipelineSimulation);
    $("runPipelineBtn").addEventListener("click", runPipelineSimulation);
    $("trimBtn")?.addEventListener("click", handleTrimStandardize);
    $("imputeBtn")?.addEventListener("click", handleImputeNulls);
    $("dedupeBtn").addEventListener("click", handleDeduplicate);
    $("resetDemoBtn")?.addEventListener("click", handleResetDemo);
    $("qualityDedupeBtn").addEventListener("click", handleDeduplicate);
    $("jumpToGridBtn")?.addEventListener("click", () => switchView("grid"));
    $("jumpToSqlBtn").addEventListener("click", () => switchView("sql"));

    $("copyDdlBtn")?.addEventListener("click", async () => {
      const txt = $("ddlPreview")?.textContent || "";
      try {
        await navigator.clipboard.writeText(txt);
        toast("Copied CREATE TABLE DDL to clipboard!");
      } catch {
        toast("Select text inside the DDL box to copy.");
      }
    });
    $("exportSqlScriptBtn")?.addEventListener("click", () => exportSqlScriptFile(state.lastQueryRows.length ? state.lastQueryRows : activeDataset().rows));

    // Command Palette (Ctrl+K / Cmd+K)
    $("cmdOpenBtn")?.addEventListener("click", openCmdPalette);
    $("cmdSearchInput")?.addEventListener("input", (e) => renderCmdList(e.target.value));
    $("cmdPalette")?.addEventListener("click", (e) => {
      if (e.target === $("cmdPalette")) closeCmdPalette();
    });
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if ($("cmdPalette").classList.contains("hidden")) openCmdPalette();
        else closeCmdPalette();
      } else if (e.key === "Escape" && !$("cmdPalette").classList.contains("hidden")) {
        closeCmdPalette();
      }
    });

    $("runSqlBtn").addEventListener("click", () => runSqlQuery(true));
    $("resetSqlBtn").addEventListener("click", () => {
      $("sqlInput").value = "SELECT * FROM dataset LIMIT 25;";
      runSqlQuery(false);
    });

    $("exportCsvBtn").addEventListener("click", () => {
      const profile = getActiveProfile();
      const rows = maskRowsForRole(state.lastQueryRows, profile);
      const filename = `${activeDataset().id}-governed.csv`;
      downloadFile(DataProfiler.toCsv(rows), filename, "text/csv;charset=utf-8;");
      logAudit("EXPORT_CSV", `Exported ${rows.length} row(s) as ${filename} (${state.role}).`, "OK");
      toast(`Exported ${filename}`);
    });

    $("exportJsonBtn").addEventListener("click", () => {
      const profile = getActiveProfile();
      const rows = maskRowsForRole(state.lastQueryRows, profile);
      const filename = `${activeDataset().id}-governed.json`;
      downloadFile(JSON.stringify(rows, null, 2), filename, "application/json");
      logAudit("EXPORT_JSON", `Exported ${rows.length} row(s) as ${filename} (${state.role}).`, "OK");
      toast(`Exported ${filename}`);
    });

    // Dropzone & file input
    const dz = $("dropzone");
    const fi = $("fileInput");
    dz.addEventListener("click", () => fi.click());
    dz.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fi.click();
      }
    });
    fi.addEventListener("change", (e) => handleUploadedFile(e.target.files[0]));
    dz.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      handleUploadedFile(e.dataTransfer.files[0]);
    });

    // Sync persisted dataset/role options on load
    const sel = $("datasetSelect");
    Object.values(state.datasets).forEach((ds) => {
      if (![...sel.options].some((o) => o.value === ds.id)) {
        const opt = document.createElement("option");
        opt.value = ds.id;
        opt.textContent = `Uploaded: ${ds.name}`;
        sel.appendChild(opt);
      }
    });
    sel.value = state.activeDatasetId;
    $("roleSelect").value = state.role;
    applyTheme(state.theme);
    logAudit("SESSION_INIT", "Initialized DataFlow Studio local workspace.", "INFO");
    refreshAll(true);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
