/* ==========================================================================
   SPH BRANCHLINE — standalone (not linked to BLT/BAU/BDR analyzer modules)
   One module: Travel Time · App Usage · Departure Rate
   File processors + Supervisor Performance for each
   ========================================================================== */
const SphBranchline = (() => {
  /* Shared DC / supervisor maps */
  const DC_NAME_MAP = {
    '206': 'Rizal DC', '430': 'Batangas DC', '431': 'Mindoro MamburaoDC1',
    '432': 'Mindoro CalapanDC2', '460': 'Cavite DC1', '470': 'LUCENA NEW DC',
    '480': 'PalawanDC1', '481': 'CORON DC', '490': 'Laguna DC1',
    '491': 'Laguna-RTS DC', '492': 'Laguna DC2', '9071': 'DW-Taytay 888', '9073': 'DW-Bacoor'
  };

  // Travel Time map (same as BDR for DC ownership)
  const SUP_MAP_TT = {
    '460': ['Julius Caranguian'], '9073': ['Julius Caranguian'],
    '430': ['Dennis Lizardo'], '431': ['Dennis Lizardo'], '432': ['Dennis Lizardo'],
    '9071': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '206': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '492': ['Hajan Haber'], '470': ['Jeffrey Tagsa'], '480': ['Joyce Serraon']
  };

  // Official BauSupervisor SUPERVISOR_MAP (First Last · dual credit)
  const SUP_MAP_USAGE = {
    '460': ['Julius Caranguian'], '9073': ['Julius Caranguian'],
    '430': ['Dennis Lizardo'], '431': ['Dennis Lizardo'], '432': ['Dennis Lizardo'],
    '9071': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '206': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '490': ['Hajan Haber'],
    // 491 intentionally empty in official map — skipped
    '492': ['Hajan Haber'],
    '470': ['Jeffrey Tagsa'],
    '480': ['Joyce Serraon'], '481': ['Joyce Serraon']
  };

  // Official BdrSupervisor SUPERVISOR_MAP
  const SUP_MAP_DEP = {
    '460': ['Julius Caranguian'], '9073': ['Julius Caranguian'],
    '430': ['Dennis Lizardo'], '431': ['Dennis Lizardo'], '432': ['Dennis Lizardo'],
    '9071': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '206': ['Carlos Victor Hernandez', 'Eddrian Reanzares'],
    '492': ['Hajan Haber'],
    '470': ['Jeffrey Tagsa'],
    '480': ['Joyce Serraon']
  };

  const TARGETS = { travel: 0.985, usage: 0.99, departure: 0.97 };

  const state = {
    travel: { rows: [], pack: null, activeId: 'overview', periodMode: 'all', periodKey: '' },
    usage: { rows: [], pack: null, activeId: 'overview', periodMode: 'all', periodKey: '' },
    departure: { rows: [], pack: null, activeId: 'overview', periodMode: 'all', periodKey: '' }
  };

  const VIEW_IDS = { travel: 'bltSupView', usage: 'bauSupView', departure: 'bdrSupView' };
  const PREFIX = {
    travel: { sub: 'blt-sup-subtab', sheet: 'data-blt-sup-sheet', goto: 'data-blt-sup-goto',
      mode: 'bltSupPeriodMode', week: 'bltSupPeriodWeek', month: 'bltSupPeriodMonth',
      weekWrap: 'bltSupPeriodWeekWrap', monthWrap: 'bltSupPeriodMonthWrap', badge: 'bltSupPeriodBadge', export: 'bltSupExport' },
    usage: { sub: 'bau-sup-subtab', sheet: 'data-bau-sup-sheet', goto: 'data-bau-sup-goto',
      mode: 'bauSupPeriodMode', week: 'bauSupPeriodWeek', month: 'bauSupPeriodMonth',
      weekWrap: 'bauSupPeriodWeekWrap', monthWrap: 'bauSupPeriodMonthWrap', badge: 'bauSupPeriodBadge', export: 'bauSupExport' },
    departure: { sub: 'bdr-sup-subtab', sheet: 'data-bdr-sup-sheet', goto: 'data-bdr-sup-goto',
      mode: 'bdrSupPeriodMode', week: 'bdrSupPeriodWeek', month: 'bdrSupPeriodMonth',
      weekWrap: 'bdrSupPeriodWeekWrap', monthWrap: 'bdrSupPeriodMonthWrap', badge: 'bdrSupPeriodBadge', export: 'bdrSupExport' }
  };

  function pad2(n) { return String(n).padStart(2, '0'); }
  function pct(v, d) {
    if (v == null || isNaN(v)) return '—';
    return (v * 100).toFixed(d == null ? 2 : d) + '%';
  }
  function excelWeekNum(dateKey) {
    // BauUtils / branchline: Excel WEEKNUM(..., 2) — week starts Monday
    if (!dateKey) return null;
    const parts = String(dateKey).split('-');
    if (parts.length < 3) return null;
    const y = +parts[0], m = +parts[1], d = +parts[2];
    if (!y || !m || !d) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    const day = dt.getUTCDay() || 7; // Mon=1 … Sun=7
    const thursday = new Date(dt);
    thursday.setUTCDate(dt.getUTCDate() + (4 - day));
    const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
    return 1 + Math.floor((thursday - yearStart) / 86400000 / 7);
  }
  function weekKey(dateKey) {
    const wn = excelWeekNum(dateKey);
    if (wn == null) return null;
    return parseInt(String(dateKey).slice(0, 4), 10) + '-W' + pad2(wn);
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
    if (m) return m[3] + '-' + pad2(m[1]) + '-' + pad2(m[2]);
    const n = parseFloat(s);
    if (!isNaN(n) && n > 40000 && n < 60000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(n + 1e-9) * 86400000);
      return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
    }
    return null;
  }
  function cleanText(v) {
    if (v == null) return '';
    return String(v).trim().replace(/\u00a0/g, ' ');
  }
  function normalizeYesNo(v) {
    // Same as BauUtils: only explicit YES/NO; anything else is null
    if (v == null || v === '') return null;
    const s = String(v).trim().toUpperCase();
    if (s === 'YES' || s === 'Y' || s === 'TRUE' || s === '1') return 'YES';
    if (s === 'NO' || s === 'N' || s === 'FALSE' || s === '0') return 'NO';
    return null;
  }
  function isExcludedDc(code) {
    if (code == null || code === '') return false;
    const key = String(code).replace(/\.0$/, '').replace(/[^0-9]/g, '').trim();
    return key === '501';
  }
  function headerBlob(workbook) {
    let blob = '';
    (workbook.SheetNames || []).forEach(function (n) {
      try {
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: null });
        if (sample && sample[0]) blob += ' ' + sample[0].map(h => String(h || '').toLowerCase()).join(' ');
      } catch (e) {}
    });
    return blob.replace(/\s+/g, ' ');
  }

  function resolveDcCode(raw, map) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const digits = s.replace(/\.0+$/, '').replace(/[^0-9]/g, '');
    if (digits && map[digits]) return digits;
    if (map[s]) return s;
    const up = s.toUpperCase().replace(/\s+/g, '');
    for (const code of Object.keys(map)) {
      const nm = (DC_NAME_MAP[code] || '').toUpperCase().replace(/\s+/g, '');
      if (!nm) continue;
      if (up === nm || up.indexOf(nm) >= 0 || nm.indexOf(up) >= 0) return code;
    }
    return '';
  }
  function resolveDcName(code) {
    return (code && DC_NAME_MAP[code]) ? DC_NAME_MAP[code] : (code || '(blank)');
  }

  function detectKinds(workbook, fileName) {
    const hdr = headerBlob(workbook);
    const name = String(fileName || '').toLowerCase().replace(/[_-]+/g, ' ');
    // Filename first — exclusive
    if (/app\s*usage|appusage|\bbau\b/.test(name)) return ['usage'];
    if (/departure\s*rate|branchline\s*departure|\bbdr\b/.test(name) && !/waiting/.test(name)) return ['departure'];
    if (/branchline\s*travel|\bblt\b/.test(name)) return ['travel'];
    if (/branchline/.test(name) && /travel\s*time/.test(name)) return ['travel'];
    // Content fallback
    const kinds = [];
    if (/clock\s*in\s*remarks|clock\s*out\s*remarks/.test(hdr)) kinds.push('usage');
    const hasPlanActual = /plan\s*travel/.test(hdr) && /actual\s*travel/.test(hdr);
    const hasOnTime = /\(on time|on time yes/.test(hdr);
    const hasBranch = /line\s*type|sp\s*names|shipment|departure\s*dc/.test(hdr);
    if (hasPlanActual) kinds.push('travel');
    else if (hasOnTime && hasBranch && !kinds.includes('usage')) kinds.push('departure');
    return [...new Set(kinds)];
  }

  function findDataSheet(workbook, tester) {
    if (workbook.SheetNames.includes('DATA')) {
      const sample = XLSX.utils.sheet_to_json(workbook.Sheets.DATA, { header: 1, defval: null });
      if (sample.length > 1) return 'DATA';
    }
    for (const n of workbook.SheetNames) {
      const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: null });
      if (sample.length > 1) {
        const hdr = (sample[0] || []).map(h => String(h || '').toLowerCase()).join(' ');
        if (tester(hdr)) return n;
      }
    }
    return null;
  }

  function mapCols(headers) {
    const col = {};
    headers.forEach(function (h, i) {
      const lower = h.toLowerCase().trim().replace(/\n/g, ' ').replace(/\u00a0/g, ' ');
      if (lower === 'date' && col.date == null) col.date = i;
      if ((lower.includes('shipmentno') || lower === 'shipment no') && col.shipmentNo == null) col.shipmentNo = i;
      if (lower.includes('unique code') && col.uniqueCode == null) col.uniqueCode = i;
      if (lower.includes('task status') && col.status == null) col.status = i;
      if ((lower.includes('departure dc name') || lower === 'departure dc name') && col.depDc == null) col.depDc = i;
      if (lower.includes('departure dc code') && col.depDcCode == null) col.depDcCode = i;
      if (lower === 'dc intended' && col.dcIntended == null) col.dcIntended = i;
      if ((lower.includes('sp names') || lower === 'sp names') && col.spNames == null) col.spNames = i;
      if (lower.includes('vehicle') && lower.includes('carrier') && lower.includes('name') && col.carrierName == null) col.carrierName = i;
      if (lower === 'carrier' && col.carrier == null) col.carrier = i;
      if (lower.includes('line type') && col.lineType == null) col.lineType = i;
      if (lower.includes('driver') && !lower.includes('phone') && col.driver == null) col.driver = i;
      if (lower.includes('vehicle plate') && col.plate == null) col.plate = i;
      if ((lower === 'route' || lower === 'route label') && col.route == null) col.route = i;
      if (lower.includes('plan travel') && col.planTT == null) col.planTT = i;
      if (lower.includes('actual travel') && col.actualTT == null) col.actualTT = i;
      if (lower.includes('late time') && !lower.includes('unloading') && col.lateMin == null) col.lateMin = i;
      if ((lower.includes('on time yes') || lower.includes('(on time') || lower.includes('on time')) && col.onTime == null) col.onTime = i;
      if (lower.includes('actual arrival') && col.arrival == null) col.arrival = i;
      if (lower.includes('actual truck') && (lower.includes('disatch') || lower.includes('dispatch')) && col.dispatch == null) col.dispatch = i;
      else if (col.dispatch == null && lower.includes('dispatch') && lower.includes('time')) col.dispatch = i;
      if (lower.includes('scheduled departure') && col.scheduledDep == null) col.scheduledDep = i;
      if (lower.includes('clock in remarks') && col.clockIn == null) col.clockIn = i;
      if (lower.includes('clock out remarks') && col.clockOut == null) col.clockOut = i;
    });
    return col;
  }

  /* ---- Travel Time rows ---- */
  function extractTravelRows(workbook) {
    const sheetName = findDataSheet(workbook, hdr => hdr.includes('plan travel') && hdr.includes('actual travel'));
    if (!sheetName) throw new Error('Branchline Travel: no DATA with Plan/Actual travel');
    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true });
    if (!aoa.length) throw new Error('Branchline Travel: empty sheet');
    const col = mapCols(aoa[0].map(h => (h == null ? '' : String(h))));
    const rows = [];
    const seen = new Set();
    aoa.slice(1).forEach(function (r) {
      const get = (idx) => (idx != null ? r[idx] : null);
      const dateKey = parseDateKey(get(col.date) ?? get(col.arrival));
      if (!dateKey) return;
      const shipmentNo = cleanText(get(col.shipmentNo) || get(col.uniqueCode));
      const fp = dateKey + '|' + shipmentNo + '|' + cleanText(get(col.route));
      if (seen.has(fp)) return;
      seen.add(fp);
      const onTime = String(get(col.onTime) || '').toUpperCase().trim() === 'YES' ? 'YES' : 'NO';
      rows.push({
        dateKey, onTime,
        dcIntended: get(col.dcIntended),
        lineType: cleanText(get(col.lineType)),
        route: cleanText(get(col.route)),
        sp: cleanText(get(col.spNames) || get(col.carrierName)),
        trucker: cleanText(get(col.carrier) || get(col.carrierName)),
        plate: cleanText(get(col.plate)),
        shipmentNo
      });
    });
    return rows;
  }

  /* ---- App Usage rows ---- */
  function extractUsageRows(workbook) {
    const sheetName = findDataSheet(workbook, hdr => hdr.includes('clock in remarks') || hdr.includes('clock out remarks'));
    if (!sheetName) throw new Error('App Usage: no DATA with Clock In/Out Remarks');
    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true });
    if (!aoa.length) throw new Error('App Usage: empty sheet');
    const col = mapCols(aoa[0].map(h => (h == null ? '' : String(h))));
    const normalized = aoa.slice(1).map(function (r) {
      const get = (idx) => (idx != null ? r[idx] : null);
      const dateKey = parseDateKey(get(col.date) ?? get(col.arrival));
      if (!dateKey) return null;
      const clockIn = normalizeYesNo(get(col.clockIn));
      const clockOut = normalizeYesNo(get(col.clockOut));
      const compliant = clockIn === 'YES' && clockOut === 'YES';
      // DC INTENDED digit normalize (same as bauFileProcessor)
      let dcIntendedCode = cleanText(get(col.dcIntended));
      if (dcIntendedCode) {
        const digits = dcIntendedCode.replace(/\.0+$/, '').replace(/[^0-9]/g, '');
        if (digits) dcIntendedCode = digits;
      }
      if (!dcIntendedCode) dcIntendedCode = '(blank)';
      let sp = cleanText(get(col.spNames));
      if (!sp || sp === '.') sp = cleanText(get(col.carrierName)) || '(blank)';
      return {
        dateKey,
        clockIn,
        clockOut,
        onTime: compliant ? 'YES' : 'NO',
        compliant,
        status: cleanText(get(col.status)),
        dcIntended: dcIntendedCode,
        lineType: cleanText(get(col.lineType)) || '(blank)',
        route: cleanText(get(col.route)) || '(blank)',
        sp,
        plate: cleanText(get(col.plate)),
        shipmentNo: cleanText(get(col.shipmentNo) || get(col.uniqueCode))
      };
    }).filter(Boolean);

    // Same validity rules as bauFileProcessor:
    // at least one clock YES/NO, and status Completed / On the way / Arrived (if present)
    const valid = normalized.filter(function (r) {
      if (r.clockIn !== 'YES' && r.clockIn !== 'NO' && r.clockOut !== 'YES' && r.clockOut !== 'NO') return false;
      if (!r.status) return true;
      const s = r.status.toLowerCase();
      return s.includes('completed') || s.includes('on the way') || s.includes('arrived');
    });

    if (!valid.length) {
      throw new Error('App Usage: no valid rows with Clock In/Out (YES/NO) and dates');
    }
    return valid;
  }

  /* ---- Departure rows — same rules as bdrFileProcessor ---- */
  function extractDepartureRows(workbook) {
    const sheetName = findDataSheet(workbook, hdr =>
      hdr.includes('on time') || hdr.includes('scheduled departure') ||
      (hdr.includes('plan travel') && hdr.includes('actual travel')));
    if (!sheetName) throw new Error('Departure Rate: no matching DATA sheet');
    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true });
    if (!aoa.length) throw new Error('Departure Rate: empty sheet');
    const col = mapCols(aoa[0].map(h => (h == null ? '' : String(h))));
    const normalized = [];
    aoa.slice(1).forEach(function (r) {
      const get = (idx) => (idx != null ? r[idx] : null);
      const dateKey = parseDateKey(get(col.date) ?? get(col.arrival));
      if (!dateKey) return;
      const onTimeRaw = String(get(col.onTime) || '').toUpperCase().trim();
      // Only scored YES/NO rows (official BDR)
      if (onTimeRaw !== 'YES' && onTimeRaw !== 'NO') return;
      let dcIntendedCode = cleanText(get(col.dcIntended));
      if (dcIntendedCode) {
        const digits = dcIntendedCode.replace(/\.0+$/, '').replace(/[^0-9]/g, '');
        if (digits) dcIntendedCode = digits;
      }
      if (!dcIntendedCode) dcIntendedCode = '(blank)';
      const status = cleanText(get(col.status));
      normalized.push({
        dateKey,
        onTime: onTimeRaw,
        status,
        dcIntended: dcIntendedCode,
        lineType: cleanText(get(col.lineType)) || '(blank)',
        route: cleanText(get(col.route)) || '(blank)',
        sp: cleanText(get(col.spNames) || get(col.carrierName)) || '(blank)',
        plate: cleanText(get(col.plate)),
        shipmentNo: cleanText(get(col.shipmentNo) || get(col.uniqueCode))
      });
    });
    const valid = normalized.filter(function (r) {
      if (!r.status) return true;
      const s = r.status.toLowerCase();
      return s.includes('completed') || s.includes('on the way') || s.includes('arrived');
    });
    if (!valid.length) throw new Error('Departure Rate: no valid On-Time (YES/NO) rows with dates');
    return valid;
  }

  function normalizeMapped(rows, supMap) {
    const out = [];
    rows.forEach(function (r) {
      // Skip excluded DCs (501) — same as BauSupervisor / BdrUtils
      if (isExcludedDc(r.dcIntended)) return;
      const code = resolveDcCode(r.dcIntended, supMap);
      if (!code || !supMap[code]) return;
      // Filter empty names (official map may have '')
      const supervisors = (supMap[code] || []).map(function (n) { return String(n || '').trim(); }).filter(Boolean);
      if (!supervisors.length) return;
      const cin = String(r.clockIn || '').toUpperCase().trim();
      const cout = String(r.clockOut || '').toUpperCase().trim();
      out.push({
        dateKey: r.dateKey,
        onTime: r.onTime === 'YES' ? 'YES' : 'NO',
        compliant: r.compliant === true || (cin === 'YES' && cout === 'YES'),
        clockIn: cin || null,
        clockOut: cout || null,
        dc: resolveDcName(code), code,
        supervisors, supervisor: supervisors.join(', '),
        lineType: r.lineType || '', route: r.route || '',
        sp: r.sp || '', plate: r.plate || '', shipmentNo: r.shipmentNo || ''
      });
    });
    return out.filter(r => !!r.dateKey);
  }

  /* ---- Aggregation ----
     App Usage (official sheet A / BauSupervisor):
       No Departure = Clock Out NO · No Arrival = Clock In NO
       App Used = Clock In YES + Clock Out YES (both YES ⇒ +2)
       Grand Total = No Dep + No Arr + App Used
       Rate = App Used / Grand Total
     Travel / Departure: simple On-time YES / total
  */
  function emptyUsageBucket() {
    return { total: 0, trips: 0, appUsed: 0, noArrival: 0, noDeparture: 0, followed: 0, notFollowed: 0, rate: null, grandTotal: 0 };
  }
  function applyUsageTrip(bucket, r) {
    const cin = String(r.clockIn || '').toUpperCase().trim();
    const cout = String(r.clockOut || '').toUpperCase().trim();
    bucket.trips++;
    if (cin === 'YES') bucket.appUsed++;
    else if (cin === 'NO') bucket.noArrival++;
    if (cout === 'YES') bucket.appUsed++;
    else if (cout === 'NO') bucket.noDeparture++;
  }
  function finalizeUsageBucket(c) {
    c.grandTotal = (c.noDeparture || 0) + (c.noArrival || 0) + (c.appUsed || 0);
    c.total = c.grandTotal;
    c.followed = c.appUsed || 0;
    c.notFollowed = (c.noDeparture || 0) + (c.noArrival || 0);
    c.rate = c.grandTotal ? c.appUsed / c.grandTotal : null;
    return c;
  }

  function summarize(rows, mode) {
    if (mode === 'usage') {
      const b = emptyUsageBucket();
      rows.forEach(function (r) { applyUsageTrip(b, r); });
      return finalizeUsageBucket(b);
    }
    let yes = 0, no = 0;
    rows.forEach(function (r) { if (r.onTime === 'YES') yes++; else no++; });
    const total = yes + no;
    return { total: total, followed: yes, notFollowed: no, rate: total ? yes / total : null };
  }
  function aggregateByDc(rows, mode) {
    const map = new Map();
    rows.forEach(function (r) {
      const key = r.code || r.dc;
      if (!map.has(key)) {
        if (mode === 'usage') map.set(key, Object.assign({ dc: r.dc, code: r.code || '', supervisor: r.supervisor || '' }, emptyUsageBucket()));
        else map.set(key, { dc: r.dc, code: r.code || '', supervisor: r.supervisor || '', total: 0, followed: 0, notFollowed: 0 });
      }
      const c = map.get(key);
      if (mode === 'usage') applyUsageTrip(c, r);
      else { c.total++; if (r.onTime === 'YES') c.followed++; else c.notFollowed++; }
      if (!c.supervisor && r.supervisor) c.supervisor = r.supervisor;
    });
    return [...map.values()].map(function (c) {
      if (mode === 'usage') return finalizeUsageBucket(c);
      c.rate = c.total ? c.followed / c.total : null;
      return c;
    }).sort(function (a, b) { return b.total - a.total || String(a.dc).localeCompare(String(b.dc)); });
  }
  function aggregateBySupervisor(rows, mode) {
    const map = new Map();
    rows.forEach(function (r) {
      const names = (r.supervisors && r.supervisors.length) ? r.supervisors : [r.supervisor || 'Unassigned'];
      names.forEach(function (name) {
        if (!name) return;
        if (!map.has(name)) {
          if (mode === 'usage') map.set(name, Object.assign({ supervisor: name }, emptyUsageBucket()));
          else map.set(name, { supervisor: name, total: 0, followed: 0, notFollowed: 0 });
        }
        const c = map.get(name);
        if (mode === 'usage') applyUsageTrip(c, r);
        else { c.total++; if (r.onTime === 'YES') c.followed++; else c.notFollowed++; }
      });
    });
    return [...map.values()].map(function (c) {
      if (mode === 'usage') return finalizeUsageBucket(c);
      c.rate = c.total ? c.followed / c.total : null;
      return c;
    }).sort(function (a, b) { return b.total - a.total || String(a.supervisor).localeCompare(String(b.supervisor)); });
  }
  function isBulk(r) { return /bulk/i.test(r.lineType || ''); }
  function isCollection(r) { return /collection/i.test(r.lineType || ''); }

  function buildPack(kind) {
    const st = state[kind];
    const supMap = kind === 'usage' ? SUP_MAP_USAGE : (kind === 'departure' ? SUP_MAP_DEP : SUP_MAP_TT);
    const target = TARGETS[kind];
    const all = normalizeMapped(st.rows, supMap);
    if (!all.length) return null;
    const defs = [
      { id: 'supHub', label: 'Supervisor', kind: 'supervisorHub', target },
      { id: 'bulk', label: 'Bulk', kind: 'trips', target, line: 'BULK' },
      { id: 'collection', label: 'Collection', kind: 'trips', target, line: 'COLLECTION' }
    ];
    const sheets = {};
    defs.forEach(function (def) {
      let rows = all.slice();
      if (def.line === 'BULK') rows = rows.filter(isBulk);
      if (def.line === 'COLLECTION') rows = rows.filter(isCollection);
      sheets[def.id] = {
        id: def.id, label: def.label, target: def.target, line: def.line || '',
        rows,
        byDc: aggregateByDc(rows, kind),
        bySupervisor: aggregateBySupervisor(rows, kind),
        overall: summarize(rows, kind)
      };
    });
    return { sheets, totalRows: all.length, defs };
  }

  function filterPeriod(kind, rows) {
    const st = state[kind];
    if (!rows || !rows.length) return [];
    if (st.periodMode === 'all' || !st.periodKey) return rows;
    if (st.periodMode === 'week') return rows.filter(r => weekKey(r.dateKey) === st.periodKey);
    if (st.periodMode === 'month') return rows.filter(r => monthKey(r.dateKey) === st.periodKey);
    return rows;
  }
  function sheetView(kind, id) {
    const pack = state[kind].pack;
    if (!pack || !pack.sheets[id]) return null;
    const s = pack.sheets[id];
    const rows = filterPeriod(kind, s.rows || []);
    return {
      id: s.id, label: s.label, target: s.target,
      overall: summarize(rows, kind), byDc: aggregateByDc(rows, kind), bySupervisor: aggregateBySupervisor(rows, kind)
    };
  }
  function allDates(kind) {
    const pack = state[kind].pack;
    if (!pack) return [];
    const set = new Set();
    Object.keys(pack.sheets).forEach(id => (pack.sheets[id].rows || []).forEach(r => { if (r.dateKey) set.add(r.dateKey); }));
    return [...set].sort();
  }
  function availableWeeks(kind) {
    const map = new Map();
    allDates(kind).forEach(dk => {
      const wk = weekKey(dk); if (!wk) return;
      if (!map.has(wk)) map.set(wk, { key: wk, label: 'WK ' + (excelWeekNum(dk) || '') });
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(e => e[1]);
  }
  function availableMonths(kind) {
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const set = new Map();
    allDates(kind).forEach(dk => {
      const mk = monthKey(dk); if (!mk) return;
      const p = mk.split('-');
      set.set(mk, months[parseInt(p[1], 10) - 1] + ' ' + p[0]);
    });
    return [...set.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(e => ({ key: e[0], label: e[1] }));
  }
  function periodLabel(kind) {
    const st = state[kind];
    if (st.periodMode === 'week' && st.periodKey) {
      const w = availableWeeks(kind).find(x => x.key === st.periodKey);
      return w ? w.label : st.periodKey;
    }
    if (st.periodMode === 'month' && st.periodKey) {
      const m = availableMonths(kind).find(x => x.key === st.periodKey);
      return m ? m.label : st.periodKey;
    }
    return 'All dates';
  }
  function rateClass(rate, target) {
    if (rate == null) return 'mid';
    return rate >= target ? 'ok' : 'bad';
  }

  function renderOverview(kind) {
    const pack = state[kind].pack;
    if (!pack) {
      return '<div class="sup-empty-state"><div class="sup-empty-ico">👤</div>' +
        '<div class="sup-empty-title">No supervisor data</div><p>Upload branchline workbook(s).</p></div>';
    }
    const goto = PREFIX[kind].goto;
    const isUsage = kind === 'usage';
    let h = '<div class="sup-overview-grid">';
    (pack.defs || []).forEach(function (def) {
      const s = sheetView(kind, def.id);
      if (!s || !s.overall.total) {
        h += '<div class="sup-overview-card is-missing"><div class="sup-ov-top"><span class="sup-ov-title">' + def.label +
          '</span><span class="sup-badge muted">Empty</span></div><div class="sup-ov-miss">No matching trips</div></div>';
        return;
      }
      const o = s.overall;
      const hit = o.rate != null && o.rate >= def.target;
      h += '<button type="button" class="sup-overview-card ' + (hit ? 'is-ok' : 'is-bad') + '" ' + goto + '="' + def.id + '">';
      h += '<div class="sup-ov-top"><span class="sup-ov-title">' + def.label + '</span>';
      h += '<span class="sup-badge ' + (hit ? 'ok' : 'bad') + '">' + (hit ? 'On target' : 'Below') + '</span></div>';
      h += '<div class="sup-ov-rate ' + (hit ? 'ok' : 'bad') + '">' + pct(o.rate) + '</div>';
      h += '<div class="sup-ov-tgt">Target ' + pct(def.target, 0) + '</div>';
      h += '<div class="sup-ov-stats">';
      if (isUsage) {
        h += '<div class="sup-ov-stat"><span class="k">Grand total</span><span class="v">' + (o.grandTotal || o.total || 0).toLocaleString() + '</span></div>';
        h += '<div class="sup-ov-stat"><span class="k">App used</span><span class="v pos">' + (o.appUsed || o.followed || 0).toLocaleString() + '</span></div>';
        h += '<div class="sup-ov-stat"><span class="k">No dep</span><span class="v neg">' + (o.noDeparture || 0).toLocaleString() + '</span></div>';
        h += '<div class="sup-ov-stat"><span class="k">No arr</span><span class="v neg">' + (o.noArrival || 0).toLocaleString() + '</span></div>';
      } else {
        h += '<div class="sup-ov-stat"><span class="k">Total</span><span class="v">' + (o.total || 0).toLocaleString() + '</span></div>';
        h += '<div class="sup-ov-stat"><span class="k">On time</span><span class="v pos">' + (o.followed || 0).toLocaleString() + '</span></div>';
        h += '<div class="sup-ov-stat"><span class="k">Late</span><span class="v neg">' + (o.notFollowed || 0).toLocaleString() + '</span></div>';
      }
      h += '</div></button>';
    });
    return h + '</div>';
  }

  function tableBySup(list, target, mode) {
    if (!list || !list.length) return '<p class="section-note">No supervisor rows.</p>';
    const isUsage = mode === 'usage';
    let h = '<div class="sup-table-block"><h4 class="sup-section-title">By Supervisor In-charge</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    if (isUsage) {
      h += '<th>Supervisor In-charge</th><th>No Departure</th><th>No Arrival</th><th>Total App Used</th><th>Grand Total</th><th>Target</th><th>Rate</th>';
    } else {
      h += '<th>Supervisor In-charge</th><th>Total</th><th>On time</th><th>Late</th><th>Target</th><th>Rate</th>';
    }
    h += '</tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr><td class="left"><strong>' + (r.supervisor || '—') + '</strong></td>';
      if (isUsage) {
        const nd = r.noDeparture || 0, na = r.noArrival || 0;
        const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
        const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
        h += '<td class="' + (nd ? 'neg' : '') + '">' + nd.toLocaleString() + '</td>';
        h += '<td class="' + (na ? 'neg' : '') + '">' + na.toLocaleString() + '</td>';
        h += '<td class="pos">' + au.toLocaleString() + '</td>';
        h += '<td>' + gt.toLocaleString() + '</td>';
      } else {
        h += '<td>' + (r.total || 0).toLocaleString() + '</td>';
        h += '<td class="pos">' + (r.followed || 0).toLocaleString() + '</td>';
        h += '<td class="' + (r.notFollowed ? 'neg' : '') + '">' + (r.notFollowed || 0).toLocaleString() + '</td>';
      }
      h += '<td>' + pct(target, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, target) + '">' + pct(r.rate) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  function tableByDc(list, target, mode) {
    if (!list || !list.length) return '<p class="section-note">No DC rows.</p>';
    const isUsage = mode === 'usage';
    let h = '<div class="sup-table-block"><h4 class="sup-section-title">By DC Intended</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    if (isUsage) {
      h += '<th>DC Name</th><th>Supervisor In-charge</th><th>No Departure</th><th>No Arrival</th><th>Total App Used</th><th>Grand Total</th><th>Target</th><th>Rate</th>';
    } else {
      h += '<th>DC Name</th><th>Supervisor In-charge</th><th>Total</th><th>On time</th><th>Late</th><th>Target</th><th>Rate</th>';
    }
    h += '</tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr><td class="left"><strong>' + (r.dc || '—') + '</strong>';
      if (r.code) h += ' <span class="sup-dc-chip">' + r.code + '</span>';
      h += '</td><td class="left">' + (r.supervisor || '—') + '</td>';
      if (isUsage) {
        const nd = r.noDeparture || 0, na = r.noArrival || 0;
        const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
        const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
        h += '<td class="' + (nd ? 'neg' : '') + '">' + nd.toLocaleString() + '</td>';
        h += '<td class="' + (na ? 'neg' : '') + '">' + na.toLocaleString() + '</td>';
        h += '<td class="pos">' + au.toLocaleString() + '</td>';
        h += '<td>' + gt.toLocaleString() + '</td>';
      } else {
        h += '<td>' + (r.total || 0).toLocaleString() + '</td>';
        h += '<td class="pos">' + (r.followed || 0).toLocaleString() + '</td>';
        h += '<td class="' + (r.notFollowed ? 'neg' : '') + '">' + (r.notFollowed || 0).toLocaleString() + '</td>';
      }
      h += '<td>' + pct(target, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, target) + '">' + pct(r.rate) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }

  function renderSheet(kind, id) {
    const s = sheetView(kind, id);
    if (!s) return '<p class="section-note">No data for this sheet.</p>';
    const o = s.overall || {};
    const hit = o.rate != null && o.rate >= s.target;
    const isUsage = kind === 'usage';
    let h = '<div class="sup-showing">Showing: <strong>' + periodLabel(kind) + '</strong> · ' +
      (o.total || 0).toLocaleString() + (isUsage ? ' mapped clock events' : ' mapped trips') +
      ' · Target ' + pct(s.target, 0) + '</div>';
    h += '<div class="sup-hero ' + (hit ? 'is-ok' : 'is-bad') + '">';
    h += '<div class="sup-hero-kicker">' + s.label + '</div>';
    h += '<div class="sup-hero-rate">' + pct(o.rate) + '</div>';
    h += '<div class="sup-hero-tgt">Target ' + pct(s.target, 0) + '</div></div>';
    h += '<div class="sup-kpi-row">';
    if (isUsage) {
      h += '<div class="sup-kpi"><div class="sup-kpi-ico muted">📦</div><div class="sup-kpi-body"><div class="sup-kpi-k">Grand total</div><div class="sup-kpi-v">' + (o.grandTotal || o.total || 0).toLocaleString() + '</div></div></div>';
      h += '<div class="sup-kpi ok"><div class="sup-kpi-ico ok">✓</div><div class="sup-kpi-body"><div class="sup-kpi-k">Total app used</div><div class="sup-kpi-v pos">' + (o.appUsed || o.followed || 0).toLocaleString() + '</div></div></div>';
      h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">⬇</div><div class="sup-kpi-body"><div class="sup-kpi-k">No departure</div><div class="sup-kpi-v neg">' + (o.noDeparture || 0).toLocaleString() + '</div></div></div>';
      h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">⬇</div><div class="sup-kpi-body"><div class="sup-kpi-k">No arrival</div><div class="sup-kpi-v neg">' + (o.noArrival || 0).toLocaleString() + '</div></div></div>';
    } else {
      h += '<div class="sup-kpi"><div class="sup-kpi-ico muted">📦</div><div class="sup-kpi-body"><div class="sup-kpi-k">Total trips</div><div class="sup-kpi-v">' + (o.total || 0).toLocaleString() + '</div></div></div>';
      h += '<div class="sup-kpi ok"><div class="sup-kpi-ico ok">✓</div><div class="sup-kpi-body"><div class="sup-kpi-k">On time</div><div class="sup-kpi-v pos">' + (o.followed || 0).toLocaleString() + '</div></div></div>';
      h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">✕</div><div class="sup-kpi-body"><div class="sup-kpi-k">Late</div><div class="sup-kpi-v neg">' + (o.notFollowed || 0).toLocaleString() + '</div></div></div>';
    }
    h += '</div>';
    h += tableBySup(s.bySupervisor, s.target, kind);
    h += tableByDc(s.byDc, s.target, kind);
    return h;
  }

  function syncPeriod(kind) {
    const p = PREFIX[kind];
    const st = state[kind];
    const weekSel = document.getElementById(p.week);
    const monthSel = document.getElementById(p.month);
    const weekWrap = document.getElementById(p.weekWrap);
    const monthWrap = document.getElementById(p.monthWrap);
    const badge = document.getElementById(p.badge);
    if (weekSel) {
      const weeks = availableWeeks(kind);
      weekSel.innerHTML = weeks.map(w => '<option value="' + w.key + '">' + w.label + '</option>').join('');
      if (st.periodMode === 'week' && st.periodKey) weekSel.value = st.periodKey;
    }
    if (monthSel) {
      const months = availableMonths(kind);
      monthSel.innerHTML = months.map(m => '<option value="' + m.key + '">' + m.label + '</option>').join('');
      if (st.periodMode === 'month' && st.periodKey) monthSel.value = st.periodKey;
    }
    if (weekWrap) weekWrap.classList.toggle('hidden', st.periodMode !== 'week');
    if (monthWrap) monthWrap.classList.toggle('hidden', st.periodMode !== 'month');
    if (badge) badge.textContent = periodLabel(kind);
  }

  function render(kind) {
    if (kind === 'usage') return; // SphAppUsage owns #bauSupView

    const host = document.getElementById(VIEW_IDS[kind]);
    if (!host) return;
    if (state[kind].rows.length) state[kind].pack = buildPack(kind);
    syncPeriod(kind);
    const active = state[kind].activeId;
    host.innerHTML = active === 'overview' ? renderOverview(kind) : renderSheet(kind, active);
    const goto = PREFIX[kind].goto;
    host.querySelectorAll('[' + goto + ']').forEach(function (btn) {
      btn.addEventListener('click', function () { setActive(kind, btn.getAttribute(goto)); });
    });
  }

  function setActive(kind, id) {
    state[kind].activeId = id || 'overview';
    const p = PREFIX[kind];
    document.querySelectorAll('.' + p.sub).forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute(p.sheet) === state[kind].activeId);
    });
    render(kind);
  }

  function applyPeriod(kind) {
    const p = PREFIX[kind];
    const st = state[kind];
    const modeSel = document.getElementById(p.mode);
    const weekSel = document.getElementById(p.week);
    const monthSel = document.getElementById(p.month);
    st.periodMode = (modeSel && modeSel.value) || 'all';
    if (st.periodMode === 'week') {
      st.periodKey = (weekSel && weekSel.value) || '';
      if (!st.periodKey) {
        const weeks = availableWeeks(kind);
        st.periodKey = weeks.length ? weeks[weeks.length - 1].key : '';
      }
    } else if (st.periodMode === 'month') {
      st.periodKey = (monthSel && monthSel.value) || '';
      if (!st.periodKey) {
        const months = availableMonths(kind);
        st.periodKey = months.length ? months[months.length - 1].key : '';
      }
    } else st.periodKey = '';
    render(kind);
  }

  function exportCsv(kind) {
    const pack = state[kind].pack;
    if (!pack) { alert('No data to export'); return; }
    const isUsage = kind === 'usage';
    const lines = isUsage
      ? ['Sheet,Supervisor,DC,Code,No Departure,No Arrival,Total App Used,Grand Total,Rate,Target']
      : ['Sheet,Supervisor,DC,Code,Total,On time,Late,Rate,Target'];
    (pack.defs || []).forEach(function (def) {
      const s = sheetView(kind, def.id);
      if (!s) return;
      (s.bySupervisor || []).forEach(function (r) {
        if (isUsage) {
          const nd = r.noDeparture || 0, na = r.noArrival || 0;
          const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
          const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
          lines.push([def.label, r.supervisor, '', '', nd, na, au, gt, pct(r.rate), pct(def.target, 0)].join(','));
        } else {
          lines.push([def.label, r.supervisor, '', '', r.total, r.followed, r.notFollowed, pct(r.rate), pct(def.target, 0)].join(','));
        }
      });
      (s.byDc || []).forEach(function (r) {
        if (isUsage) {
          const nd = r.noDeparture || 0, na = r.noArrival || 0;
          const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
          const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
          lines.push([def.label, r.supervisor, r.dc, r.code, nd, na, au, gt, pct(r.rate), pct(def.target, 0)].join(','));
        } else {
          lines.push([def.label, r.supervisor, r.dc, r.code, r.total, r.followed, r.notFollowed, pct(r.rate), pct(def.target, 0)].join(','));
        }
      });
    });
    const names = { travel: 'TravelTime', usage: 'AppUsage', departure: 'DepartureRate' };
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'SPH_Branchline_' + names[kind] + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
  }

  /** Snapshot for Overall combined Excel export (photo format) */
  function getExportSnapshot(kind) {
    if (!state[kind].rows.length) return null;
    if (!state[kind].pack) state[kind].pack = buildPack(kind);
    const pack = state[kind].pack;
    if (!pack || !pack.sheets.supHub) return null;
    const s = sheetView(kind, 'supHub');
    if (!s) return null;
    return {
      kind: kind,
      target: TARGETS[kind],
      period: periodLabel(kind),
      bySupervisor: s.bySupervisor || [],
      byDc: s.byDc || [],
      overall: s.overall || null
    };
  }

  function appendRows(kind, newRows) {
    const st = state[kind];
    // merge with simple fingerprint de-dupe
    const seen = new Set(st.rows.map(r => r.dateKey + '|' + (r.shipmentNo || '') + '|' + (r.route || '')));
    newRows.forEach(function (r) {
      const fp = r.dateKey + '|' + (r.shipmentNo || '') + '|' + (r.route || '');
      if (!seen.has(fp)) { seen.add(fp); st.rows.push(r); }
    });
    st.pack = buildPack(kind);
  }

  async function processFile(file, kindsHint) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true });
    const kinds = (kindsHint && kindsHint.length) ? kindsHint : detectKinds(wb, file.name);
    const results = [];
    for (const kind of kinds) {
      try {
        let rows;
        if (kind === 'usage') rows = extractUsageRows(wb);
        else if (kind === 'departure') rows = extractDepartureRows(wb);
        else rows = extractTravelRows(wb);
        appendRows(kind, rows);
        results.push({ kind, count: rows.length, mapped: state[kind].pack ? state[kind].pack.totalRows : 0 });
      } catch (err) {
        results.push({ kind, error: err.message || String(err) });
      }
    }
    return { kinds, results };
  }

  function getState(kind) {
    if (kind) {
      const st = state[kind];
      return { rowCount: st.rows.length, mappedRows: st.pack ? st.pack.totalRows : 0 };
    }
    return {
      travel: getState('travel'),
      usage: getState('usage'),
      departure: getState('departure')
    };
  }

  function initKind(kind) {
    const p = PREFIX[kind];
    document.querySelectorAll('.' + p.sub).forEach(function (btn) {
      btn.addEventListener('click', function () {
        setActive(kind, btn.getAttribute(p.sheet));
      });
    });
    const modeSel = document.getElementById(p.mode);
    const weekSel = document.getElementById(p.week);
    const monthSel = document.getElementById(p.month);
    if (modeSel) modeSel.addEventListener('change', function () { applyPeriod(kind); });
    if (weekSel) weekSel.addEventListener('change', function () { applyPeriod(kind); });
    if (monthSel) monthSel.addEventListener('change', function () { applyPeriod(kind); });
    const exp = document.getElementById(p.export);
    if (exp) exp.addEventListener('click', function () { exportCsv(kind); });
    render(kind);
  }

  function init() {
    initKind('travel');
    // usage UI is owned by SphAppUsage — do not bind bau-sup-subtab here
    initKind('departure');
  }

  function onDataReady(kind) {
    if (kind) {
      state[kind].pack = buildPack(kind);
      render(kind);
    } else {
      ['travel', 'usage', 'departure'].forEach(function (k) {
        if (state[k].rows.length) {
          state[k].pack = buildPack(k);
          render(k);
        }
      });
    }
  }

  function getSupervisorRates() {
    const out = {};
    [['travel', 'travel'], ['usage', 'app'], ['departure', 'dep']].forEach(function (pair) {
      const kind = pair[0], key = pair[1];
      const pack = state[kind].pack || (state[kind].rows.length ? buildPack(kind) : null);
      if (!pack || !pack.sheets || !pack.sheets.supHub) return;
      (pack.sheets.supHub.bySupervisor || []).forEach(function (r) {
        if (!r.supervisor || r.rate == null) return;
        if (!out[r.supervisor]) out[r.supervisor] = {};
        out[r.supervisor][key] = r.rate;
      });
    });
    return out;
  }

  return {
    detectKinds, processFile, getState, init, render, onDataReady, setActive, getSupervisorRates, getExportSnapshot,
    kinds: ['travel', 'usage', 'departure']
  };
})();
