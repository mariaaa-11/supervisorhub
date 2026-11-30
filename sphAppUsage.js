/* ==========================================================================
   SPH APP USAGE — standalone (official BAU processor + supervisor)
   Source of truth: bauFileProcessor + bauSupervisor sheet A
   ========================================================================== */
const SphAppUsage = (() => {
  const TARGET = 0.99;

  const DC_NAME_MAP = {
    '206': 'Rizal DC', '430': 'Batangas DC', '431': 'Mindoro MamburaoDC1',
    '432': 'Mindoro CalapanDC2', '460': 'Cavite DC1', '470': 'LUCENA NEW DC',
    '480': 'PalawanDC1', '481': 'CORON DC', '490': 'Laguna DC1',
    '491': 'Laguna-RTS DC', '492': 'Laguna DC2', '9071': 'DW-Taytay 888', '9073': 'DW-Bacoor'
  };

  // Official BauSupervisor SUPERVISOR_MAP — First Name Last Name
  const SUPERVISOR_MAP = {
    '460': ['Julius Caranguian'],
    '9073': ['Julius Caranguian'],
    '430': ['Dennis Lizardo'],
    '431': ['Dennis Lizardo'],
    '432': ['Dennis Lizardo'],
    '9071': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '206': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '490': ['Hajan Haber'],
    '491': ['-'],
    '492': ['Hajan Haber'],
    '470': ['Jeffrey Tagsa'],
    '480': ['Joyce Serraon'],
    '481': ['Joyce Serraon']
  };

  const SHEET_DEFS = [
    { id: 'supHub', label: 'Supervisor', kind: 'supervisorHub', target: TARGET },
    { id: 'bulk', label: 'Bulk', kind: 'trips', target: TARGET, line: 'BULK' },
    { id: 'collection', label: 'Collection', kind: 'trips', target: TARGET, line: 'COLLECTION' }
  ];

  let storedRows = [];
  let pack = null;
  let activeId = 'overview';
  let periodMode = 'all';
  let periodKey = '';
  let lastError = '';

  function pad2(n) { return String(n).padStart(2, '0'); }
  function pct(v, d) {
    if (v == null || isNaN(v)) return '—';
    return (v * 100).toFixed(d == null ? 2 : d) + '%';
  }
  function excelWeekNum(dateKey) {
    if (!dateKey) return null;
    const parts = String(dateKey).split('-');
    if (parts.length < 3) return null;
    const y = +parts[0], m = +parts[1], d = +parts[2];
    if (!y || !m || !d) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    const day = dt.getUTCDay() || 7;
    const thursday = new Date(dt);
    thursday.setUTCDate(dt.getUTCDate() + (4 - day));
    const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
    return 1 + Math.floor((thursday - yearStart) / 86400000 / 7);
  }
  function weekKey(dateKey) {
    const wn = excelWeekNum(dateKey);
    if (wn == null) return null;
    return String(dateKey).slice(0, 4) + '-W' + pad2(wn);
  }
  function monthKey(d) { return d ? String(d).slice(0, 7) : null; }
  function parseDateKey(val) {
    if (val == null || val === '') return null;
    if (val instanceof Date && !isNaN(val.getTime())) {
      const a = new Date(val.getTime() + val.getTimezoneOffset() * 60000);
      return a.getFullYear() + '-' + pad2(a.getMonth() + 1) + '-' + pad2(a.getDate());
    }
    if (typeof val === 'number' && val > 40000 && val < 60000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(val + 1e-9) * 86400000);
      return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
    }
    const s = String(val).trim();
    let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return m[3] + '-' + pad2(+m[1]) + '-' + pad2(+m[2]);
    m = s.match(/(\d{1,2})-(\d{1,2})-(\d{4})/);
    if (m) return m[3] + '-' + pad2(+m[1]) + '-' + pad2(+m[2]);
    const n = parseFloat(s);
    if (!isNaN(n) && n > 40000 && n < 60000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(n + 1e-9) * 86400000);
      return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
    }
    return null;
  }
  function cleanText(v) {
    if (v == null) return '';
    return String(v).replace(/\u00a0/g, ' ').trim();
  }
  function normalizeYesNo(val) {
    if (val == null || val === '') return null;
    const s = String(val).trim().toUpperCase();
    if (s === 'YES' || s === 'Y' || s === 'TRUE' || s === '1') return 'YES';
    if (s === 'NO' || s === 'N' || s === 'FALSE' || s === '0') return 'NO';
    // Some files use full phrases
    if (s.indexOf('YES') >= 0) return 'YES';
    if (s.indexOf('NO') >= 0) return 'NO';
    return null;
  }
  function isExcludedDc(code) {
    if (code == null || code === '') return false;
    const key = String(code).replace(/\.0$/, '').replace(/[^0-9]/g, '').trim();
    return key === '501';
  }
  function resolveDcCode(raw) {
    if (raw == null || raw === '') return '';
    const s = String(raw).trim();
    if (!s || s === 'null' || s === 'undefined' || s === '(blank)') return '';
    const digits = s.replace(/\.0+$/, '').replace(/[^0-9]/g, '');
    if (digits && SUPERVISOR_MAP.hasOwnProperty(digits)) return digits;
    if (SUPERVISOR_MAP.hasOwnProperty(s)) return s;
    const up = s.toUpperCase().replace(/\s+/g, '');
    for (const code of Object.keys(SUPERVISOR_MAP)) {
      const nm = (DC_NAME_MAP[code] || '').toUpperCase().replace(/\s+/g, '');
      if (!nm) continue;
      if (up === nm || up.indexOf(nm) >= 0 || nm.indexOf(up) >= 0) return code;
    }
    return digits || '';
  }
  function resolveDcName(code) {
    if (code && DC_NAME_MAP[code]) return DC_NAME_MAP[code];
    return code || '(blank)';
  }
  function isBulk(r) { return /bulk/i.test(r.lineType || ''); }
  function isCollection(r) { return /collection/i.test(r.lineType || ''); }

  function detect(workbook, fileName) {
    const name = String(fileName || '').toLowerCase().replace(/[_-]+/g, ' ');
    if (/app\s*usage|appusage|\bbau\b/.test(name)) return true;
    try {
      for (const n of workbook.SheetNames || []) {
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: null });
        if (!sample || !sample[0]) continue;
        const hdr = sample[0].map(function (h) { return String(h || '').toLowerCase(); }).join(' ');
        if (hdr.indexOf('clock in remarks') >= 0 || hdr.indexOf('clock out remarks') >= 0) return true;
      }
    } catch (e) {}
    return false;
  }

  function mapCols(headers) {
    const col = {};
    headers.forEach(function (h, i) {
      const lower = String(h || '').toLowerCase().trim().replace(/\n/g, ' ').replace(/\u00a0/g, ' ');
      if (lower === 'date' && col.date == null) col.date = i;
      if ((lower.indexOf('shipmentno') >= 0 || lower === 'shipment no') && col.shipmentNo == null) col.shipmentNo = i;
      if (lower.indexOf('unique code') >= 0 && col.uniqueCode == null) col.uniqueCode = i;
      if (lower.indexOf('task status') >= 0 && col.status == null) col.status = i;
      if (lower === 'dc intended' && col.dcIntended == null) col.dcIntended = i;
      if ((lower.indexOf('sp names') >= 0 || lower === 'sp names') && col.spNames == null) col.spNames = i;
      if (lower.indexOf('vehicle') >= 0 && lower.indexOf('carrier') >= 0 && lower.indexOf('name') >= 0 && col.carrierName == null) col.carrierName = i;
      if (lower === 'carrier' && col.carrier == null) col.carrier = i;
      if (lower.indexOf('line type') >= 0 && col.lineType == null) col.lineType = i;
      if (lower.indexOf('vehicle plate') >= 0 && col.plate == null) col.plate = i;
      if ((lower === 'route' || lower === 'route label') && col.route == null) col.route = i;
      if (lower.indexOf('clock in remarks') >= 0 && col.clockIn == null) col.clockIn = i;
      if (lower.indexOf('clock out remarks') >= 0 && col.clockOut == null) col.clockOut = i;
      if (lower.indexOf('actual arrival') >= 0 && col.arrival == null) col.arrival = i;
    });
    return col;
  }

  function processWorkbook(workbook) {
    lastError = '';
    let sheetName = workbook.SheetNames.includes('DATA') ? 'DATA' : null;
    if (!sheetName) {
      for (let i = 0; i < workbook.SheetNames.length; i++) {
        const n = workbook.SheetNames[i];
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { defval: null, header: 1 });
        if (sample.length > 1) {
          const hdr = (sample[0] || []).map(function (h) { return String(h || '').toLowerCase(); }).join(' ');
          if (hdr.indexOf('clock in remarks') >= 0 || hdr.indexOf('clock out remarks') >= 0) {
            sheetName = n;
            break;
          }
        }
      }
    }
    if (!sheetName) {
      lastError = 'No DATA sheet with Clock In / Clock Out Remarks';
      throw new Error('App Usage: ' + lastError);
    }

    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true });
    if (!aoa.length) {
      lastError = 'Empty sheet';
      throw new Error('App Usage: empty sheet');
    }
    const col = mapCols(aoa[0].map(function (h) { return h == null ? '' : String(h); }));
    if (col.clockIn == null && col.clockOut == null) {
      lastError = 'Missing Clock In/Out Remarks columns';
      throw new Error('App Usage: ' + lastError);
    }

    const normalized = [];
    for (let ri = 1; ri < aoa.length; ri++) {
      const r = aoa[ri];
      if (!r) continue;
      const get = function (idx) { return idx != null ? r[idx] : null; };
      const dateKey = parseDateKey(get(col.date) != null ? get(col.date) : get(col.arrival));
      if (!dateKey) continue;
      const clockIn = normalizeYesNo(get(col.clockIn));
      const clockOut = normalizeYesNo(get(col.clockOut));
      if (clockIn !== 'YES' && clockIn !== 'NO' && clockOut !== 'YES' && clockOut !== 'NO') continue;
      const status = cleanText(get(col.status));
      if (status) {
        const s = status.toLowerCase();
        if (s.indexOf('completed') < 0 && s.indexOf('on the way') < 0 && s.indexOf('arrived') < 0) continue;
      }
      let dcIntendedCode = cleanText(get(col.dcIntended));
      if (dcIntendedCode) {
        const digits = dcIntendedCode.replace(/\.0+$/, '').replace(/[^0-9]/g, '');
        if (digits) dcIntendedCode = digits;
      }
      if (!dcIntendedCode) dcIntendedCode = '(blank)';
      let sp = cleanText(get(col.spNames));
      if (!sp || sp === '.') sp = cleanText(get(col.carrierName)) || '(blank)';
      normalized.push({
        dateKey: dateKey,
        clockIn: clockIn,
        clockOut: clockOut,
        compliant: clockIn === 'YES' && clockOut === 'YES',
        status: status,
        dcIntended: dcIntendedCode,
        lineType: cleanText(get(col.lineType)) || '(blank)',
        route: cleanText(get(col.route)) || '(blank)',
        sp: sp,
        plate: cleanText(get(col.plate)),
        shipmentNo: cleanText(get(col.shipmentNo) || get(col.uniqueCode))
      });
    }

    if (!normalized.length) {
      lastError = 'No valid Clock In/Out (YES/NO) rows with dates';
      throw new Error('App Usage: ' + lastError);
    }

    storedRows = normalized;
    pack = buildPack();
    return {
      count: normalized.length,
      mapped: pack ? pack.totalRows : 0
    };
  }

  /* Official sheet A aggregation */
  function emptyBucket() {
    return { total: 0, trips: 0, appUsed: 0, noArrival: 0, noDeparture: 0, followed: 0, notFollowed: 0, rate: null, grandTotal: 0, missed: 0 };
  }
  function applyTrip(bucket, r) {
    const cin = String(r.clockIn || '').toUpperCase().trim();
    const cout = String(r.clockOut || '').toUpperCase().trim();
    bucket.trips++;
    if (cin === 'YES') bucket.appUsed++;
    else if (cin === 'NO') bucket.noArrival++;
    if (cout === 'YES') bucket.appUsed++;
    else if (cout === 'NO') bucket.noDeparture++;
  }
  function finalizeBucket(c) {
    c.grandTotal = (c.noDeparture || 0) + (c.noArrival || 0) + (c.appUsed || 0);
    c.total = c.grandTotal;
    c.followed = c.appUsed || 0;
    c.missed = (c.noDeparture || 0) + (c.noArrival || 0);
    c.notFollowed = c.missed;
    c.rate = c.grandTotal ? c.appUsed / c.grandTotal : null;
    return c;
  }
  function summarize(rows) {
    const b = emptyBucket();
    rows.forEach(function (r) { applyTrip(b, r); });
    return finalizeBucket(b);
  }
  function aggregateByDc(rows) {
    const map = new Map();
    rows.forEach(function (r) {
      const key = r.code || r.dc;
      if (!map.has(key)) map.set(key, Object.assign({ dc: r.dc, code: r.code || '', supervisor: r.supervisor || '' }, emptyBucket()));
      applyTrip(map.get(key), r);
      if (!map.get(key).supervisor && r.supervisor) map.get(key).supervisor = r.supervisor;
    });
    return [...map.values()].map(finalizeBucket).sort(function (a, b) {
      return b.total - a.total || String(a.dc).localeCompare(String(b.dc));
    });
  }
  function aggregateBySupervisor(rows) {
    const map = new Map();
    rows.forEach(function (r) {
      const names = (r.supervisors && r.supervisors.length) ? r.supervisors : [r.supervisor || 'Unassigned'];
      names.forEach(function (name) {
        if (!name) return;
        if (!map.has(name)) map.set(name, Object.assign({ supervisor: name }, emptyBucket()));
        applyTrip(map.get(name), r);
      });
    });
    return [...map.values()].map(finalizeBucket).sort(function (a, b) {
      return b.total - a.total || String(a.supervisor).localeCompare(String(b.supervisor));
    });
  }

  function normalizeFromData() {
    const out = [];
    storedRows.forEach(function (r) {
      const rawDc = r.dcIntended != null && r.dcIntended !== '' ? r.dcIntended : r.dcName;
      if (isExcludedDc(rawDc)) return;
      const code = resolveDcCode(rawDc);
      if (!code || !SUPERVISOR_MAP.hasOwnProperty(code)) return;
      const supervisors = (SUPERVISOR_MAP[code] || []).map(function (n) { return String(n || '').trim(); }).filter(Boolean);
      if (!supervisors.length) return;
      const cin = String(r.clockIn || '').toUpperCase().trim();
      const cout = String(r.clockOut || '').toUpperCase().trim();
      out.push({
        dateKey: r.dateKey,
        onTime: (cin === 'YES' && cout === 'YES') ? 'YES' : 'NO',
        compliant: cin === 'YES' && cout === 'YES',
        clockIn: (cin === 'YES' || cin === 'NO') ? cin : null,
        clockOut: (cout === 'YES' || cout === 'NO') ? cout : null,
        dc: resolveDcName(code),
        code: code,
        supervisors: supervisors,
        supervisor: supervisors.join(', '),
        lineType: r.lineType || '',
        route: r.route || '',
        sp: r.sp || '',
        plate: r.plate || '',
        shipmentNo: r.shipmentNo || ''
      });
    });
    return out.filter(function (r) { return !!r.dateKey; });
  }

  function buildPack() {
    const all = normalizeFromData();
    if (!all.length) return null;
    const sheets = {};
    SHEET_DEFS.forEach(function (def) {
      let rows = all.slice();
      if (def.line === 'BULK') rows = rows.filter(isBulk);
      if (def.line === 'COLLECTION') rows = rows.filter(isCollection);
      sheets[def.id] = {
        id: def.id, label: def.label, target: def.target, line: def.line || '',
        rows: rows,
        byDc: aggregateByDc(rows),
        bySupervisor: aggregateBySupervisor(rows),
        overall: summarize(rows)
      };
    });
    return { sheets: sheets, totalRows: all.length, defs: SHEET_DEFS };
  }

  function filterPeriod(rows) {
    if (!rows || !rows.length) return [];
    if (periodMode === 'all' || !periodKey) return rows;
    if (periodMode === 'week') return rows.filter(function (r) { return weekKey(r.dateKey) === periodKey; });
    if (periodMode === 'month') return rows.filter(function (r) { return monthKey(r.dateKey) === periodKey; });
    return rows;
  }
  function sheetView(id) {
    if (!pack || !pack.sheets[id]) return null;
    const s = pack.sheets[id];
    const rows = filterPeriod(s.rows || []);
    return {
      id: s.id, label: s.label, target: s.target,
      overall: summarize(rows), byDc: aggregateByDc(rows), bySupervisor: aggregateBySupervisor(rows)
    };
  }
  function allDates() {
    if (!pack) return [];
    const set = new Set();
    Object.keys(pack.sheets).forEach(function (id) {
      (pack.sheets[id].rows || []).forEach(function (r) { if (r.dateKey) set.add(r.dateKey); });
    });
    return [...set].sort();
  }
  function availableWeeks() {
    const map = new Map();
    allDates().forEach(function (dk) {
      const wk = weekKey(dk); if (!wk) return;
      if (!map.has(wk)) map.set(wk, { key: wk, label: 'WK ' + (excelWeekNum(dk) || '') });
    });
    return [...map.entries()].sort(function (a, b) { return a[0].localeCompare(b[0]); }).map(function (e) { return e[1]; });
  }
  function availableMonths() {
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const set = new Map();
    allDates().forEach(function (dk) {
      const mk = monthKey(dk); if (!mk) return;
      const p = mk.split('-');
      set.set(mk, months[parseInt(p[1], 10) - 1] + ' ' + p[0]);
    });
    return [...set.entries()].sort(function (a, b) { return a[0].localeCompare(b[0]); }).map(function (e) { return { key: e[0], label: e[1] }; });
  }
  function periodLabel() {
    if (periodMode === 'week' && periodKey) {
      const w = availableWeeks().find(function (x) { return x.key === periodKey; });
      return w ? w.label : periodKey;
    }
    if (periodMode === 'month' && periodKey) {
      const m = availableMonths().find(function (x) { return x.key === periodKey; });
      return m ? m.label : periodKey;
    }
    return 'All dates';
  }
  function rateClass(rate, target) {
    if (rate == null) return 'mid';
    return rate >= (target != null ? target : TARGET) ? 'ok' : 'bad';
  }
  function hitsTarget(rate, target) {
    if (rate == null) return false;
    return rate >= (target != null ? target : TARGET);
  }

  function renderOverview() {
    if (!storedRows.length) {
      return '<div class="sup-empty-state"><div class="sup-empty-ico">📱</div>' +
        '<div class="sup-empty-title">No App Usage data</div>' +
        '<p>Upload a Branchline App Usage workbook (filename contains “app usage”).</p>' +
        (lastError ? '<p class="section-note" style="color:#C62828">' + lastError + '</p>' : '') +
        '</div>';
    }
    if (!pack) {
      return '<div class="sup-empty-state"><div class="sup-empty-ico">📱</div>' +
        '<div class="sup-empty-title">Rows loaded, but none mapped to supervisors</div>' +
        '<p>' + storedRows.length.toLocaleString() + ' valid clock rows found, but DC codes did not match the supervisor map (or only DC 501).</p></div>';
    }
    let h = '<div class="sup-overview-grid">';
    SHEET_DEFS.forEach(function (def) {
      const s = sheetView(def.id);
      if (!s || !s.overall || !s.overall.total) {
        h += '<div class="sup-overview-card is-missing"><div class="sup-ov-top"><span class="sup-ov-title">' + def.label +
          '</span><span class="sup-badge muted">Empty</span></div><div class="sup-ov-miss">No matching trips</div></div>';
        return;
      }
      const o = s.overall;
      const hit = hitsTarget(o.rate, def.target);
      h += '<button type="button" class="sup-overview-card ' + (hit ? 'is-ok' : 'is-bad') + '" data-bau-sup-goto="' + def.id + '">';
      h += '<div class="sup-ov-top"><span class="sup-ov-title">' + def.label + '</span>';
      h += '<span class="sup-badge ' + (hit ? 'ok' : 'bad') + '">' + (hit ? 'On target' : 'Below') + '</span></div>';
      const gap = (o.rate != null && def.target != null) ? (o.rate - def.target) * 100 : null;
      h += '<div class="sup-ov-rate ' + (hit ? 'ok' : 'bad') + '">' + pct(o.rate) + '</div>';
      h += '<div class="sup-ov-tgt">Target ' + pct(def.target, 0);
      if (gap != null) {
        h += ' · <span class="' + (gap >= 0 ? 'up' : 'down') + '">' +
          (gap >= 0 ? '+' : '') + gap.toFixed(1) + ' pp</span>';
      }
      h += '</div>';
      h += '<div class="sup-ov-stats">';
      h += '<div class="sup-ov-stat"><span class="k">Grand total</span><span class="v">' + (o.grandTotal || 0).toLocaleString() + '</span></div>';
      h += '<div class="sup-ov-stat"><span class="k">App used</span><span class="v pos">' + (o.appUsed || 0).toLocaleString() + '</span></div>';
      h += '<div class="sup-ov-stat"><span class="k">No dep</span><span class="v neg">' + (o.noDeparture || 0).toLocaleString() + '</span></div>';
      h += '<div class="sup-ov-stat"><span class="k">No arr</span><span class="v neg">' + (o.noArrival || 0).toLocaleString() + '</span></div>';
      h += '</div></button>';
    });
    return h + '</div>';
  }

  function heroBlock(label, overall, target) {
    const o = overall || {};
    const hit = hitsTarget(o.rate, target);
    const gap = (o.rate != null && target != null) ? (o.rate - target) * 100 : null;
    let h = '<div class="sup-hero ' + (hit ? 'is-ok' : 'is-bad') + '">';
    h += '<div class="sup-hero-kicker">' + label + '</div>';
    h += '<div class="sup-hero-rate">' + pct(o.rate) + '</div>';
    h += '<div class="sup-hero-tgt">Target ' + pct(target, 0);
    if (gap != null) {
      h += ' · <span class="' + (gap >= 0 ? 'up' : 'down') + '">' +
        (gap >= 0 ? '+' : '') + gap.toFixed(2) + ' pp vs target</span>';
    }
    h += '</div></div>';
    return h;
  }

  function metricCards(overall) {
    const o = overall || {};
    let h = '<div class="sup-kpi-row">';
    h += '<div class="sup-kpi"><div class="sup-kpi-ico muted">📦</div><div class="sup-kpi-body">';
    h += '<div class="sup-kpi-k">Grand total</div><div class="sup-kpi-v">' + (o.grandTotal || o.total || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi ok"><div class="sup-kpi-ico ok">✓</div><div class="sup-kpi-body">';
    h += '<div class="sup-kpi-k">Total app used</div><div class="sup-kpi-v pos">' + (o.appUsed || o.followed || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">⬇</div><div class="sup-kpi-body">';
    h += '<div class="sup-kpi-k">No departure</div><div class="sup-kpi-v neg">' + (o.noDeparture || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">⬇</div><div class="sup-kpi-body">';
    h += '<div class="sup-kpi-k">No arrival</div><div class="sup-kpi-v neg">' + (o.noArrival || 0).toLocaleString() + '</div></div></div>';
    h += '</div>';
    return h;
  }

  function showingLine(s) {
    const o = (s && s.overall) || {};
    return '<div class="sup-showing">Showing: <strong>' + periodLabel() + '</strong> · ' +
      (o.grandTotal || o.total || 0).toLocaleString() + ' mapped clock events (app usage) · Target 99%</div>';
  }

  function tableBySup(list, target) {
    if (!list || !list.length) return '<p class="section-note">No supervisor rows for this filter.</p>';
    let h = '<div class="sup-table-block">';
    h += '<div class="sup-table-head">';
    h += '<h4 class="sup-section-title">By Supervisor In-charge</h4>';
    h += '</div>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>Supervisor In-charge</th>';
    h += '<th>No Departure</th><th>No Arrival</th><th>Total App Used</th><th>Grand Total</th>';
    h += '<th>Target</th><th>Rate</th>';
    h += '</tr></thead><tbody>';
    list.forEach(function (r) {
      const nd = r.noDeparture || 0;
      const na = r.noArrival || 0;
      const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
      const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
      h += '<tr>';
      h += '<td class="left"><strong>' + (r.supervisor || '—') + '</strong></td>';
      h += '<td class="' + (nd ? 'neg' : '') + '">' + nd.toLocaleString() + '</td>';
      h += '<td class="' + (na ? 'neg' : '') + '">' + na.toLocaleString() + '</td>';
      h += '<td class="pos">' + au.toLocaleString() + '</td>';
      h += '<td>' + gt.toLocaleString() + '</td>';
      h += '<td>' + pct(target, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, target) + '">' + pct(r.rate) + '</td>';
      h += '</tr>';
    });
    h += '</tbody></table></div></div>';
    return h;
  }

  function tableByDc(list, target) {
    if (!list || !list.length) return '<p class="section-note">No DC rows for this filter.</p>';
    let h = '<div class="sup-table-block">';
    h += '<div class="sup-table-head">';
    h += '<h4 class="sup-section-title">By DC Intended</h4>';
    h += '</div>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>DC Name</th><th>Supervisor In-charge</th>';
    h += '<th>No Departure</th><th>No Arrival</th><th>Total App Used</th><th>Grand Total</th>';
    h += '<th>Target</th><th>Rate</th>';
    h += '</tr></thead><tbody>';
    list.forEach(function (r) {
      const nd = r.noDeparture || 0;
      const na = r.noArrival || 0;
      const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
      const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
      h += '<tr>';
      h += '<td class="left"><strong>' + (r.dc || '—') + '</strong>';
      if (r.code) h += ' <span class="sup-dc-chip">' + r.code + '</span>';
      h += '</td>';
      h += '<td class="left">' + (r.supervisor || '—') + '</td>';
      h += '<td class="' + (nd ? 'neg' : '') + '">' + nd.toLocaleString() + '</td>';
      h += '<td class="' + (na ? 'neg' : '') + '">' + na.toLocaleString() + '</td>';
      h += '<td class="pos">' + au.toLocaleString() + '</td>';
      h += '<td>' + gt.toLocaleString() + '</td>';
      h += '<td>' + pct(target, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, target) + '">' + pct(r.rate) + '</td>';
      h += '</tr>';
    });
    h += '</tbody></table></div></div>';
    return h;
  }

  function renderSheet(id) {
    const s = sheetView(id);
    if (!s) return '<p class="section-note">No trips for this view.</p>';
    let h = showingLine(s);
    h += '<div class="sup-top-row">';
    h += heroBlock(s.label, s.overall, s.target);
    h += metricCards(s.overall);
    h += '</div>';
    // Supervisor hub: by supervisor first; Bulk/Collection: by DC first (official BAU)
    if (id === 'supHub') {
      h += tableBySup(s.bySupervisor, s.target);
      h += '<div style="margin-top:18px;"></div>';
      h += tableByDc(s.byDc, s.target);
    } else {
      h += tableByDc(s.byDc, s.target);
      h += '<div style="margin-top:18px;"></div>';
      h += tableBySup(s.bySupervisor, s.target);
    }
    return h;
  }

  function syncPeriod() {
    const modeSel = document.getElementById('bauSupPeriodMode');
    const weekSel = document.getElementById('bauSupPeriodWeek');
    const monthSel = document.getElementById('bauSupPeriodMonth');
    const weekWrap = document.getElementById('bauSupPeriodWeekWrap');
    const monthWrap = document.getElementById('bauSupPeriodMonthWrap');
    const badge = document.getElementById('bauSupPeriodBadge');
    if (weekSel) {
      const weeks = availableWeeks();
      weekSel.innerHTML = weeks.map(function (w) { return '<option value="' + w.key + '">' + w.label + '</option>'; }).join('') || '<option value="">No weeks</option>';
      if (periodMode === 'week' && periodKey) weekSel.value = periodKey;
    }
    if (monthSel) {
      const months = availableMonths();
      monthSel.innerHTML = months.map(function (m) { return '<option value="' + m.key + '">' + m.label + '</option>'; }).join('') || '<option value="">No months</option>';
      if (periodMode === 'month' && periodKey) monthSel.value = periodKey;
    }
    if (weekWrap) weekWrap.classList.toggle('hidden', periodMode !== 'week');
    if (monthWrap) monthWrap.classList.toggle('hidden', periodMode !== 'month');
    if (badge) badge.textContent = periodLabel();
    if (modeSel) modeSel.value = periodMode;
  }

  function render() {
    const host = document.getElementById('bauSupView');
    if (!host) return;
    if (storedRows.length) pack = buildPack();
    syncPeriod();
    host.innerHTML = activeId === 'overview' ? renderOverview() : renderSheet(activeId);
    host.querySelectorAll('[data-bau-sup-goto]').forEach(function (btn) {
      btn.addEventListener('click', function () { setActive(btn.getAttribute('data-bau-sup-goto')); });
    });
  }
  function setActive(id) {
    activeId = id || 'overview';
    document.querySelectorAll('.bau-sup-subtab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-bau-sup-sheet') === activeId);
    });
    render();
  }
  function applyPeriod() {
    const modeSel = document.getElementById('bauSupPeriodMode');
    const weekSel = document.getElementById('bauSupPeriodWeek');
    const monthSel = document.getElementById('bauSupPeriodMonth');
    periodMode = (modeSel && modeSel.value) || 'all';
    if (periodMode === 'week') {
      periodKey = (weekSel && weekSel.value) || '';
      if (!periodKey) { const w = availableWeeks(); periodKey = w.length ? w[w.length - 1].key : ''; }
    } else if (periodMode === 'month') {
      periodKey = (monthSel && monthSel.value) || '';
      if (!periodKey) { const m = availableMonths(); periodKey = m.length ? m[m.length - 1].key : ''; }
    } else periodKey = '';
    render();
  }

  function getExportSnapshot() {
    if (!storedRows.length) return null;
    if (!pack) pack = buildPack();
    const s = sheetView('supHub');
    if (!s) return null;
    return {
      kind: 'usage',
      target: TARGET,
      period: periodLabel(),
      bySupervisor: s.bySupervisor || [],
      overall: s.overall || null
    };
  }
  function getSupervisorRates() {
    if (!pack) pack = buildPack();
    if (!pack || !pack.sheets || !pack.sheets.supHub) return {};
    const out = {};
    (pack.sheets.supHub.bySupervisor || []).forEach(function (r) {
      if (r.supervisor && r.rate != null) out[r.supervisor] = r.rate;
    });
    return out;
  }
  function getState() {
    return { rowCount: storedRows.length, mappedRows: pack ? pack.totalRows : 0, lastError: lastError };
  }

  async function processFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true });
    return processWorkbook(wb);
  }

  function init() {
    // Bind once with stopPropagation so other modules cannot clear #bauSupView
    document.querySelectorAll('.bau-sup-subtab').forEach(function (btn) {
      if (btn._sphAppUsageBound) return;
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        setActive(btn.getAttribute('data-bau-sup-sheet'));
      });
      btn._sphAppUsageBound = true;
    });
    const modeSel = document.getElementById('bauSupPeriodMode');
    const weekSel = document.getElementById('bauSupPeriodWeek');
    const monthSel = document.getElementById('bauSupPeriodMonth');
    if (modeSel) modeSel.addEventListener('change', applyPeriod);
    if (weekSel) weekSel.addEventListener('change', applyPeriod);
    if (monthSel) monthSel.addEventListener('change', applyPeriod);
    const exp = document.getElementById('bauSupExport');
    if (exp) exp.addEventListener('click', function () {
      const snap = getExportSnapshot();
      if (!snap) { alert('No App Usage data'); return; }
      const lines = ['#,Supervisor In-charge,No Departure,No Arrival,Total App Used,Grand Total,Target,Rate'];
      (snap.bySupervisor || []).forEach(function (r, i) {
        const nd = r.noDeparture || 0, na = r.noArrival || 0, au = r.appUsed || 0;
        const gt = r.grandTotal != null ? r.grandTotal : nd + na + au;
        lines.push([i + 1, '"' + (r.supervisor || '') + '"', nd, na, au, gt, '99%', pct(r.rate)].join(','));
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
      a.download = 'SPH_AppUsage_Supervisor_' + new Date().toISOString().slice(0, 10) + '.csv';
      a.click();
    });
    render();
  }
  function onDataReady() {
    if (storedRows.length) pack = buildPack();
    render();
  }

  return {
    detect, processWorkbook, processFile, getState, init, render, onDataReady, setActive,
    getSupervisorRates, getExportSnapshot
  };
})();
