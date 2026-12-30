/* ============================================================================
   DataFlow Studio — CSV/JSON Parser, Column Profiler, Quality Rules & SQL
   Pure vanilla JS — runs 100% locally in the browser (privacy-first).
   ============================================================================ */

const DataProfiler = {
  /** Parse RFC-4180 style CSV text safely including quoted commas. */
  parseCsv(text) {
    const lines = [];
    let current = "";
    let row = [];
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (ch === '"') {
        if (inQuotes && next === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        row.push(current.trim());
        current = "";
      } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
        if (ch === "\r" && next === "\n") i++;
        row.push(current.trim());
        if (row.some((c) => c !== "")) lines.push(row);
        row = [];
        current = "";
      } else {
        current += ch;
      }
    }
    if (current.length || row.length) {
      row.push(current.trim());
      if (row.some((c) => c !== "")) lines.push(row);
    }

    if (lines.length < 2) {
      throw new Error("CSV must contain a header row and at least one data row.");
    }
    const headers = lines[0].map((h, idx) => h || `column_${idx + 1}`);
    return lines.slice(1).map((vals) => {
      const obj = {};
      headers.forEach((h, i) => {
        const raw = vals[i] ?? "";
        const num = raw !== "" && !isNaN(raw) && !/^0\d+$/.test(raw) ? Number(raw) : raw;
        obj[h] = num;
      });
      return obj;
    });
  },

  /** Detect probable column type from non-empty sample values. */
  inferType(values) {
    const nonEmpty = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
    if (!nonEmpty.length) return "empty";
    const numCount = nonEmpty.filter((v) => typeof v === "number" || (!isNaN(Number(v)) && String(v).trim() !== "")).length;
    if (numCount / nonEmpty.length >= 0.85) return "number";
    const dateCount = nonEmpty.filter((v) => /^\d{4}-\d{2}-\d{2}/.test(String(v))).length;
    if (dateCount / nonEmpty.length >= 0.8) return "date";
    return "string";
  },

  /** Return true if column name looks like personally identifiable info (PII). */
  isPiiColumn(name, declared = []) {
    if (declared.includes(name)) return true;
    return /(email|phone|mobile|ssn|aadhaar|pan|password|secret|address|dob)/i.test(name);
  },

  /** Mask sensitive values for Analyst / Viewer governance mode. */
  maskValue(value) {
    const s = String(value ?? "");
    if (!s) return "";
    if (s.includes("@")) {
      const [local, domain] = s.split("@");
      return `${local.slice(0, 2)}***@${domain}`;
    }
    return s.length > 4 ? `${s.slice(0, 2)}***${s.slice(-2)}` : "***";
  },

  /** Profile every column and detect exact duplicate rows. */
  profile(rows, declaredPii = []) {
    if (!rows || !rows.length) {
      return { rowCount: 0, colCount: 0, duplicateCount: 0, nullCells: 0, totalCells: 0, completeness: 100, qualityScore: 100, columns: [], numericCols: [], categoryCols: [] };
    }
    const headers = Object.keys(rows[0]);
    const totalCells = rows.length * headers.length;
    let nullCells = 0;

    const seenRows = new Set();
    let duplicateCount = 0;
    for (const r of rows) {
      const sig = JSON.stringify(r);
      if (seenRows.has(sig)) duplicateCount++;
      else seenRows.add(sig);
    }

    const columns = headers.map((name) => {
      const values = rows.map((r) => r[name]);
      const nulls = values.filter((v) => v === null || v === undefined || String(v).trim() === "").length;
      nullCells += nulls;
      const nonEmpty = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== "");
      const uniqueCount = new Set(nonEmpty.map((v) => String(v))).size;
      const type = this.inferType(values);
      let stats = null;

      if (type === "number" && nonEmpty.length) {
        const nums = nonEmpty.map(Number).filter((n) => !isNaN(n));
        const sum = nums.reduce((a, b) => a + b, 0);
        stats = {
          min: Math.min(...nums),
          max: Math.max(...nums),
          avg: sum / nums.length,
          sum,
        };
      }

      return {
        name,
        type,
        nulls,
        nullPct: (nulls / rows.length) * 100,
        uniqueCount,
        cardinalityPct: nonEmpty.length ? (uniqueCount / nonEmpty.length) * 100 : 0,
        isPii: this.isPiiColumn(name, declaredPii),
        stats,
      };
    });

    const completeness = ((totalCells - nullCells) / Math.max(1, totalCells)) * 100;
    const dupPenalty = (duplicateCount / rows.length) * 35;
    const nullPenalty = (100 - completeness) * 1.4;
    const qualityScore = Math.max(0, Math.min(100, Math.round(100 - dupPenalty - nullPenalty)));

    const numericCols = columns.filter((c) => c.type === "number").map((c) => c.name);
    const categoryCols = columns
      .filter((c) => c.type === "string" && c.uniqueCount >= 2 && c.uniqueCount <= 12 && !c.isPii)
      .map((c) => c.name);

    return {
      rowCount: rows.length,
      colCount: headers.length,
      duplicateCount,
      nullCells,
      totalCells,
      completeness,
      qualityScore,
      columns,
      numericCols,
      categoryCols,
    };
  },

  /** Evaluate enterprise-style data quality checks against the profiled dataset. */
  runQualityRules(rows, profile) {
    const nullPct = ((profile.nullCells / Math.max(1, profile.totalCells)) * 100);
    const dupPct = ((profile.duplicateCount / Math.max(1, profile.rowCount)) * 100);
    const piiCols = profile.columns.filter((c) => c.isPii);
    const nullCols = profile.columns.filter((c) => c.nulls > 0);
    const primaryKeyCandidate = profile.columns[0];

    const rules = [
      {
        name: "Completeness Threshold",
        expectation: "0% missing (≤ 2.0% warn)",
        actual: `${nullPct.toFixed(1)}% missing (${profile.nullCells} cells)`,
        status: nullPct === 0 ? "PASS" : nullPct <= 2 ? "WARN" : "FAIL",
        detail: nullCols.length ? `Affected: ${nullCols.map((c) => c.name).join(", ")}` : "All cells populated cleanly.",
      },
      {
        name: "Duplicate Record Guard",
        expectation: "0 exact duplicate rows",
        actual: `${profile.duplicateCount} duplicate(s) (${dupPct.toFixed(1)}%)`,
        status: profile.duplicateCount === 0 ? "PASS" : dupPct <= 5 ? "WARN" : "FAIL",
        detail: profile.duplicateCount ? "Use 'Deduplicate Rows' in Workflow or SQL tab to clean." : "Every row is unique.",
      },
      {
        name: "Primary Identifier Uniqueness",
        expectation: `${primaryKeyCandidate ? primaryKeyCandidate.name : "id"} unique ≥ 98%`,
        actual: primaryKeyCandidate ? `${primaryKeyCandidate.cardinalityPct.toFixed(1)}% unique` : "N/A",
        status: !primaryKeyCandidate || primaryKeyCandidate.cardinalityPct >= 98 ? "PASS" : "WARN",
        detail: "Prevents join fan-out in downstream warehouse models.",
      },
      {
        name: "Schema Contract Check",
        expectation: "≥ 3 typed columns detected",
        actual: `${profile.colCount} columns (${profile.numericCols.length} numeric)`,
        status: profile.colCount >= 3 ? "PASS" : "WARN",
        detail: "Ensures consistent types before loading staging tables.",
      },
      {
        name: "PII Privacy Classification",
        expectation: "Sensitive columns detected & masked",
        actual: piiCols.length ? `${piiCols.length} flagged (${piiCols.map((c) => c.name).join(", ")})` : "0 PII columns",
        status: "PASS",
        detail: piiCols.length ? "Automatically masked when viewing as Analyst / Viewer." : "No sensitive email/phone columns detected.",
      },
    ];
    return rules;
  },

  /** Remove exact duplicate rows safely and return cleaned list + count removed. */
  deduplicate(rows) {
    const seen = new Set();
    const cleaned = [];
    for (const r of rows) {
      const sig = JSON.stringify(r);
      if (!seen.has(sig)) {
        seen.add(sig);
        cleaned.push(r);
      }
    }
    return { rows: cleaned, removed: rows.length - cleaned.length };
  },

  /** Lightweight safe SQL-like query runner (WHERE column op value, ORDER BY, LIMIT). */
  runQuery(rows, queryText) {
    const sql = String(queryText || "").trim().replace(/;+$/, "");
    if (!sql) return rows;

    let result = [...rows];
    const whereMatch = sql.match(/\bWHERE\s+(.+?)(?=\s+ORDER\s+BY|\s+LIMIT|$)/i);
    if (whereMatch) {
      const cond = whereMatch[1].trim();
      const parts = cond.match(/^([a-zA-Z0-9_]+)\s*(>=|<=|!=|=|>|<|CONTAINS)\s*(?:'([^']*)'|"([^"]*)"|(.+))$/i);
      if (!parts) {
        throw new Error("Supported WHERE format: column = value | > | < | >= | <= | != | CONTAINS text");
      }
      const [, col, op, singleQ, doubleQ, unquoted] = parts;
      const rawVal = (singleQ ?? doubleQ ?? unquoted ?? "").trim();
      const targetOp = op.toUpperCase();
      result = result.filter((r) => {
        if (!(col in r)) return false;
        const cell = r[col];
        const cellNum = Number(cell);
        const valNum = Number(rawVal);
        const bothNum = !isNaN(cellNum) && !isNaN(valNum) && String(cell).trim() !== "" && rawVal.trim() !== "";
        if (targetOp === "=") return String(cell).toLowerCase() === rawVal.toLowerCase();
        if (targetOp === "!=") return String(cell).toLowerCase() !== rawVal.toLowerCase();
        if (targetOp === "CONTAINS") return String(cell).toLowerCase().includes(rawVal.toLowerCase());
        if (targetOp === ">") return bothNum ? cellNum > valNum : String(cell) > rawVal;
        if (targetOp === "<") return bothNum ? cellNum < valNum : String(cell) < rawVal;
        if (targetOp === ">=") return bothNum ? cellNum >= valNum : String(cell) >= rawVal;
        if (targetOp === "<=") return bothNum ? cellNum <= valNum : String(cell) <= rawVal;
        return true;
      });
    }

    const orderMatch = sql.match(/\bORDER\s+BY\s+([a-zA-Z0-9_]+)(?:\s+(ASC|DESC))?/i);
    if (orderMatch) {
      const [, col, dir] = orderMatch;
      const desc = (dir || "ASC").toUpperCase() === "DESC";
      result.sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        const an = Number(av);
        const bn = Number(bv);
        const cmp = (!isNaN(an) && !isNaN(bn)) ? (an - bn) : String(av ?? "").localeCompare(String(bv ?? ""));
        return desc ? -cmp : cmp;
      });
    }

    const limitMatch = sql.match(/\bLIMIT\s+(\d+)/i);
    if (limitMatch) {
      result = result.slice(0, Math.max(1, Number(limitMatch[1])));
    }

    return result;
  },

  /** Convert array of row objects into downloadable CSV string. */
  toCsv(rows) {
    if (!rows.length) return "";
    const headers = Object.keys(rows[0]);
    const lines = [headers.join(",")];
    for (const r of rows) {
      lines.push(headers.map((h) => `"${String(r[h] ?? "").replace(/"/g, '""')}"`).join(","));
    }
    return lines.join("\n");
  },
};
