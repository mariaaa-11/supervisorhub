/* ==========================================================================
   SPH MAINLINE — standalone (not linked to MTT analyzer modules)
   File processor + Supervisor Performance for Mainline Travel Time
   ========================================================================== */
const SphMainline = (() => {
  const SHEET_DEFS = [
    { id: '3plSup', label: 'Supervisor', kind: 'supervisorHub', target: 0.96 },
    { id: 'luzonOwn', label: 'Luzon Own', kind: 'trips', target: 0.97, carrier: 'Own', scope: 'LUZON' },
    { id: 'visminOwn', label: 'Vismin Own', kind: 'trips', target: 0.85, carrier: 'Own', scope: 'VISMIN' },
    { id: 'luzon3pl', label: 'Luzon 3PL', kind: 'trips', target: 0.97, carrier: 'Third party', scope: 'LUZON' },
    { id: 'vismin3pl', label: 'Vismin 3PL', kind: 'trips', target: 0.85, carrier: 'Third party', scope: 'VISMIN' }
  ];

  const DC_NAME_MAP = {
    '490': 'Laguna DC1', '492': 'Laguna DC2', '430': 'Batangas DC1',
    '460': 'Cavite DC1', '9071': 'DW-Taytay 888', '907': 'DW-Taytay 888', '470': 'Lucena'
  };

  const SUPERVISOR_MAP = {
    '490': { 'Own': ['Marvin Trinos'], 'Third party': ['Christopher John Cañon', 'Katrina Bongosia'] },
    '492': { 'Own': ['Hajan Haber'], 'Third party': ['Hajan Haber'] },
    '430': { 'Own': ['Dennis Lizardo'], 'Third party': ['Dennis Lizardo'] },
    '460': { 'Own': ['Julius Caranguian'], 'Third party': ['Julius Caranguian'] },
    '9071': { 'Own': ['Eddrian Reanzares'], 'Third party': ['Eddrian Reanzares'] },
    '907': { 'Own': ['Eddrian Reanzares'], 'Third party': ['Eddrian Reanzares'] },
    '470': { 'Own': ['Jeffrey Tagsa'], 'Third party': ['Jeffrey Tagsa'] }
  };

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
    const [y, m, d] = String(dateKey).split('-').map(Number);
    if (!y || !m || !d) return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    const jan1 = new Date(Date.UTC(y, 0, 1));
    const dayOfYear = Math.floor((date - jan1) / 86400000) + 1;
    return Math.floor((dayOfYear + jan1.getUTCDay() - 1) / 7) + 1;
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

  function classifyRouteType(val) {
    // Official: exact "LUZON ROUTE" / "VISMIN ROUTE" only (same as MttUtils)
    const u = String(val || '').toUpperCase().trim();
    if (u === 'VISMIN ROUTE') return 'VISMIN';
    if (u === 'LUZON ROUTE') return 'LUZON';
    return 'OTHER';
  }
  function classifyCarrier(trucker) {
    const t = String(trucker || '').toUpperCase().replace(/\s+/g, '');
    if (t === 'SELU' || t === 'SWL' || t.indexOf('SELU') >= 0 || t.indexOf('SWL') >= 0) return 'Own';
    return 'Third party';
  }
  function resolveDcCode(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const digits = s.replace(/\.0+$/, '').replace(/[^0-9]/g, '');
    if (digits && SUPERVISOR_MAP[digits]) return digits;
    if (SUPERVISOR_MAP[s]) return s;
    const up = s.toUpperCase().replace(/\s+/g, '');
    for (const code of Object.keys(DC_NAME_MAP)) {
      const nm = DC_NAME_MAP[code].toUpperCase().replace(/\s+/g, '');
      if (up === nm || up.indexOf(nm) >= 0 || nm.indexOf(up) >= 0) return code;
    }
    return '';
  }
  function resolveDcName(code) {
    return (code && DC_NAME_MAP[code]) ? DC_NAME_MAP[code] : (code || '(blank)');
  }
  function resolveSupervisors(dcCode, carrier) {
    const m = SUPERVISOR_MAP[dcCode];
    if (!m) return null;
    const key = carrier === 'Own' ? 'Own' : 'Third party';
    const list = (m[key] && m[key].length) ? m[key] : null;
    return list ? list.slice() : null;
  }

  function detect(workbook) {
    const blob = sheetHeaderBlob(workbook);
    if (/wether\s*on\s*time|whether\s*on\s*time/.test(blob)) return true;
    if (/actual\s*travel\s*time|plan\s*travel\s*time/.test(blob) &&
        /trucker|vehicle\s*type|checker\s*region|luzon|vismin/.test(blob)) return true;
    return false;
  }

  function sheetHeaderBlob(workbook) {
    let blob = '';
    (workbook.SheetNames || []).forEach(function (n) {
      try {
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { header: 1, defval: null });
        if (sample && sample[0]) blob += ' ' + sample[0].map(h => String(h || '').toLowerCase()).join(' ');
      } catch (e) {}
    });
    return blob;
  }

  function processWorkbook(workbook) {
    let sheetName = workbook.SheetNames.includes('DATA') ? 'DATA' : null;
    if (!sheetName) {
      for (const n of workbook.SheetNames) {
        const sample = XLSX.utils.sheet_to_json(workbook.Sheets[n], { defval: null });
        if (sample.length && Object.keys(sample[0]).some(k => /wether on time|whether on time|actual travel time/i.test(k))) {
          sheetName = n; break;
        }
      }
    }
    if (!sheetName) throw new Error('Mainline: no DATA sheet with travel-time columns');

    const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: null, raw: true });
    if (!aoa.length) throw new Error('Mainline: DATA sheet empty');

    const headers = aoa[0].map(h => (h == null ? '' : String(h)));
    const col = {};
    headers.forEach((h, i) => {
      const lower = h.toLowerCase().trim().replace(/\n/g, ' ');
      if (lower.includes('wether on time') || lower.includes('whether on time')) col.onTime = i;
      if (lower.includes('actual travel time')) col.actualTT = i;
      if (lower.includes('plan travel time')) col.planTT = i;
      if (lower === 'route label') col.routeLabel = i;
      if (lower === 'route') {
        if (col.routeType == null) col.routeType = i; else col.routeTypeAlt = i;
      }
      if (lower.includes('vehiclerier') || (lower.includes('trucker') && !lower.includes('name'))) col.truckerAbbr = i;
      if (lower.includes('trucker name')) col.truckerName = i;
      if (lower.includes('dc intended')) col.dcIntended = i;
      if (lower.includes('truck ownner') || lower.includes('carrier owner') || lower.includes('车辆归属')) col.owner = i;
      if (lower === 'checker region' || lower.includes('checker region')) col.checkerRegion = i;
      if (lower === 'region' || lower === 'region intended') col.region = i;
      if (lower.includes('actual arrival') || lower.includes('check in')) col.arrival = i;
      if (lower.includes('actual departure') || lower.includes('check out')) col.departure = i;
      if (lower === 'date') col.date = i;
      if (lower.includes('task status')) col.status = i;
      if (lower.includes('number plate') || lower === 'plate' || lower.includes('plate number')) col.plate = i;
      if (lower === 'task id' || lower === 'taskid' || lower.includes('task list')) col.taskId = i;
    });

    function looksLikeRouteType(val) {
      const u = String(val || '').toUpperCase().trim();
      return u === 'LUZON ROUTE' || u === 'VISMIN ROUTE';
    }
    let routeTypeIdx = col.routeType;
    if (routeTypeIdx != null) {
      const sample = aoa.slice(1, 80).map(r => r[routeTypeIdx]);
      const hits = sample.filter(looksLikeRouteType).length;
      if (hits < 3 && col.routeTypeAlt != null) {
        const sample2 = aoa.slice(1, 80).map(r => r[col.routeTypeAlt]);
        if (sample2.filter(looksLikeRouteType).length > hits) routeTypeIdx = col.routeTypeAlt;
      }
    }

    // Same rules as mttFileProcessor: map all rows, then keep SLU + status
    const normalized = aoa.slice(1).map(function (r) {
      const get = (idx) => (idx != null ? r[idx] : null);
      // Arrival date is primary (same as analyzer)
      const arrivalVal = (col.arrival != null ? get(col.arrival) : null) ?? (col.date != null ? get(col.date) : null);
      const dateKey = parseDateKey(arrivalVal);
      const owner = String(get(col.owner) || '').toUpperCase().trim();
      const status = String(get(col.status) || '').trim();
      const routeType = classifyRouteType(routeTypeIdx != null ? get(routeTypeIdx) : null);
      const trucker = String(get(col.truckerName) || get(col.truckerAbbr) || '').trim();
      const onTimeRaw = String(get(col.onTime) || '').toUpperCase().trim();
      return {
        dateKey,
        owner,
        status,
        onTime: onTimeRaw, // keep raw; YES check later
        routeType,
        route: String(get(col.routeLabel) || '').trim(),
        region: String(get(col.checkerRegion) || get(col.region) || '').trim(),
        trucker,
        plate: String(get(col.plate) || '').trim(),
        taskId: String(get(col.taskId) || '').trim(),
        dcIntended: get(col.dcIntended)
      };
    }).filter(function (r) { return !!r.dateKey; });

    // Official filter: Truck Owner = SLU only · Completed / On the way
    const slu = normalized.filter(function (r) {
      if (r.owner !== 'SLU') return false;
      if (!r.status) return true;
      const s = r.status.toLowerCase();
      return s.includes('completed') || s.includes('on the way');
    });

    if (!slu.length) {
      throw new Error('Mainline: no SLU (Truck Owner) trips with valid arrival dates found');
    }

    storedRows = slu;
    pack = buildPack();
    return { count: slu.length };
  }

  function normalizeFromData() {
    const out = [];
    storedRows.forEach(function (r) {
      // Same as MttSupervisor: only LUZON / VISMIN mapped DCs
      if (r.routeType !== 'LUZON' && r.routeType !== 'VISMIN') return;
      const code = resolveDcCode(r.dcIntended);
      if (!code || !SUPERVISOR_MAP[code]) return;
      const carrier = classifyCarrier(r.trucker);
      const supervisors = resolveSupervisors(code, carrier);
      if (!supervisors || !supervisors.length) return;
      const onTime = String(r.onTime || '').toUpperCase() === 'YES' ? 'YES' : 'NO';
      out.push({
        dateKey: r.dateKey, onTime: onTime,
        dc: resolveDcName(code), code, carrier,
        supervisors, supervisor: supervisors.join(', '),
        region: r.region || '', route: r.route || '',
        routeType: r.routeType, trucker: r.trucker || '',
        taskId: r.taskId || '', plate: r.plate || ''
      });
    });
    return out.filter(r => !!r.dateKey);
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
      const key = r.code || r.dc;
      if (!map.has(key)) map.set(key, { dc: r.dc, code: r.code || '', supervisor: r.supervisor || '', total: 0, followed: 0, notFollowed: 0 });
      const c = map.get(key);
      c.total++; if (r.onTime === 'YES') c.followed++; else c.notFollowed++;
      if (!c.supervisor && r.supervisor) c.supervisor = r.supervisor;
    });
    return [...map.values()].map(c => { c.rate = c.total ? c.followed / c.total : null; return c; })
      .sort((a, b) => b.total - a.total || String(a.dc).localeCompare(String(b.dc)));
  }
  function aggregateBySupervisor(rows) {
    const map = new Map();
    rows.forEach(function (r) {
      const names = (r.supervisors && r.supervisors.length) ? r.supervisors : [r.supervisor || 'Unassigned'];
      names.forEach(function (name) {
        if (!map.has(name)) map.set(name, { supervisor: name, total: 0, followed: 0, notFollowed: 0 });
        const c = map.get(name);
        c.total++; if (r.onTime === 'YES') c.followed++; else c.notFollowed++;
      });
    });
    return [...map.values()].map(c => { c.rate = c.total ? c.followed / c.total : null; return c; })
      .sort((a, b) => b.total - a.total || String(a.supervisor).localeCompare(String(b.supervisor)));
  }
  function filterScopeCarrier(list, scope, carrier) {
    return list.filter(function (r) {
      if (scope === 'LUZON' && r.routeType !== 'LUZON') return false;
      if (scope === 'VISMIN' && r.routeType !== 'VISMIN') return false;
      if (carrier && r.carrier !== carrier) return false;
      return true;
    });
  }
  function buildPack() {
    const all = normalizeFromData();
    if (!all.length) return null;
    const sheets = {};
    SHEET_DEFS.forEach(function (def) {
      const rows = def.kind === 'supervisorHub' ? all.slice() : filterScopeCarrier(all, def.scope, def.carrier);
      sheets[def.id] = {
        id: def.id, label: def.label, kind: def.kind, target: def.target,
        carrier: def.carrier || '', scope: def.scope || '',
        rows, byDc: aggregateByDc(rows), bySupervisor: aggregateBySupervisor(rows),
        overall: summarize(rows)
      };
    });
    return { source: 'DATA', sheets, totalRows: all.length };
  }

  function filterRowsByPeriod(rows) {
    if (!rows || !rows.length) return [];
    if (periodMode === 'all' || !periodKey) return rows;
    if (periodMode === 'week') return rows.filter(r => weekKey(r.dateKey) === periodKey);
    if (periodMode === 'month') return rows.filter(r => monthKey(r.dateKey) === periodKey);
    return rows;
  }
  function sheetView(id) {
    if (!pack || !pack.sheets[id]) return null;
    const s = pack.sheets[id];
    const rows = filterRowsByPeriod(s.rows || []);
    return {
      id: s.id, label: s.label, kind: s.kind, target: s.target,
      overall: summarize(rows), byDc: aggregateByDc(rows), bySupervisor: aggregateBySupervisor(rows), rows
    };
  }
  function allDateKeys() {
    if (!pack) return [];
    const set = new Set();
    Object.keys(pack.sheets).forEach(id => (pack.sheets[id].rows || []).forEach(r => { if (r.dateKey) set.add(r.dateKey); }));
    return [...set].sort();
  }
  function availableWeeks() {
    const map = new Map();
    allDateKeys().forEach(dk => {
      const wk = weekKey(dk); if (!wk) return;
      if (!map.has(wk)) map.set(wk, { key: wk, label: 'WK ' + (excelWeekNum(dk) || '') });
    });
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(e => e[1]);
  }
  function availableMonths() {
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const set = new Map();
    allDateKeys().forEach(dk => {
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
    if (target != null) return rate >= target ? 'ok' : 'bad';
    if (rate >= 0.95) return 'ok';
    if (rate >= 0.90) return 'mid';
    return 'bad';
  }

  function renderOverview() {
    if (!pack) {
      return '<div class="sup-empty-state"><div class="sup-empty-ico">👤</div>' +
        '<div class="sup-empty-title">No supervisor data</div></div>';
    }
    let h = '<div class="sup-overview-grid">';
    SHEET_DEFS.forEach(function (def) {
      const s = sheetView(def.id);
      if (!s || !s.overall.total) {
        h += '<div class="sup-overview-card is-missing"><div class="sup-ov-top"><span class="sup-ov-title">' + def.label +
          '</span><span class="sup-badge muted">Empty</span></div><div class="sup-ov-miss">No matching trips</div></div>';
        return;
      }
      const o = s.overall;
      const hit = o.rate != null && o.rate >= def.target;
      h += '<button type="button" class="sup-overview-card ' + (hit ? 'is-ok' : 'is-bad') + '" data-sph-mtt-goto="' + def.id + '">';
      h += '<div class="sup-ov-top"><span class="sup-ov-title">' + def.label + '</span>';
      h += '<span class="sup-badge ' + (hit ? 'ok' : 'bad') + '">' + (hit ? 'On target' : 'Below') + '</span></div>';
      h += '<div class="sup-ov-rate ' + (hit ? 'ok' : 'bad') + '">' + pct(o.rate) + '</div>';
      h += '<div class="sup-ov-tgt">Target ' + pct(def.target, 0) + '</div>';
      h += '<div class="sup-ov-stats">';
      h += '<div class="sup-ov-stat"><span class="k">Total</span><span class="v">' + (o.total || 0).toLocaleString() + '</span></div>';
      h += '<div class="sup-ov-stat"><span class="k">Followed</span><span class="v pos">' + (o.followed || 0).toLocaleString() + '</span></div>';
      h += '<div class="sup-ov-stat"><span class="k">Late</span><span class="v neg">' + (o.notFollowed || 0).toLocaleString() + '</span></div>';
      h += '</div></button>';
    });
    h += '</div>';
    return h;
  }

  function tableBySupervisor(list, target) {
    if (!list || !list.length) return '<div class="sup-empty-state"><div class="sup-empty-title">No supervisor rows</div></div>';
    let h = '<div class="sup-table-block"><h4 class="sup-section-title">By Supervisor In-charge</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>Supervisor</th><th>Total</th><th>Followed</th><th>Not followed</th><th>Target</th><th>Rate</th></tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr><td class="left"><strong>' + (r.supervisor || '—') + '</strong></td>';
      h += '<td>' + (r.total || 0).toLocaleString() + '</td>';
      h += '<td class="pos">' + (r.followed || 0).toLocaleString() + '</td>';
      h += '<td class="' + (r.notFollowed ? 'neg' : '') + '">' + (r.notFollowed || 0).toLocaleString() + '</td>';
      h += '<td>' + pct(target, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, target) + '">' + pct(r.rate) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  function tableByDc(list, target) {
    if (!list || !list.length) return '<div class="sup-empty-state"><div class="sup-empty-title">No DC rows</div></div>';
    let h = '<div class="sup-table-block"><h4 class="sup-section-title">By DC Intended</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>DC Name</th><th>Supervisor</th><th>Total</th><th>Followed</th><th>Not followed</th><th>Target</th><th>Rate</th></tr></thead><tbody>';
    list.forEach(function (r) {
      h += '<tr><td class="left"><strong>' + (r.dc || '—') + '</strong>';
      if (r.code) h += ' <span class="sup-dc-chip">' + r.code + '</span>';
      h += '</td><td class="left">' + (r.supervisor || '—') + '</td>';
      h += '<td>' + (r.total || 0).toLocaleString() + '</td>';
      h += '<td class="pos">' + (r.followed || 0).toLocaleString() + '</td>';
      h += '<td class="' + (r.notFollowed ? 'neg' : '') + '">' + (r.notFollowed || 0).toLocaleString() + '</td>';
      h += '<td>' + pct(target, 0) + '</td>';
      h += '<td class="rate-cell ' + rateClass(r.rate, target) + '">' + pct(r.rate) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }

  function renderSheet(id) {
    const s = sheetView(id);
    if (!s) return '<div class="sup-empty-state"><div class="sup-empty-title">No data</div></div>';
    const o = s.overall || {};
    const hit = o.rate != null && o.rate >= s.target;
    let h = '<div class="sup-showing">Showing: <strong>' + periodLabel() + '</strong> · ' + (o.total || 0).toLocaleString() + ' trips</div>';
    h += '<div class="sup-hero ' + (hit ? 'is-ok' : 'is-bad') + '">';
    h += '<div class="sup-hero-kicker">' + s.label + '</div>';
    h += '<div class="sup-hero-rate">' + pct(o.rate) + '</div>';
    h += '<div class="sup-hero-tgt">Target ' + pct(s.target, 0) + '</div></div>';
    h += '<div class="sup-kpi-row">';
    h += '<div class="sup-kpi"><div class="sup-kpi-ico muted">📦</div><div class="sup-kpi-body"><div class="sup-kpi-k">Total</div><div class="sup-kpi-v">' + (o.total || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi ok"><div class="sup-kpi-ico ok">✓</div><div class="sup-kpi-body"><div class="sup-kpi-k">Followed</div><div class="sup-kpi-v pos">' + (o.followed || 0).toLocaleString() + '</div></div></div>';
    h += '<div class="sup-kpi bad"><div class="sup-kpi-ico bad">✕</div><div class="sup-kpi-body"><div class="sup-kpi-k">Not followed</div><div class="sup-kpi-v neg">' + (o.notFollowed || 0).toLocaleString() + '</div></div></div>';
    h += '</div>';
    h += tableBySupervisor(s.bySupervisor, s.target);
    h += tableByDc(s.byDc, s.target);
    return h;
  }

  function syncPeriodSelects() {
    const weekSel = document.getElementById('supPeriodWeek');
    const monthSel = document.getElementById('supPeriodMonth');
    const weekWrap = document.getElementById('supPeriodWeekWrap');
    const monthWrap = document.getElementById('supPeriodMonthWrap');
    const badge = document.getElementById('supPeriodBadge');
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
    const host = document.getElementById('mttSupView');
    if (!host) return;
    if (pack) pack = buildPack();
    syncPeriodSelects();
    host.innerHTML = activeId === 'overview' ? renderOverview() : renderSheet(activeId);
    host.querySelectorAll('[data-sph-mtt-goto]').forEach(function (btn) {
      btn.addEventListener('click', function () { setActive(btn.getAttribute('data-sph-mtt-goto')); });
    });
  }

  function setActive(id) {
    activeId = id || 'overview';
    document.querySelectorAll('.mtt-sup-subtab').forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.supSheet === activeId);
    });
    render();
  }

  function applyPeriodFromUI() {
    const modeSel = document.getElementById('supPeriodMode');
    const weekSel = document.getElementById('supPeriodWeek');
    const monthSel = document.getElementById('supPeriodMonth');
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
    const lines = ['Sheet,Supervisor,DC,Code,Total,Followed,NotFollowed,Rate,Target'];
    SHEET_DEFS.forEach(function (def) {
      const s = sheetView(def.id);
      if (!s) return;
      (s.bySupervisor || []).forEach(function (r) {
        lines.push([def.label, r.supervisor, '', '', r.total, r.followed, r.notFollowed, pct(r.rate), pct(def.target, 0)].join(','));
      });
      (s.byDc || []).forEach(function (r) {
        lines.push([def.label, r.supervisor, r.dc, r.code, r.total, r.followed, r.notFollowed, pct(r.rate), pct(def.target, 0)].join(','));
      });
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'SPH_Mainline_Supervisor_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
  }

  async function processFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true });
    return processWorkbook(wb);
  }

  function getState() {
    return { storedRows, pack, rowCount: storedRows.length, mappedRows: pack ? pack.totalRows : 0 };
  }

  function init() {
    document.querySelectorAll('.mtt-sup-subtab').forEach(function (btn) {
      btn.addEventListener('click', function () { setActive(btn.dataset.supSheet); });
    });
    const modeSel = document.getElementById('supPeriodMode');
    const weekSel = document.getElementById('supPeriodWeek');
    const monthSel = document.getElementById('supPeriodMonth');
    if (modeSel) modeSel.addEventListener('change', applyPeriodFromUI);
    if (weekSel) weekSel.addEventListener('change', applyPeriodFromUI);
    if (monthSel) monthSel.addEventListener('change', applyPeriodFromUI);
    const exp = document.getElementById('mttSupExport');
    if (exp) exp.addEventListener('click', exportCsv);
    render();
  }

  function onDataReady() { pack = buildPack(); render(); }

  function getExportSnapshot() {
    if (!pack) pack = buildPack();
    if (!pack || !pack.sheets) return null;
    const id = pack.sheets['3plSup'] ? '3plSup' : Object.keys(pack.sheets)[0];
    const s = sheetView(id);
    if (!s) return null;
    const def = (typeof SHEET_DEFS !== 'undefined' ? SHEET_DEFS : []).find(function (d) { return d.id === id; }) || {};
    return {
      kind: 'mainline',
      target: def.target != null ? def.target : 0.96,
      period: (typeof periodLabel === 'function' ? periodLabel() : 'All dates'),
      bySupervisor: s.bySupervisor || [],
      byDc: s.byDc || [],
      overall: s.overall || null
    };
  }

  function getSupervisorRates() {
    if (!pack) pack = buildPack();
    if (!pack || !pack.sheets || !pack.sheets['3plSup']) return {};
    const out = {};
    (pack.sheets['3plSup'].bySupervisor || []).forEach(function (r) {
      if (r.supervisor && r.rate != null) out[r.supervisor] = r.rate;
    });
    return out;
  }

  return {
    detect, processWorkbook, processFile, getState, init, render, onDataReady, setActive, exportCsv, getSupervisorRates, getExportSnapshot
  };
})();
