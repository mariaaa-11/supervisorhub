/* ==========================================================================
   SPH WAITING — Waiting for Departure supervisor performance (standalone)
   Target overall 97% · per-supervisor targets match WfdUtils Sheet2
   ========================================================================== */
const SphWaiting = (() => {
  const DEFAULT_TARGET = 0.97;
  const THRESHOLD_MIN = 30;

  const SUPERVISOR_TARGETS = {
    'Julius Caranguian': 0.98,
    'Hajan Haber': 0.99,
    'Dennis Lizardo': 0.99,
    'Eddrian Reanzares': 0.99,
    'Jeffrey Tagsa': 0.99,
    'Marvin Trinos': 0.98,
    'Christopher John Cañon': 0.98,
    'Katrina Bongosia': 0.98,
    'Carlos Victor Hernandez': 0.99,
    'Joyce Serraon': 0.99
  };

  // Last First / alt spellings → First Last (display + export)
  const NAME_CANON = {
    'haber hajan': 'Hajan Haber',
    'hajan haber': 'Hajan Haber',
    'caranguian julius': 'Julius Caranguian',
    'julius caranguian': 'Julius Caranguian',
    'lizardo dennis': 'Dennis Lizardo',
    'dennis lizardo': 'Dennis Lizardo',
    'reanzares eddrian': 'Eddrian Reanzares',
    'eddrian reanzares': 'Eddrian Reanzares',
    'tagsa jeffrey': 'Jeffrey Tagsa',
    'jeffrey tagsa': 'Jeffrey Tagsa',
    'trinos marvin': 'Marvin Trinos',
    'marvin trinos': 'Marvin Trinos',
    'cañon christopher john': 'Christopher John Cañon',
    'canon christopher john': 'Christopher John Cañon',
    'christopher john cañon': 'Christopher John Cañon',
    'christopher john canon': 'Christopher John Cañon',
    'bongosia katrina': 'Katrina Bongosia',
    'katrina bongosia': 'Katrina Bongosia',
    'serraon joyce': 'Joyce Serraon',
    'joyce serraon': 'Joyce Serraon',
    'hernandez carlos victor': 'Carlos Victor Hernandez',
    'carlos victor hernandez': 'Carlos Victor Hernandez'
  };

  function canonName(n) {
    const s = String(n || '').replace(/\s+/g, ' ').trim();
    if (!s || s === 'Unassigned') return s || 'Unassigned';
    const key = s.toLowerCase();
    if (NAME_CANON[key]) return NAME_CANON[key];
    // title-case fallback keep as-is if already looks First Last
    return s;
  }


  let storedRows = [];
  let pack = null;
  let activeId = 'overview';
  let periodMode = 'all';
  let periodKey = '';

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
    return parseInt(String(dateKey).slice(0, 4), 10) + '-W' + String(wn).padStart(2, '0');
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
  function safeStr(v) {
    if (v == null) return '';
    return String(v).replace(/\u00a0/g, ' ').trim();
  }
  function isOnTime(interval, whether) {
    if (whether != null && whether !== '') {
      const s = String(whether).toUpperCase().trim();
      if (s === 'YES' || s === 'Y' || s === 'TRUE' || s === '1') return true;
      if (s === 'NO' || s === 'N' || s === 'FALSE' || s === '0') return false;
    }
    if (interval != null && !isNaN(Number(interval))) return Number(interval) <= THRESHOLD_MIN;
    return null;
  }
  function supervisorTarget(name) {
    const cn = canonName(name);
    if (cn && SUPERVISOR_TARGETS[cn] != null) return SUPERVISOR_TARGETS[cn];
    if (name && SUPERVISOR_TARGETS[name] != null) return SUPERVISOR_TARGETS[name];
    // fuzzy
    const low = String(name || '').toLowerCase();
    for (const k of Object.keys(SUPERVISOR_TARGETS)) {
      if (k.toLowerCase() === low) return SUPERVISOR_TARGETS[k];
    }
    return 0.98;
  }
  function expandSupervisors(raw, colW, colX) {
    const names = [];
    function push(v) {
      const s = safeStr(v);
      if (!s) return;
      s.split(/\s*[&/,+]\s*|\s+and\s+/i).forEach(function (p) {
        const t = canonName(p.trim());
        if (t && names.indexOf(t) < 0) names.push(t);
      });
    }
    push(colW); push(colX); push(raw);
    return names.length ? names : ['Unassigned'];
  }

  function detect(workbook, fileName) {
    const name = String(fileName || '').toLowerCase();
    if (/waiting\s*for\s*departure|waiting.?departure|\bwfd\b/.test(name)) return true;
    if (/mainline/.test(name) && /waiting/.test(name)) return true;
    // content
    let blob = '';
    (workbook.SheetNames || []).forEach(function (n) {
      try {
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: null });
        if (sample && sample[0]) blob += ' ' + sample[0].map(h => String(h || '').toLowerCase()).join(' ');
      } catch (e) {}
    });
    if (/interval\s*time/.test(blob) && /whether\s*on\s*time|finish\s*loading/.test(blob)) return true;
    if (/waiting\s*for\s*departure/.test(blob)) return true;
    return false;
  }

  function processWorkbook(workbook) {
    // Prefer DATA (live export); TEMPLATE is sample-only
    let sheetName = null;
    const prefer = ['DATA', 'WAITING FOR DEPARTURE RATE', 'TEMPLATE'];
    for (const p of prefer) {
      if (workbook.SheetNames.includes(p)) { sheetName = p; break; }
    }
    if (!sheetName) {
      for (const n of workbook.SheetNames) {
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: null });
        if (sample.length > 1) {
          const hdr = (sample[0] || []).map(h => String(h || '').toLowerCase()).join(' ');
          if (/whether on time|interval time|actual departure/.test(hdr)) {
            sheetName = n; break;
          }
        }
      }
    }
    if (!sheetName) throw new Error('Waiting for Departure: no DATA sheet with interval / on-time columns');

    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true });
    if (!aoa.length) throw new Error('Waiting for Departure: empty sheet');
    const headers = aoa[0].map(h => (h == null ? '' : String(h).replace(/\n/g, ' ')));
    const col = {};
    headers.forEach(function (h, i) {
      const lower = h.toLowerCase().trim().replace(/\s+/g, ' ');
      if ((lower.includes('operational date') || lower === 'date') && col.date == null) col.date = i;
      if (lower.includes('interval time') && !lower.includes('minutes loading') && col.interval == null) col.interval = i;
      if ((lower.includes('whether on time') || lower.includes('wether on time')) && col.onTime == null) col.onTime = i;
      if (lower.includes('departure dc name') && col.dcName == null) col.dcName = i;
      if (lower === 'dc intended' && col.dcIntended == null) col.dcIntended = i;
      if ((lower.includes('supervisor incharge') || lower.includes('supervisor in-charge') || lower === 'supervisor') && col.supervisor == null) col.supervisor = i;
      if (lower.includes('route name') && col.route == null) col.route = i;
      if ((lower.includes('vehicle plate') || lower === 'plate') && col.plate == null) col.plate = i;
      if ((lower.includes('task list') || lower === 'tasklist') && col.taskId == null) col.taskId = i;
      if (lower.includes('depature region') || lower.includes('departure region')) col.region = i;
      if (lower.includes('truck owner') && col.truckOwner == null) col.truckOwner = i;
    });

    // DC → supervisor map (same as Excel SUPERVISOR INCHARGE formula)
    const DC_SUP = {
      'BatangasDC1': ['Dennis Lizardo'],
      'Batangas DC1': ['Dennis Lizardo'],
      'Cavite DC1': ['Julius Caranguian'],
      'CaviteDC1': ['Julius Caranguian'],
      'DW-Bacoor': ['Julius Caranguian'],
      'DW-Taytay 888': ['Eddrian Reanzares'],
      'LagunaDC1': ['Christopher John Cañon', 'Katrina Bongosia'],
      'Laguna DC1': ['Christopher John Cañon', 'Katrina Bongosia'],
      'LagunaDC2': ['Hajan Haber'],
      'Laguna DC2': ['Hajan Haber'],
      'Lucena': ['Jeffrey Tagsa'],
      'LUCENA NEW DC': ['Jeffrey Tagsa'],
      'Mindoro CalapanDC2': ['Dennis Lizardo'],
      'Mindoro MamburaoDC1': ['Dennis Lizardo']
    };

    const rows = [];
    for (let r = 1; r < aoa.length; r++) {
      const row = aoa[r];
      if (!row || !row.length) continue;
      const get = (idx) => (idx != null ? row[idx] : null);
      const dateKey = parseDateKey(get(col.date));
      if (!dateKey) continue;
      let interval = col.interval != null ? get(col.interval) : null;
      if (typeof interval === 'string') interval = parseFloat(interval);
      if (interval != null && isNaN(interval)) interval = null;
      const onTime = isOnTime(interval, get(col.onTime));
      if (onTime == null && interval == null) continue;

      // Supervisor: prefer explicit columns, then DC map
      let supervisors = [];
      const supervisorRaw = safeStr(get(col.supervisor));
      // Adjacent cols after SUPERVISOR often hold split names (W/X style)
      const extraA = col.supervisor != null && row.length > col.supervisor + 1 ? row[col.supervisor + 1] : null;
      const extraB = col.supervisor != null && row.length > col.supervisor + 2 ? row[col.supervisor + 2] : null;
      supervisors = expandSupervisors(supervisorRaw, extraA, extraB);

      // If still formula text or empty, resolve from DC name
      if (!supervisors.length || supervisors[0] === 'Unassigned' || String(supervisorRaw).indexOf('=') === 0) {
        const dcKey = safeStr(get(col.dcName) || get(col.truckOwner) || get(col.dcIntended));
        if (DC_SUP[dcKey]) supervisors = DC_SUP[dcKey].slice();
        else {
          // partial match
          for (const k of Object.keys(DC_SUP)) {
            if (dcKey && (dcKey.indexOf(k) >= 0 || k.indexOf(dcKey) >= 0)) {
              supervisors = DC_SUP[k].slice();
              break;
            }
          }
        }
      }
      if (!supervisors.length) supervisors = ['Unassigned'];

      rows.push({
        dateKey,
        onTime: onTime === true ? 'YES' : 'NO',
        dc: safeStr(get(col.dcName) || get(col.truckOwner) || get(col.dcIntended)) || '(blank)',
        supervisors,
        supervisor: supervisors.join(', '),
        route: safeStr(get(col.route)),
        plate: safeStr(get(col.plate)),
        taskId: safeStr(get(col.taskId)),
        region: safeStr(get(col.region))
      });
    }
    if (!rows.length) throw new Error('Waiting for Departure: no valid dated rows');
    storedRows = rows;
    pack = buildPack();
    return { count: rows.length };
  }

  function summarize(rows) {
    let yes = 0, no = 0;
    rows.forEach(r => { if (r.onTime === 'YES') yes++; else no++; });
    const total = yes + no;
    return { total, followed: yes, notFollowed: no, rate: total ? yes / total : null };
  }
  function aggregateByDc(rows) {
    const map = new Map();
    rows.forEach(function (r) {
      const key = r.dc || '(blank)';
      if (!map.has(key)) map.set(key, { dc: key, supervisor: r.supervisor || '', total: 0, followed: 0, notFollowed: 0 });
      const c = map.get(key);
      c.total++; if (r.onTime === 'YES') c.followed++; else c.notFollowed++;
    });
    return [...map.values()].map(c => { c.rate = c.total ? c.followed / c.total : null; return c; })
      .sort((a, b) => b.total - a.total || String(a.dc).localeCompare(String(b.dc)));
  }
  function aggregateBySupervisor(rows) {
    const map = new Map();
    rows.forEach(function (r) {
      const names = (r.supervisors && r.supervisors.length) ? r.supervisors : [r.supervisor || 'Unassigned'];
      names.forEach(function (name) {
        name = canonName(name);
        if (!map.has(name)) map.set(name, { supervisor: name, total: 0, followed: 0, notFollowed: 0 });
        const c = map.get(name);
        c.total++; if (r.onTime === 'YES') c.followed++; else c.notFollowed++;
      });
    });
    return [...map.values()].map(c => {
      c.rate = c.total ? c.followed / c.total : null;
      c.target = supervisorTarget(c.supervisor);
      return c;
    }).sort((a, b) => b.total - a.total || String(a.supervisor).localeCompare(String(b.supervisor)));
  }

  function buildPack() {
    if (!storedRows.length) return null;
    const all = storedRows.slice();
    return {
      sheets: {
        overview: { id: 'overview', label: 'Overview', target: DEFAULT_TARGET, rows: all,
          byDc: aggregateByDc(all), bySupervisor: aggregateBySupervisor(all), overall: summarize(all) },
        supHub: { id: 'supHub', label: 'By Supervisor', target: DEFAULT_TARGET, rows: all,
          byDc: aggregateByDc(all), bySupervisor: aggregateBySupervisor(all), overall: summarize(all) },
        byDc: { id: 'byDc', label: 'By DC', target: DEFAULT_TARGET, rows: all,
          byDc: aggregateByDc(all), bySupervisor: aggregateBySupervisor(all), overall: summarize(all) }
      },
      totalRows: all.length
    };
  }

  function filterPeriod(rows) {
    if (!rows || !rows.length) return [];
    if (periodMode === 'all' || !periodKey) return rows;
    if (periodMode === 'week') return rows.filter(r => weekKey(r.dateKey) === periodKey);
    if (periodMode === 'month') return rows.filter(r => monthKey(r.dateKey) === periodKey);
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
    (pack.sheets.supHub.rows || []).forEach(r => { if (r.dateKey) set.add(r.dateKey); });
    return [...set].sort();
  }
  function availableWeeks() {
    const map = new Map();
    allDates().forEach(dk => {
      const wk = weekKey(dk); if (!wk) return;
      if (!map.has(wk)) map.set(wk, { key: wk, label: 'WK ' + (excelWeekNum(dk) || '') });
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(e => e[1]);
  }
  function availableMonths() {
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const set = new Map();
    allDates().forEach(dk => {
      const mk = monthKey(dk); if (!mk) return;
      const p = mk.split('-');
      set.set(mk, months[parseInt(p[1], 10) - 1] + ' ' + p[0]);
    });
    return [...set.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(e => ({ key: e[0], label: e[1] }));
  }
  function periodLabel() {
    if (periodMode === 'week' && periodKey) {
      const w = availableWeeks().find(x => x.key === periodKey);
      return w ? w.label : periodKey;
    }
    if (periodMode === 'month' && periodKey) {
      const m = availableMonths().find(x => x.key === periodKey);
      return m ? m.label : periodKey;
    }
    return 'All dates';
  }
  function rateClass(rate, target) {
    if (rate == null) return 'mid';
    return rate >= (target != null ? target : DEFAULT_TARGET) ? 'ok' : 'bad';
  }

  function renderOverview() {
    if (!pack) {
      return '<div class="sup-empty-state"><div class="sup-empty-ico">⏱️</div>' +
        '<div class="sup-empty-title">No Waiting for Departure data</div></div>';
    }
    const s = sheetView('overview');
    const o = s.overall || {};
    const hit = o.rate != null && o.rate >= DEFAULT_TARGET;
    let h = '<div class="sup-showing">Showing: <strong>' + periodLabel() + '</strong> · ' + (o.total || 0).toLocaleString() + ' departures · Target 97%</div>';
    h += '<div class="sup-overview-grid">';
    // Overall card
    h += '<button type="button" class="sup-overview-card ' + (hit ? 'is-ok' : 'is-bad') + '" data-wfd-goto="supHub">';
    h += '<div class="sup-ov-top"><span class="sup-ov-title">Overall</span>';
    h += '<span class="sup-badge ' + (hit ? 'ok' : 'bad') + '">' + (hit ? 'On target' : 'Below') + '</span></div>';
    h += '<div class="sup-ov-rate ' + (hit ? 'ok' : 'bad') + '">' + pct(o.rate) + '</div>';
    h += '<div class="sup-ov-tgt">Target 97%</div>';
    h += '<div class="sup-ov-stats">';
    h += '<div class="sup-ov-stat"><span class="k">Total</span><span class="v">' + (o.total || 0).toLocaleString() + '</span></div>';
    h += '<div class="sup-ov-stat"><span class="k">On time</span><span class="v pos">' + (o.followed || 0).toLocaleString() + '</span></div>';
    h += '<div class="sup-ov-stat"><span class="k">Late</span><span class="v neg">' + (o.notFollowed || 0).toLocaleString() + '</span></div>';
    h += '</div></button>';
    // Top supervisors
    (s.bySupervisor || []).slice(0, 6).forEach(function (r) {
      const tgt = r.target != null ? r.target : 0.98;
      const ok = r.rate != null && r.rate >= tgt;
      h += '<button type="button" class="sup-overview-card ' + (ok ? 'is-ok' : 'is-bad') + '" data-wfd-goto="supHub">';
      h += '<div class="sup-ov-top"><span class="sup-ov-title">' + (r.supervisor || '—') + '</span>';
      h += '<span class="sup-badge ' + (ok ? 'ok' : 'bad') + '">' + (ok ? 'On target' : 'Below') + '</span></div>';
      h += '<div class="sup-ov-rate ' + (ok ? 'ok' : 'bad') + '">' + pct(r.rate) + '</div>';
      h += '<div class="sup-ov-tgt">Target ' + pct(tgt, 0) + ' · ' + (r.total || 0).toLocaleString() + ' trips</div>';
      h += '</button>';
    });
    h += '</div>';
    return h;
  }

  function tableBySup(list) {
    if (!list || !list.length) return '<div class="sup-empty-state"><div class="sup-empty-title">No supervisor rows</div></div>';
    let h = '<div class="sup-table-block"><h4 class="sup-section-title">By Supervisor In-charge</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>Supervisor</th><th>Total</th><th>On time</th><th>Late</th><th>Target</th><th>Rate</th></tr></thead><tbody>';
    list.forEach(function (r) {
      const tgt = r.target != null ? r.target : 0.98;
      h += '<tr><td class="left"><strong>' + (r.supervisor || '—') + '</strong></td>';
      h += '<td>' + (r.total || 0).toLocaleString() + '</td>';
      h += '<td class="pos">' + (r.followed || 0).toLocaleString() + '</td>';
      h += '<td class="' + (r.notFollowed ? 'neg' : '') + '">' + (r.notFollowed || 0).toLocaleString() + '</td>';
      h += '<td>' + pct(tgt, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, tgt) + '">' + pct(r.rate) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  function tableByDc(list) {
    if (!list || !list.length) return '<div class="sup-empty-state"><div class="sup-empty-title">No DC rows</div></div>';
    let h = '<div class="sup-table-block"><h4 class="sup-section-title">By Departure DC</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>DC</th><th>Supervisor</th><th>Total</th><th>On time</th><th>Late</th><th>Target</th><th>Rate</th></tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr><td class="left"><strong>' + (r.dc || '—') + '</strong></td>';
      h += '<td class="left">' + (r.supervisor || '—') + '</td>';
      h += '<td>' + (r.total || 0).toLocaleString() + '</td>';
      h += '<td class="pos">' + (r.followed || 0).toLocaleString() + '</td>';
      h += '<td class="' + (r.notFollowed ? 'neg' : '') + '">' + (r.notFollowed || 0).toLocaleString() + '</td>';
      h += '<td>' + pct(DEFAULT_TARGET, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, DEFAULT_TARGET) + '">' + pct(r.rate) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }

  function renderSheet(id) {
    const s = sheetView(id === 'byDc' ? 'byDc' : 'supHub');
    if (!s) return '<div class="sup-empty-state"><div class="sup-empty-title">No data</div></div>';
    const o = s.overall || {};
    const hit = o.rate != null && o.rate >= DEFAULT_TARGET;
    let h = '<div class="sup-showing">Showing: <strong>' + periodLabel() + '</strong> · ' + (o.total || 0).toLocaleString() + ' departures</div>';
    h += '<div class="sup-hero ' + (hit ? 'is-ok' : 'is-bad') + '">';
    h += '<div class="sup-hero-kicker">' + (id === 'byDc' ? 'By DC' : 'By Supervisor') + '</div>';
    h += '<div class="sup-hero-rate">' + pct(o.rate) + '</div>';
    h += '<div class="sup-hero-tgt">Target 97%</div></div>';
    h += '<div class="sup-kpi-row">';
    h += '<div class="sup-kpi"><div class="sup-kpi-ico muted">📦</div><div class="sup-kpi-body"><div class="sup-kpi-k">Total</div><div class="sup-kpi-v">' + (o.total || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi ok"><div class="sup-kpi-ico ok">✓</div><div class="sup-kpi-body"><div class="sup-kpi-k">On time</div><div class="sup-kpi-v pos">' + (o.followed || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">✕</div><div class="sup-kpi-body"><div class="sup-kpi-k">Late</div><div class="sup-kpi-v neg">' + (o.notFollowed || 0).toLocaleString() + '</div></div></div>';
    h += '</div>';
    if (id === 'byDc') h += tableByDc(s.byDc);
    else h += tableBySup(s.bySupervisor);
    return h;
  }

  function syncPeriod() {
    const weekSel = document.getElementById('wfdSupPeriodWeek');
    const monthSel = document.getElementById('wfdSupPeriodMonth');
    const weekWrap = document.getElementById('wfdSupPeriodWeekWrap');
    const monthWrap = document.getElementById('wfdSupPeriodMonthWrap');
    const badge = document.getElementById('wfdSupPeriodBadge');
    if (weekSel) {
      const weeks = availableWeeks();
      weekSel.innerHTML = weeks.map(w => '<option value="' + w.key + '">' + w.label + '</option>').join('');
      if (periodMode === 'week' && periodKey) weekSel.value = periodKey;
    }
    if (monthSel) {
      const months = availableMonths();
      monthSel.innerHTML = months.map(m => '<option value="' + m.key + '">' + m.label + '</option>').join('');
      if (periodMode === 'month' && periodKey) monthSel.value = periodKey;
    }
    if (weekWrap) weekWrap.classList.toggle('hidden', periodMode !== 'week');
    if (monthWrap) monthWrap.classList.toggle('hidden', periodMode !== 'month');
    if (badge) badge.textContent = periodLabel();
  }

  function render() {
    const host = document.getElementById('wfdSupView');
    if (!host) return;
    if (storedRows.length) pack = buildPack();
    syncPeriod();
    host.innerHTML = activeId === 'overview' ? renderOverview() : renderSheet(activeId);
    host.querySelectorAll('[data-wfd-goto]').forEach(function (btn) {
      btn.addEventListener('click', function () { setActive(btn.getAttribute('data-wfd-goto')); });
    });
  }

  function setActive(id) {
    activeId = id || 'overview';
    document.querySelectorAll('.wfd-sup-subtab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-wfd-sup-sheet') === activeId);
    });
    render();
  }

  function applyPeriod() {
    const modeSel = document.getElementById('wfdSupPeriodMode');
    const weekSel = document.getElementById('wfdSupPeriodWeek');
    const monthSel = document.getElementById('wfdSupPeriodMonth');
    periodMode = (modeSel && modeSel.value) || 'all';
    if (periodMode === 'week') {
      periodKey = (weekSel && weekSel.value) || '';
      if (!periodKey) {
        const weeks = availableWeeks();
        periodKey = weeks.length ? weeks[weeks.length - 1].key : '';
      }
    } else if (periodMode === 'month') {
      periodKey = (monthSel && monthSel.value) || '';
      if (!periodKey) {
        const months = availableMonths();
        periodKey = months.length ? months[months.length - 1].key : '';
      }
    } else periodKey = '';
    render();
  }

  function exportCsv() {
    if (!pack) { alert('No data to export'); return; }
    const s = sheetView('supHub');
    if (!s) { alert('No supervisor data'); return; }
    const lines = ['#,Supervisor In-charge,Total,On time,Late,Target,Rate'];
    (s.bySupervisor || []).forEach(function (r, i) {
      const name = canonName(r.supervisor || '—');
      lines.push([
        i + 1,
        '"' + name.replace(/"/g, '""') + '"',
        r.total || 0,
        r.followed || 0,
        r.notFollowed || 0,
        pct(r.target != null ? r.target : 0.98, 0),
        pct(r.rate)
      ].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'SPH_WaitingForDeparture_Supervisor_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
  }

  async function processFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true });
    return processWorkbook(wb);
  }

  function getState() {
    return { rowCount: storedRows.length, mappedRows: pack ? pack.totalRows : 0 };
  }

  function getExportSnapshot() {
    if (!pack) {
      if (typeof buildPack === 'function') pack = buildPack();
    }
    if (!pack || !pack.sheets || !pack.sheets.supHub) return null;
    const s = sheetView('supHub');
    if (!s) return null;
    return {
      kind: 'waiting',
      target: 0.97,
      period: (typeof periodLabel === 'function' ? periodLabel() : 'All dates'),
      bySupervisor: s.bySupervisor || [],
      byDc: s.byDc || [],
      overall: s.overall || null
    };
  }

  function getSupervisorRates() {
    if (!pack) pack = buildPack();
    if (!pack || !pack.sheets || !pack.sheets.supHub) return {};
    const out = {};
    (pack.sheets.supHub.bySupervisor || []).forEach(function (r) {
      const name = canonName(r.supervisor || '');
      if (name && r.rate != null) out[name] = r.rate;
    });
    return out;
  }

  function init() {
    document.querySelectorAll('.wfd-sup-subtab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setActive(btn.getAttribute('data-wfd-sup-sheet'));
      });
    });
    const modeSel = document.getElementById('wfdSupPeriodMode');
    const weekSel = document.getElementById('wfdSupPeriodWeek');
    const monthSel = document.getElementById('wfdSupPeriodMonth');
    if (modeSel) modeSel.addEventListener('change', applyPeriod);
    if (weekSel) weekSel.addEventListener('change', applyPeriod);
    if (monthSel) monthSel.addEventListener('change', applyPeriod);
    const exp = document.getElementById('wfdSupExport');
    if (exp) exp.addEventListener('click', exportCsv);
    render();
  }

  function onDataReady() { pack = buildPack(); render(); }

  return {
    detect, processWorkbook, processFile, getState, init, render, onDataReady, setActive, exportCsv, getSupervisorRates, getExportSnapshot
  };
})();
