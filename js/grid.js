/* ============================================================================
   DataFlow Studio — Handsontable-Inspired Interactive Spreadsheet Grid
   Provides Excel-style editing, safe formula evaluation (=SUM, =AVG, =F1*0.18),
   numeric heatmap conditional formatting, outlier flags, sorting, keyboard
   navigation, undo stack, row add/delete, bottom sheets bar & SQL/CSV export.
   ============================================================================ */

const SpreadsheetGrid = (function () {
  "use strict";

  const state = {
    row: 0,
    col: 0,
    editing: false,
    search: "",
    sortCol: null,
    sortDir: "asc",
    heatmap: false,
    editedKeys: new Set(),
    undoStack: [],
    lastVisibleRows: [],
  };

  function colLetter(index) {
    let n = index;
    let label = "";
    do {
      label = String.fromCharCode(65 + (n % 26)) + label;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return label;
  }

  function escapeHtml(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function coerceValue(raw, referenceColMeta) {
    const trimmed = String(raw ?? "").trim();
    if (trimmed === "") return "";
    // Preserve formulas starting with "=" verbatim so the engine evaluates them live.
    if (trimmed.startsWith("=")) return trimmed;
    if (referenceColMeta && referenceColMeta.type === "number" && !isNaN(Number(trimmed))) {
      return Number(trimmed);
    }
    if (!isNaN(Number(trimmed)) && !/^0\d+$/.test(trimmed) && trimmed.length < 15) {
      return Number(trimmed);
    }
    return trimmed;
  }

  function resetForDataset() {
    state.row = 0;
    state.col = 0;
    state.editing = false;
    state.sortCol = null;
    state.sortDir = "asc";
    state.editedKeys.clear();
    state.undoStack = [];
  }

  function toggleHeatmap() {
    state.heatmap = !state.heatmap;
    return state.heatmap;
  }

  function getFilteredRows(dataset) {
    const indexed = dataset.rows.map((row, origIndex) => ({ row, origIndex }));
    const query = state.search.trim().toLowerCase();
    let list = query
      ? indexed.filter(({ row }) =>
          Object.values(row).some((v) => String(v ?? "").toLowerCase().includes(query))
        )
      : indexed;

    if (state.sortCol) {
      const col = state.sortCol;
      const mult = state.sortDir === "desc" ? -1 : 1;
      list = [...list].sort((a, b) => {
        const av = a.row[col];
        const bv = b.row[col];
        const an = Number(av);
        const bn = Number(bv);
        const bothNum = av !== "" && bv !== "" && !isNaN(an) && !isNaN(bn);
        const cmp = bothNum ? an - bn : String(av ?? "").localeCompare(String(bv ?? ""));
        return cmp * mult;
      });
    }
    return list;
  }

  function heatmapStyle(numVal, stats, isLight) {
    if (!stats || stats.max === stats.min || isNaN(numVal)) return "";
    const ratio = Math.max(0, Math.min(1, (numVal - stats.min) / (stats.max - stats.min)));
    if (isLight) {
      const alpha = (0.08 + ratio * 0.24).toFixed(2);
      return ratio > 0.72
        ? `background:rgba(16,185,129,${alpha});`
        : `background:rgba(79,70,229,${alpha});`;
    }
    const alpha = (0.08 + ratio * 0.28).toFixed(2);
    return ratio > 0.72
      ? `background:rgba(16,185,129,${alpha});`
      : ratio > 0.35
      ? `background:rgba(34,211,238,${alpha});`
      : `background:rgba(99,102,241,${alpha});`;
  }

  function render({ container, dataset, profile, role, allDatasets, activeId, theme, hooks }) {
    const rows = dataset.rows;
    const headers = rows.length ? Object.keys(rows[0]) : [];
    const visible = getFilteredRows(dataset);
    state.lastVisibleRows = visible;
    const isLight = theme === "light";

    if (state.row >= visible.length) state.row = Math.max(0, visible.length - 1);
    if (state.col >= headers.length) state.col = Math.max(0, headers.length - 1);

    const activeEntry = visible[state.row] || null;
    const activeColName = headers[state.col] || "";
    const activeIsMasked = role !== "admin" && hooks.isPiiColumn(activeColName, profile);
    const activeRawVal =
      activeEntry && activeColName ? activeEntry.row[activeColName] ?? "" : "";
    const activeRef = headers.length ? `${colLetter(state.col)}${state.row + 1}` : "—";

    const formulaValue = activeIsMasked ? hooks.maskValue(activeRawVal) : String(activeRawVal);
    const evaluatedPreview =
      !activeIsMasked && typeof activeRawVal === "string" && activeRawVal.startsWith("=") && typeof FormulaAndOps !== "undefined"
        ? ` = ${FormulaAndOps.evaluate(activeRawVal, rows, headers)}`
        : "";

    const theadHtml = headers.length
      ? `<thead><tr>
          <th class="ht-gutter" aria-label="Row number">
            <span class="ht-col-letter">&nbsp;</span>
            <div class="ht-col-title" style="justify-content:center">#</div>
          </th>
          ${headers
            .map((h, ci) => {
              const isSorted = state.sortCol === h;
              const arrow = isSorted ? (state.sortDir === "asc" ? "▲" : "▼") : "↕";
              const isMasked = role !== "admin" && hooks.isPiiColumn(h, profile);
              const piiTag = isMasked
                ? `<span class="pill pill-warn" style="font-size:0.58rem;padding:1px 5px">PII</span>`
                : "";
              return `<th data-sort-col="${escapeHtml(h)}" title="Click to sort by ${escapeHtml(h)}">
                <span class="ht-col-letter">${colLetter(ci)}</span>
                <div class="ht-col-title">
                  <span>${escapeHtml(h)} ${piiTag}</span>
                  <span class="ht-sort-arrow" style="opacity:${isSorted ? 1 : 0.35}">${arrow}</span>
                </div>
              </th>`;
            })
            .join("")}
        </tr></thead>`
      : "";

    const tbodyHtml = visible.length
      ? `<tbody>${visible
          .map(({ row, origIndex }, vi) => {
            const isRowSelected = vi === state.row;
            const cells = headers
              .map((h, ci) => {
                const isActive = isRowSelected && ci === state.col;
                const isMasked = role !== "admin" && hooks.isPiiColumn(h, profile);
                const colMeta = profile.columns.find((c) => c.name === h);
                const isNum = colMeta && colMeta.type === "number";
                const rawVal = row[h];
                const isFormula = typeof rawVal === "string" && rawVal.startsWith("=") && typeof FormulaAndOps !== "undefined";
                const displayVal = isFormula ? FormulaAndOps.evaluate(rawVal, rows, headers) : rawVal;
                const isEmpty = displayVal === null || displayVal === undefined || String(displayVal).trim() === "";
                const editKey = `${origIndex}:${h}`;
                const wasEdited = state.editedKeys.has(editKey);

                let contentHtml;
                let inlineStyle = "";
                let extraClass = "";

                if (isEmpty) {
                  contentHtml = `<span class="pill pill-bad" style="font-size:0.62rem">NULL</span>`;
                } else if (isMasked) {
                  contentHtml = escapeHtml(hooks.maskValue(displayVal));
                } else if (/^(status|severity|sla_met)$/i.test(h)) {
                  const v = String(displayVal).toLowerCase();
                  let cls = "pill-info";
                  if (/(delivered|active|resolved|yes)/.test(v)) cls = "pill-ok";
                  else if (/(delayed|at-risk|returned|escalated|critical|no|churned)/.test(v)) cls = "pill-bad";
                  else if (/(shipped|high|medium|open)/.test(v)) cls = "pill-warn";
                  contentHtml = `<span class="pill ${cls}">${escapeHtml(displayVal)}</span>`;
                } else if (isFormula) {
                  contentHtml = `<span class="ht-formula-badge">fx</span>${escapeHtml(displayVal)}`;
                } else {
                  contentHtml = escapeHtml(displayVal);
                }

                if (state.heatmap && isNum && !isEmpty && !isMasked) {
                  const num = Number(displayVal);
                  inlineStyle = heatmapStyle(num, colMeta.stats, isLight);
                  if (colMeta.stats && Math.abs(num - colMeta.stats.avg) > (colMeta.stats.max - colMeta.stats.min) * 0.62) {
                    extraClass = " ht-outlier";
                  }
                }

                const classes = ["ht-cell"];
                if (isNum) classes.push("ht-cell-num");
                if (isActive) classes.push("ht-cell-active");
                if (wasEdited) classes.push("ht-cell-edited");

                const titleAttr = isFormula ? ` title="Formula: ${escapeHtml(rawVal)}"` : "";
                return `<td class="${classes.join(" ")}${extraClass}" style="${inlineStyle}" data-vi="${vi}" data-ci="${ci}" data-orig="${origIndex}" data-col="${escapeHtml(h)}"${titleAttr}>${contentHtml}</td>`;
              })
              .join("");

            return `<tr class="${isRowSelected ? "ht-row-selected" : ""}">
              <td class="ht-gutter">${vi + 1}</td>
              ${cells}
            </tr>`;
          })
          .join("")}</tbody>`
      : `<tbody><tr><td colspan="${Math.max(1, headers.length + 1)}" style="padding:20px;text-align:center" class="muted">No matching rows found. Clear your search filter or add a new row.</td></tr></tbody>`;

    // Live numeric summary for currently selected column
    let colSummaryHtml = "";
    const activeColMeta = profile.columns.find((c) => c.name === activeColName);
    if (activeColMeta && activeColMeta.stats) {
      colSummaryHtml = `
        <span>Sum: <strong>${hooks.formatNumber(activeColMeta.stats.sum)}</strong></span>
        <span>Avg: <strong>${hooks.formatNumber(activeColMeta.stats.avg)}</strong></span>
        <span>Min/Max: <strong>${hooks.formatNumber(activeColMeta.stats.min)} / ${hooks.formatNumber(activeColMeta.stats.max)}</strong></span>`;
    } else if (activeColName) {
      colSummaryHtml = `<span>Unique: <strong>${activeColMeta ? activeColMeta.uniqueCount : "—"}</strong></span>`;
    }

    const sheetTabsHtml = Object.values(allDatasets)
      .map(
        (ds) =>
          `<button class="sheet-tab ${ds.id === activeId ? "active" : ""}" data-sheet-id="${escapeHtml(ds.id)}" type="button">${escapeHtml(ds.name.split(" ")[0])} (${ds.rows.length})</button>`
      )
      .join("");

    container.innerHTML = `
      <div class="grid-toolbar">
        <div class="grid-toolbar-group">
          <input type="search" id="htSearchInput" class="grid-search" placeholder="Filter all columns..." value="${escapeHtml(state.search)}" aria-label="Filter grid rows" />
          <span class="pill pill-info">${visible.length} / ${rows.length} rows</span>
          ${state.editedKeys.size ? `<span class="pill pill-ok">${state.editedKeys.size} edit(s)</span>` : ""}
        </div>
        <div class="grid-toolbar-group">
          <button id="htHeatmapBtn" class="btn btn-ghost btn-sm ${state.heatmap ? "ht-toggle-active" : ""}" type="button" title="Toggle conditional formatting heatmap on numeric columns">Heatmap ${state.heatmap ? "ON" : "OFF"}</button>
          <button id="htUndoBtn" class="btn btn-ghost btn-sm" type="button" ${state.undoStack.length ? "" : "disabled"}>Undo</button>
          <button id="htAddRowBtn" class="btn btn-emerald btn-sm" type="button">+ Add Row</button>
          <button id="htDeleteRowBtn" class="btn btn-rose btn-sm" type="button" ${activeEntry ? "" : "disabled"}>Delete</button>
          <button id="htExportSqlBtn" class="btn btn-ghost btn-sm" type="button" title="Download runnable CREATE TABLE + INSERT SQL script">SQL Script</button>
          <button id="htExportCsvBtn" class="btn btn-primary btn-sm" type="button">Export CSV</button>
        </div>
      </div>

      <div class="formula-bar">
        <span class="cell-ref mono" id="htCellRef">${escapeHtml(activeRef)}</span>
        <span class="fx-badge">fx</span>
        <input id="htFormulaInput" class="formula-input mono" type="text" value="${escapeHtml(formulaValue)}"
          ${activeIsMasked || !activeEntry ? "disabled" : ""}
          title="${activeIsMasked ? "Switch role to Admin to edit PII columns" : "Try values or formulas: =SUM(F1:F5), =AVG(F1:F10), =F1*1.18, =UPPER(C1)"}"
          aria-label="Active cell value or formula editor" />
        <span class="tiny muted">${activeIsMasked ? "Masked (Admin)" : evaluatedPreview ? `Result:${escapeHtml(evaluatedPreview)}` : "Try =SUM(F1:F5) or =F1*1.18"}</span>
      </div>

      <div class="ht-scroll" id="htScroll" tabindex="0" aria-label="Interactive spreadsheet data grid">
        <table class="ht-table">${theadHtml}${tbodyHtml}</table>
      </div>

      <div class="ht-footer">
        <div class="sheet-tabs" role="tablist" aria-label="Dataset sheets">
          ${sheetTabsHtml}
        </div>
        <div class="ht-stats">
          <span>Cell: <strong>${escapeHtml(activeRef)}</strong></span>
          <span>Column: <strong>${escapeHtml(activeColName || "—")}</strong></span>
          ${colSummaryHtml}
        </div>
      </div>
    `;

    // ── Bind Events ──────────────────────────────────────────────────────────
    const commitEdit = (origIndex, colName, newRawValue) => {
      if (role !== "admin" && hooks.isPiiColumn(colName, profile)) {
        hooks.toast("Switch to Admin role to edit PII fields.");
        return;
      }
      const prevVal = dataset.rows[origIndex][colName];
      const colMeta = profile.columns.find((c) => c.name === colName);
      const nextVal = coerceValue(newRawValue, colMeta);
      if (prevVal === nextVal) {
        state.editing = false;
        hooks.rerenderOnly();
        return;
      }
      state.undoStack.push({ origIndex, colName, prevVal });
      if (state.undoStack.length > 50) state.undoStack.shift();
      dataset.rows[origIndex][colName] = nextVal;
      state.editedKeys.add(`${origIndex}:${colName}`);
      state.editing = false;
      hooks.logAudit("CELL_EDIT", `Row ${origIndex + 1} [${colName}]: "${prevVal}" → "${nextVal}"`, "OK");
      hooks.onDataChanged(`Updated ${colName} (Row ${origIndex + 1})`);
    };

    const startInlineEdit = (td) => {
      if (!td) return;
      const origIndex = Number(td.dataset.orig);
      const colName = td.dataset.col;
      if (role !== "admin" && hooks.isPiiColumn(colName, profile)) {
        hooks.toast("Protected PII cell — switch to Admin to edit.");
        return;
      }
      state.editing = true;
      const currentVal = dataset.rows[origIndex][colName] ?? "";
      td.innerHTML = `<input class="ht-inline-input mono" type="text" value="${escapeHtml(currentVal)}" />`;
      const input = td.querySelector("input");
      input.focus();
      input.select();

      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        if (save) commitEdit(origIndex, colName, input.value);
        else {
          state.editing = false;
          hooks.rerenderOnly();
        }
      };

      input.addEventListener("blur", () => finish(true));
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          finish(true);
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          finish(false);
        }
      });
    };

    container.querySelectorAll(".ht-cell").forEach((td) => {
      td.addEventListener("click", () => {
        state.row = Number(td.dataset.vi);
        state.col = Number(td.dataset.ci);
        hooks.rerenderOnly();
      });
      td.addEventListener("dblclick", () => {
        state.row = Number(td.dataset.vi);
        state.col = Number(td.dataset.ci);
        startInlineEdit(td);
      });
    });

    container.querySelectorAll("th[data-sort-col]").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.dataset.sortCol;
        if (state.sortCol === col) {
          state.sortDir = state.sortDir === "asc" ? "desc" : "asc";
        } else {
          state.sortCol = col;
          state.sortDir = "asc";
        }
        hooks.rerenderOnly();
      });
    });

    const scroller = container.querySelector("#htScroll");
    scroller.addEventListener("keydown", (ev) => {
      if (state.editing) return;
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        state.row = Math.min(visible.length - 1, state.row + 1);
        hooks.rerenderOnly(true);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        state.row = Math.max(0, state.row - 1);
        hooks.rerenderOnly(true);
      } else if (ev.key === "ArrowRight" || (ev.key === "Tab" && !ev.shiftKey)) {
        ev.preventDefault();
        state.col = Math.min(headers.length - 1, state.col + 1);
        hooks.rerenderOnly(true);
      } else if (ev.key === "ArrowLeft" || (ev.key === "Tab" && ev.shiftKey)) {
        ev.preventDefault();
        state.col = Math.max(0, state.col - 1);
        hooks.rerenderOnly(true);
      } else if (ev.key === "Enter" || ev.key === "F2") {
        ev.preventDefault();
        const activeTd = container.querySelector(`.ht-cell[data-vi="${state.row}"][data-ci="${state.col}"]`);
        startInlineEdit(activeTd);
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && state.undoStack.length) {
        ev.preventDefault();
        container.querySelector("#htUndoBtn")?.click();
      }
    });

    container.querySelector("#htFormulaInput")?.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && activeEntry) {
        ev.preventDefault();
        commitEdit(activeEntry.origIndex, activeColName, ev.target.value);
      }
    });

    const searchInput = container.querySelector("#htSearchInput");
    searchInput.addEventListener("input", () => {
      const pos = searchInput.selectionStart;
      state.search = searchInput.value;
      state.row = 0;
      hooks.rerenderOnly();
      const refreshed = container.querySelector("#htSearchInput");
      if (refreshed) {
        refreshed.focus();
        refreshed.setSelectionRange(pos, pos);
      }
    });

    container.querySelector("#htHeatmapBtn")?.addEventListener("click", () => {
      state.heatmap = !state.heatmap;
      hooks.toast(state.heatmap ? "Heatmap conditional formatting ON" : "Heatmap OFF");
      hooks.rerenderOnly();
    });

    container.querySelector("#htUndoBtn")?.addEventListener("click", () => {
      const last = state.undoStack.pop();
      if (!last) return;
      dataset.rows[last.origIndex][last.colName] = last.prevVal;
      state.editedKeys.delete(`${last.origIndex}:${last.colName}`);
      hooks.logAudit("UNDO_EDIT", `Restored Row ${last.origIndex + 1} [${last.colName}] → "${last.prevVal}"`, "INFO");
      hooks.onDataChanged("Undid last cell edit");
    });

    container.querySelector("#htAddRowBtn")?.addEventListener("click", () => {
      const blank = {};
      headers.forEach((h, i) => {
        if (i === 0) blank[h] = `NEW-${dataset.rows.length + 1}`;
        else {
          const meta = profile.columns.find((c) => c.name === h);
          blank[h] = meta && meta.type === "number" ? 0 : "";
        }
      });
      dataset.rows.push(blank);
      state.search = "";
      state.row = dataset.rows.length - 1;
      state.col = 0;
      hooks.logAudit("ROW_ADD", `Inserted blank row #${dataset.rows.length} into grid.`, "OK");
      hooks.onDataChanged(`Added Row #${dataset.rows.length} — double-click to fill or type a formula!`);
    });

    container.querySelector("#htDeleteRowBtn")?.addEventListener("click", () => {
      if (!activeEntry) return;
      const idx = activeEntry.origIndex;
      dataset.rows.splice(idx, 1);
      state.editedKeys.clear();
      state.undoStack = [];
      hooks.logAudit("ROW_DELETE", `Deleted row #${idx + 1} from grid.`, "INFO");
      hooks.onDataChanged(`Deleted Row #${idx + 1}`);
    });

    container.querySelector("#htExportCsvBtn")?.addEventListener("click", () => {
      hooks.exportRows(visible.map((v) => v.row));
    });

    container.querySelector("#htExportSqlBtn")?.addEventListener("click", () => {
      hooks.exportSql(visible.map((v) => v.row));
    });

    container.querySelectorAll(".sheet-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        hooks.switchDataset(btn.dataset.sheetId);
      });
    });
  }

  return { render, resetForDataset, toggleHeatmap };
})();
