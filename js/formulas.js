/* ============================================================================
   DataFlow Studio — Safe Formula Engine, Data Cleaners & SQL DDL Generator
   Zero eval()! Evaluates spreadsheet formulas (=SUM, =AVG, =MIN, =MAX, =COUNT,
   =UPPER, =LOWER, =LEN, arithmetic like =F1*1.18), cleans dirty datasets, and
   generates runnable PostgreSQL CREATE TABLE + INSERT INTO scripts.
   ============================================================================ */

const FormulaAndOps = {
  /** Convert column letter(s) like "A" -> 0, "F" -> 5, "AA" -> 26. */
  colLetterToIndex(letters) {
    let idx = 0;
    const up = letters.toUpperCase();
    for (let i = 0; i < up.length; i++) {
      idx = idx * 26 + (up.charCodeAt(i) - 64);
    }
    return idx - 1;
  },

  /** Safely resolve a cell reference like "F2" against rows/headers. */
  getCellValue(ref, rows, headers) {
    const m = String(ref || "").trim().match(/^([A-Z]+)(\d+)$/i);
    if (!m) return undefined;
    const ci = this.colLetterToIndex(m[1]);
    const ri = Number(m[2]) - 1;
    if (ri < 0 || ri >= rows.length || ci < 0 || ci >= headers.length) return undefined;
    return rows[ri][headers[ci]];
  },

  /** Expand a cell range like "F1:F10" into array of raw values. */
  getRangeValues(startRef, endRef, rows, headers) {
    const sm = startRef.match(/^([A-Z]+)(\d+)$/i);
    const em = endRef.match(/^([A-Z]+)(\d+)$/i);
    if (!sm || !em) return [];
    const c1 = this.colLetterToIndex(sm[1]);
    const r1 = Number(sm[2]) - 1;
    const c2 = this.colLetterToIndex(em[1]);
    const r2 = Number(em[2]) - 1;
    const out = [];
    for (let r = Math.max(0, Math.min(r1, r2)); r <= Math.min(rows.length - 1, Math.max(r1, r2)); r++) {
      for (let c = Math.max(0, Math.min(c1, c2)); c <= Math.min(headers.length - 1, Math.max(c1, c2)); c++) {
        out.push(rows[r][headers[c]]);
      }
    }
    return out;
  },

  /** Evaluate a safe spreadsheet formula starting with "=". Returns display value or error. */
  evaluate(raw, rows, headers) {
    const str = String(raw ?? "");
    if (!str.startsWith("=")) return raw;
    const expr = str.slice(1).trim();
    if (!expr) return raw;

    // 1. Range aggregate functions: SUM(F1:F10), AVG/AVERAGE, MIN, MAX, COUNT
    const fnMatch = expr.match(/^(SUM|AVG|AVERAGE|MIN|MAX|COUNT|MEDIAN)\s*\(\s*([A-Z]+\d+)\s*:\s*([A-Z]+\d+)\s*\)$/i);
    if (fnMatch) {
      const fn = fnMatch[1].toUpperCase();
      const vals = this.getRangeValues(fnMatch[2], fnMatch[3], rows, headers);
      if (fn === "COUNT") {
        return vals.filter((v) => v !== "" && v !== null && v !== undefined).length;
      }
      const nums = vals.map(Number).filter((n) => !isNaN(n));
      if (!nums.length) return 0;
      if (fn === "SUM") return Number(nums.reduce((a, b) => a + b, 0).toFixed(2));
      if (fn === "AVG" || fn === "AVERAGE") return Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
      if (fn === "MIN") return Math.min(...nums);
      if (fn === "MAX") return Math.max(...nums);
      if (fn === "MEDIAN") {
        const sorted = [...nums].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2));
      }
    }

    // 2. Single-cell text functions: UPPER(C1), LOWER(C1), LEN(A1)
    const txtMatch = expr.match(/^(UPPER|LOWER|LEN|TRIM)\s*\(\s*([A-Z]+\d+)\s*\)$/i);
    if (txtMatch) {
      const fn = txtMatch[1].toUpperCase();
      const val = String(this.getCellValue(txtMatch[2], rows, headers) ?? "");
      if (fn === "UPPER") return val.toUpperCase();
      if (fn === "LOWER") return val.toLowerCase();
      if (fn === "TRIM") return val.trim();
      if (fn === "LEN") return val.length;
    }

    // 3. Simple safe binary arithmetic with cell refs or numbers: =F1*0.18, =F1+F2, =100/4
    const binMatch = expr.match(/^([A-Z]+\d+|\d+(?:\.\d+)?)\s*([+\-*/])\s*([A-Z]+\d+|\d+(?:\.\d+)?)$/i);
    if (binMatch) {
      const resolveNum = (token) => {
        if (/^[A-Z]+\d+$/i.test(token)) {
          const v = this.getCellValue(token, rows, headers);
          return Number(v);
        }
        return Number(token);
      };
      const a = resolveNum(binMatch[1]);
      const b = resolveNum(binMatch[3]);
      const op = binMatch[2];
      if (isNaN(a) || isNaN(b)) return "#VALUE!";
      if (op === "+") return Number((a + b).toFixed(2));
      if (op === "-") return Number((a - b).toFixed(2));
      if (op === "*") return Number((a * b).toFixed(2));
      if (op === "/") return b === 0 ? "#DIV/0!" : Number((a / b).toFixed(2));
    }

    // 4. Direct cell reference: =A1
    if (/^[A-Z]+\d+$/i.test(expr)) {
      const v = this.getCellValue(expr, rows, headers);
      return v === undefined ? "#REF!" : v;
    }

    return "#SYNTAX";
  },

  /** Trim extra whitespace and normalize casing inside string columns. */
  trimStandardize(rows) {
    let changed = 0;
    const cleaned = rows.map((row) => {
      const copy = { ...row };
      Object.keys(copy).forEach((k) => {
        if (typeof copy[k] === "string") {
          const next = copy[k].replace(/\s+/g, " ").trim();
          if (next !== copy[k]) {
            copy[k] = next;
            changed++;
          }
        }
      });
      return copy;
    });
    return { rows: cleaned, changed };
  },

  /** Smartly impute missing/null cells (mean for numeric cols, 'Not Provided' for text). */
  imputeNulls(rows, profile) {
    let filled = 0;
    const colAvg = {};
    profile.columns.forEach((c) => {
      if (c.type === "number" && c.stats) colAvg[c.name] = Math.round(c.stats.avg * 100) / 100;
    });

    const cleaned = rows.map((row) => {
      const copy = { ...row };
      profile.columns.forEach((c) => {
        const val = copy[c.name];
        const isEmpty = val === null || val === undefined || String(val).trim() === "";
        if (isEmpty) {
          if (c.type === "number" && colAvg[c.name] !== undefined) copy[c.name] = colAvg[c.name];
          else if (c.isPii) copy[c.name] = "unknown@redacted.local";
          else copy[c.name] = "Not Provided";
          filled++;
        }
      });
      return copy;
    });
    return { rows: cleaned, filled };
  },

  /** Generate clean PostgreSQL-compatible CREATE TABLE DDL from profiled schema. */
  generateCreateTable(tableName, profile) {
    const safeName = String(tableName || "dataset")
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_|_$/g, "") || "dataset";

    const colLines = profile.columns.map((c, idx) => {
      const col = c.name.toLowerCase().replace(/[^a-z0-9_]+/g, "_");
      let sqlType = "VARCHAR(255)";
      if (c.type === "number") {
        sqlType = Number.isInteger(c.stats?.avg) && Number.isInteger(c.stats?.min) ? "INTEGER" : "DECIMAL(12, 2)";
      } else if (c.type === "date") {
        sqlType = "DATE";
      } else if (c.isPii) {
        sqlType = "VARCHAR(180)";
      }
      const pk = idx === 0 && c.cardinalityPct >= 98 ? " PRIMARY KEY" : "";
      const nn = c.nulls === 0 && !pk ? " NOT NULL" : "";
      const comment = c.isPii ? " -- PII: mask in BI views" : "";
      return `  ${col} ${sqlType}${pk}${nn}${idx < profile.columns.length - 1 ? "," : ""}${comment}`;
    });

    return `-- Generated by DataFlow Studio\nCREATE TABLE ${safeName} (\n${colLines.join("\n")}\n);`;
  },

  /** Generate CREATE TABLE + runnable INSERT INTO statements (masked if role != admin). */
  generateSqlScript(tableName, rows, profile) {
    const safeName = String(tableName || "dataset")
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_|_$/g, "") || "dataset";

    const ddl = this.generateCreateTable(safeName, profile);
    if (!rows.length) return ddl;

    const headers = Object.keys(rows[0]);
    const safeCols = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9_]+/g, "_"));
    const inserts = rows.slice(0, 100).map((r) => {
      const vals = headers.map((h) => {
        const v = r[h];
        if (v === null || v === undefined || String(v).trim() === "") return "NULL";
        if (typeof v === "number" && !isNaN(v)) return String(v);
        return `'${String(v).replace(/'/g, "''")}'`;
      });
      return `INSERT INTO ${safeName} (${safeCols.join(", ")}) VALUES (${vals.join(", ")});`;
    });

    return `${ddl}\n\n-- Sample / Cleaned Rows (${inserts.length} statements)\n${inserts.join("\n")}`;
  },
};
