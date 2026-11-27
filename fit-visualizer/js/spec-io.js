/* Spec sheet import/export: CSV / TSV / pasted spreadsheet ranges. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SpecIO = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Checked in order; first match wins.
  const MATCHERS = {
    top: [
      ['neckDrop', /(neck\s*drop|front\s*neck|fn\s*drop)/i],
      ['opening', /(sleeve\s*open|cuff|sleeve\s*end|opening)/i],
      ['bicep', /(bicep|upper\s*arm|sleeve\s*width|muscle)/i],
      ['armhole', /(armhole|arm\s*hole|scye)/i],
      ['sleeve', /sleeve/i],
      ['shoulder', /shoulder/i],
      ['neck', /neck/i],
      ['chest', /(chest|bust|pit|p2p|underarm)/i],
      ['waist', /waist/i],
      ['hem', /(hem|sweep|bottom)/i],
      ['length', /(length|hps|clb|cbl)/i],
    ],
    pants: [
      ['rise', /rise/i],
      ['inseam', /(inseam|inside\s*leg|inleg)/i],
      ['opening', /(opening|leg\s*open|hem|bottom)/i],
      ['thigh', /thigh/i],
      ['knee', /knee/i],
      ['hip', /(hip|seat)/i],
      ['waist', /waist/i],
    ],
  };

  function matchPom(label, type) {
    const list = MATCHERS[type] || [];
    const find = (txt) => {
      for (const [key, re] of list) if (re.test(txt)) return key;
      return null;
    };
    // Bracketed text is usually a how-to-measure note ("(HPS to hem)"), so try without it first.
    const core = label.replace(/\([^)]*\)/g, ' ').trim();
    return (core && find(core)) || find(label);
  }

  function splitLine(line, delim) {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  }

  /** Parse numbers like "53", "53.5", "53,5", "21 1/2", "1/2", "21½". */
  function parseNum(s, delim) {
    if (s == null) return null;
    s = String(s).trim().replace(/(cm|in|"|”)$/i, '').trim();
    if (!s) return null;
    s = s.replace('½', ' 1/2').replace('¼', ' 1/4').replace('¾', ' 3/4').trim();
    if (delim !== ',') s = s.replace(',', '.');
    let m = s.match(/^(-?\d+(?:\.\d+)?)\s+(\d+)\/(\d+)$/);
    if (m) return parseFloat(m[1]) + parseInt(m[2], 10) / parseInt(m[3], 10);
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return parseInt(m[1], 10) / parseInt(m[2], 10);
    const v = parseFloat(s);
    return isFinite(v) ? v : null;
  }

  /**
   * Parse a spec table. Returns { sizes, spec, matched:[{label,key}], unmatched:[label] }.
   * `factor` converts the incoming unit to cm (2.54 for inches).
   */
  function parseSpec(text, type, factor) {
    factor = factor || 1;
    const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
    if (lines.length < 2) throw new Error('Need a header row of sizes and at least one measurement row.');
    const delim = lines[0].includes('\t') ? '\t' : lines[0].split(';').length > lines[0].split(',').length ? ';' : ',';
    const header = splitLine(lines[0], delim);
    // Size columns are the non-empty header cells after the first column,
    // skipping typical "tolerance" / "grade" columns.
    const cols = [];
    header.forEach((h, i) => {
      if (i === 0 || !h) return;
      if (/^(tol|tolerance|\+\/-|grade|code|notes?)$/i.test(h)) return;
      cols.push({ i, size: h });
    });
    if (!cols.length) throw new Error('No size columns found in the first row.');
    const spec = {};
    const matched = [];
    const unmatched = [];
    for (const line of lines.slice(1)) {
      const cells = splitLine(line, delim);
      const label = cells[0];
      if (!label) continue;
      const key = matchPom(label, type);
      if (!key) { unmatched.push(label); continue; }
      if (spec[key]) { unmatched.push(label + ' (duplicate)'); continue; }
      const full = /(full|circ|circumference|around)/i.test(label) && !/(½|1\/2|half)/i.test(label);
      const halfKeys = ['chest', 'waist', 'hem', 'bicep', 'opening', 'hip', 'thigh', 'knee'];
      const div = full && halfKeys.includes(key) ? 2 : 1;
      const row = {};
      for (const c of cols) {
        const v = parseNum(cells[c.i], delim);
        row[c.size] = v == null ? null : Math.round((v * factor * 100) / div) / 100;
      }
      spec[key] = row;
      matched.push({ label, key });
    }
    return { sizes: cols.map((c) => c.size), spec, matched, unmatched };
  }

  function toCsv(garment, poms, factor) {
    factor = factor || 1;
    const q = (s) => (/[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : s);
    const rows = [['POM', ...garment.sizes].map(q).join(',')];
    for (const p of poms) {
      const r = (garment.spec || {})[p.key] || {};
      rows.push([q(p.label), ...garment.sizes.map((s) => (r[s] == null ? '' : Math.round((r[s] / factor) * 100) / 100))].join(','));
    }
    return rows.join('\n');
  }

  return { parseSpec, toCsv, matchPom, parseNum };
});
