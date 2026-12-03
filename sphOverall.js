/* ==========================================================================
   SPH OVERALL — Fleet SPV KPI grading (from SLU FLEET SPV KPI workbook)
   Scoring rules (same as Excel notes):
     Rate metrics: SCORE = MIN(100, ROUND(100 - (target - achieve)*500, 0))
       → −5 pts per 1% below target; cap 100; never bonus above target
     Attendance: (days / workingDays) * 100
     Accident: each guilty accident deducts 10 from overall
   Profiles:
     Standard branchline SPV: App 20% + Dep 20% + TT 20% + MTT 20% + Fuel 30% + Exec 10% + Att 10%
     Joyce Serraon: App 20% + Dep 20% + TT 40% + Fuel 30% + Exec 10% + Att 10% (no mainline)
     Marvin Trinos: MTT 60% + Fuel 40% + Exec 10% + Att 10%
   ========================================================================== */
const SphOverall = (() => {
  // DC SPV score: MIN(100, ROUND(100 - (target - achieve) * mult, 0))
  // mult 500 = −5 pts per 1%; mult 1000 = −10 pts per 1% (used for some WFD / MTT cells)
  const RATE_SCORE = function (achieve, target, mult) {
    if (achieve == null || target == null || isNaN(achieve) || isNaN(target)) return null;
    const m = mult != null ? mult : 500;
    return Math.min(100, Math.round(100 - (target - achieve) * m));
  };

  // 3PL: above-target can gain (Excel uses 100+((ach-tgt)*1000) capped)
  const RATE_SCORE_3PL = function (achieve, target) {
    if (achieve == null || target == null || isNaN(achieve) || isNaN(target)) return null;
    if (achieve >= target) return Math.min(100, Math.round(100 + (achieve - target) * 1000));
    return Math.min(100, Math.round(100 - (target - achieve) * 1000));
  };

  // Normalize supervisor names for matching across modules / sheets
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
    if (n == null) return '';
    const s = String(n).replace(/\s+/g, ' ').trim();
    if (!s || s === 'Unassigned') return s || 'Unassigned';
    const key = s.toLowerCase();
    if (NAME_CANON[key]) return NAME_CANON[key];
    return s;
  }

  /*
   * Weight profiles = DC SPV column F formulas (per supervisor).
   * Standard (Julius, Dennis, Carlos, Eddrian, Jeffrey):
   *   App20 + Dep10 + TT10 + MTT20 + WFD15 + Fuel25 + Exec20 − Acc*10
   * Joyce: App20 + Dep15 + TT40 + Fuel25 + Exec20 − Acc*10
   * Haber: App10 + Dep10 + TT10 + MTT10 + WFD15 + Fuel10 + Exec20 + Op40 − Acc*10
   * Katrina / Christopher: MTT30 + WFD10 + 3PL10 + Exec20 + Op40 − Acc*10
   * Marvin: MTT20 + WFD10 + Fuel20 + Exec20 + Op40 − Acc*10
   */
  const PROFILES = {
    standard: {
      label: 'DC SPV standard',
      weights: { app: 0.20, dep: 0.10, travel: 0.10, mainline: 0.20, wfd: 0.15, fuel: 0.25, exec: 0.20, op: 0, pl3: 0 },
      targets: { app: 0.99, dep: 0.97, travel: 0.985, mainline: 0.97, wfd: 0.99, pl3: null },
      mult: { app: 500, dep: 500, travel: 500, mainline: 500, wfd: 1000 }
    },
    julius: {
      label: 'DC SPV · Cavite',
      weights: { app: 0.20, dep: 0.10, travel: 0.10, mainline: 0.20, wfd: 0.15, fuel: 0.25, exec: 0.20, op: 0, pl3: 0 },
      targets: { app: 0.99, dep: 0.97, travel: 0.985, mainline: 0.97, wfd: 0.98, pl3: null },
      mult: { app: 500, dep: 500, travel: 500, mainline: 1000, wfd: 1000 }
    },
    joyce: {
      label: 'DC SPV · Palawan',
      weights: { app: 0.20, dep: 0.15, travel: 0.40, mainline: 0, wfd: 0, fuel: 0.25, exec: 0.20, op: 0, pl3: 0 },
      targets: { app: 0.99, dep: 0.97, travel: 0.985, mainline: null, wfd: null, pl3: null },
      mult: { app: 500, dep: 500, travel: 500 }
    },
    haber: {
      label: 'DC SPV · Laguna + Op',
      weights: { app: 0.10, dep: 0.10, travel: 0.10, mainline: 0.10, wfd: 0.15, fuel: 0.10, exec: 0.20, op: 0.40, pl3: 0 },
      targets: { app: 0.99, dep: 0.97, travel: 0.985, mainline: 0.97, wfd: 0.99, pl3: null },
      mult: { app: 500, dep: 500, travel: 500, mainline: 500, wfd: 1000 }
    },
    mainline3pl: {
      label: 'DC SPV · Mainline 3PL',
      weights: { app: 0, dep: 0, travel: 0, mainline: 0.30, wfd: 0.10, fuel: 0, exec: 0.20, op: 0.40, pl3: 0.10 },
      targets: { app: null, dep: null, travel: null, mainline: 0.85, wfd: 0.98, pl3: 0.15 },
      mult: { mainline: 500, wfd: 1000 }
    },
    marvin: {
      label: 'DC SPV · Mainline Own',
      weights: { app: 0, dep: 0, travel: 0, mainline: 0.20, wfd: 0.10, fuel: 0.20, exec: 0.20, op: 0.40, pl3: 0 },
      targets: { app: null, dep: null, travel: null, mainline: 0.85, wfd: 0.98, pl3: null },
      mult: { mainline: 500, wfd: 1000 }
    }
  };

  function profileFor(name) {
    const c = canonName(name).toLowerCase();
    if (c.indexOf('joyce') >= 0) return PROFILES.joyce;
    if (c.indexOf('haber') >= 0 || c.indexOf('hajan') >= 0) return PROFILES.haber;
    if (c.indexOf('marvin') >= 0 || c.indexOf('trinos') >= 0) return PROFILES.marvin;
    if (c.indexOf('katrina') >= 0 || c.indexOf('bongosia') >= 0) return PROFILES.mainline3pl;
    if (c.indexOf('cañon') >= 0 || c.indexOf('canon') >= 0 || c.indexOf('christopher') >= 0) return PROFILES.mainline3pl;
    if (c.indexOf('julius') >= 0 || c.indexOf('caranguian') >= 0) return PROFILES.julius;
    return PROFILES.standard;
  }

  let kpiRows = [];       // from KPI workbook DAILY + fuel/attendance
  let embeddedRates = {}; // supervisor → { app, dep, travel, mainline, wfd } from KPI paste tables
  let periodLabelText = '';
  let sourceFile = '';

  function detect(workbook) {
    const names = (workbook.SheetNames || []).map(s => String(s).toUpperCase());
    if (names.some(n => n === 'DAILY' || n === 'DC SPV' || n.indexOf('TEMPLATE') >= 0)) return true;
    const blob = (workbook.SheetNames || []).join(' ').toLowerCase();
    return /fleet\s*spv|kpi\s*grading/.test(blob);
  }

  function parseRateTables(aoa) {
    // Scan DC SPV / Sheet2 style pasted supervisor tables
    const out = {};
    let mode = null; // app | dep | travel | mainline
    for (let i = 0; i < aoa.length; i++) {
      const row = aoa[i] || [];
      const a0 = String(row[0] || '').toLowerCase();
      if (a0.indexOf('app usage') >= 0) { mode = 'app'; continue; }
      if (a0.indexOf('departure') >= 0 && a0.indexOf('supervisor') >= 0) { mode = 'dep'; continue; }
      if (a0.indexOf('branchline') >= 0 && a0.indexOf('travel') >= 0) { mode = 'travel'; continue; }
      if (a0.indexOf('mainline') >= 0 && a0.indexOf('travel') >= 0) { mode = 'mainline'; continue; }
      if (a0.indexOf('waiting for departure') >= 0) { mode = 'wfd'; continue; }
      if (!mode) continue;
      // header row
      if (/supervisor/i.test(String(row[1] || '')) || String(row[0]) === '#') continue;
      const name = row[1];
      const rate = row[6];
      if (!name || typeof name !== 'string') continue;
      if (rate == null || isNaN(Number(rate))) continue;
      const cn = canonName(name);
      if (!out[cn]) out[cn] = {};
      out[cn][mode] = Number(rate);
    }
    return out;
  }

  function processWorkbook(workbook) {
    const dailyName = workbook.SheetNames.find(n => String(n).toUpperCase() === 'DAILY') || workbook.SheetNames[0];
    const daily = XLSX.utils.sheet_to_json(workbook.Sheets[dailyName], { header: 1, defval: null, raw: true });

    // Date label
    for (let r = 0; r < Math.min(5, daily.length); r++) {
      const row = daily[r] || [];
      for (let c = 0; c < row.length; c++) {
        if (String(row[c] || '').toLowerCase().indexOf('date') >= 0 && row[c + 1]) {
          periodLabelText = String(row[c + 1]);
        }
      }
    }

    const rows = [];
    // Standard block starts around row with "Albert" etc. — scan for known names
    for (let i = 0; i < daily.length; i++) {
      const row = daily[i] || [];
      const nameCell = row[3]; // col D (0-index 3) in the sample
      if (!nameCell || typeof nameCell !== 'string') continue;
      const name = canonName(nameCell);
      if (!name || name.length < 3) continue;
      // skip headers
      if (/slu spv|supervisor/i.test(name)) continue;

      const fuel = row[17] != null && !isNaN(Number(row[17])) ? Number(row[17]) : null; // R
      const exec = row[18] != null && !isNaN(Number(row[18])) ? Number(row[18]) : null; // S
      const attAchieve = row[19] != null && !isNaN(Number(row[19])) ? Number(row[19]) : null; // T
      const attTarget = row[20] != null && !isNaN(Number(row[20])) ? Number(row[20]) : null; // U
      const attScore = row[21] != null && !isNaN(Number(row[21])) ? Number(row[21]) : null; // V
      const accident = row[22] != null && !isNaN(Number(row[22])) ? Number(row[22]) : 0;

      // Also try fuel block lower in sheet (col B style)
      rows.push({
        name,
        fuelScore: fuel,
        execScore: exec,
        attAchieve,
        attTarget,
        attScore,
        accident: accident || 0,
        profile: profileFor(name)
      });
    }

    // Deduplicate by name (keep first with most filled fields)
    const byName = new Map();
    rows.forEach(function (r) {
      if (!byName.has(r.name)) byName.set(r.name, r);
      else {
        const prev = byName.get(r.name);
        if ((r.fuelScore != null) && prev.fuelScore == null) byName.set(r.name, r);
      }
    });
    kpiRows = [...byName.values()];

    // Embedded rate tables from DC SPV / Sheet2
    embeddedRates = {};
    ['DC SPV', 'Sheet2', 'DAILY'].forEach(function (sn) {
      const real = workbook.SheetNames.find(n => String(n).toUpperCase() === sn.toUpperCase());
      if (!real) return;
      const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[real], { header: 1, defval: null, raw: true });
      const parsed = parseRateTables(aoa);
      Object.keys(parsed).forEach(function (k) {
        if (!embeddedRates[k]) embeddedRates[k] = {};
        Object.assign(embeddedRates[k], parsed[k]);
      });
    });

    // Fuel block on DAILY (lower section) — names in col A/B
    for (let i = 0; i < daily.length; i++) {
      const row = daily[i] || [];
      const maybeName = row[0] || row[3];
      if (!maybeName || typeof maybeName !== 'string') continue;
      const cn = canonName(maybeName);
      const totalFuel = row[1] != null && !isNaN(Number(row[1])) ? Number(row[1]) : null;
      if (totalFuel != null && cn && byName.has(cn)) {
        const r = byName.get(cn);
        if (r.fuelScore == null) r.fuelScore = totalFuel;
      }
    }


    // DC SPV sheet: fuel score (Y), exec (Z), accident (AA), operation score (col 32 / AF)
    (function parseDcSpv() {
      const real = workbook.SheetNames.find(n => String(n).toUpperCase() === 'DC SPV');
      if (!real) return;
      const aoa = XLSX.utils.sheet_to_json(workbook.Sheets[real], { header: 1, defval: null, raw: true });
      for (let i = 0; i < aoa.length; i++) {
        const row = aoa[i] || [];
        // name is typically col E (index 4)
        const rawName = row[4];
        if (!rawName || typeof rawName !== 'string') continue;
        const cn = canonName(rawName);
        if (!cn || cn.length < 3) continue;
        let rec = byName.get(cn);
        if (!rec) {
          rec = { name: cn, fuelScore: null, execScore: null, opScore: null, attAchieve: null, attTarget: null, attScore: null, accident: 0, pl3Achieve: null, profile: profileFor(cn) };
          byName.set(cn, rec);
          kpiRows.push(rec);
        }
        // Fuel SCORE col Y = index 24; Exec Z = 25; Accident AA = 26; Op AF = 31
        const fuel = row[24];
        const exec = row[25];
        const acc = row[26];
        const op = row[31];
        const pl3 = row[21]; // ACHIEVE 3PL
        if (fuel != null && !isNaN(Number(fuel)) && typeof fuel !== 'string') rec.fuelScore = Number(fuel);
        if (exec != null && !isNaN(Number(exec))) rec.execScore = Number(exec);
        if (acc != null && !isNaN(Number(acc))) rec.accident = Number(acc);
        if (op != null && !isNaN(Number(op))) rec.opScore = Number(op);
        if (pl3 != null && !isNaN(Number(pl3))) rec.pl3Achieve = Number(pl3);
      }
      kpiRows = [...byName.values()];
    })();

    return { supervisors: kpiRows.length, rates: Object.keys(embeddedRates).length };
  }

  function liveRatesFromModules() {
    const live = {};
    function put(name, key, rate) {
      const cn = canonName(name);
      if (!cn || rate == null) return;
      if (!live[cn]) live[cn] = {};
      live[cn][key] = rate;
    }
    try {
      if (typeof SphBranchline !== 'undefined') {
        const st = SphBranchline.getState();
        // Need access to bySupervisor — expose via pack if available
        if (SphBranchline._debugPack) {
          // optional
        }
      }
    } catch (e) {}
    // Prefer embedded rates from KPI file; live module rates if we can read packs
    if (typeof SphAppUsage !== 'undefined' && SphAppUsage.getSupervisorRates) {
      const rates = SphAppUsage.getSupervisorRates();
      Object.keys(rates || {}).forEach(function (k) {
        put(k, 'app', rates[k]);
      });
    }
    if (typeof SphBranchline !== 'undefined' && SphBranchline.getSupervisorRates) {
      const rates = SphBranchline.getSupervisorRates();
      Object.keys(rates || {}).forEach(function (k) {
        Object.keys(rates[k]).forEach(function (metric) {
          put(k, metric, rates[k][metric]);
        });
      });
    }
    if (typeof SphMainline !== 'undefined' && SphMainline.getSupervisorRates) {
      const rates = SphMainline.getSupervisorRates();
      Object.keys(rates || {}).forEach(function (k) {
        put(k, 'mainline', rates[k]);
      });
    }
    if (typeof SphWaiting !== 'undefined' && SphWaiting.getSupervisorRates) {
      const rates = SphWaiting.getSupervisorRates();
      Object.keys(rates || {}).forEach(function (k) {
        put(k, 'wfd', rates[k]);
      });
    }
    return live;
  }

  function mergeRates() {
    const live = liveRatesFromModules();
    const merged = {};
    function ensure(n) {
      const cn = canonName(n);
      if (!merged[cn]) merged[cn] = {};
      return merged[cn];
    }
    Object.keys(embeddedRates).forEach(function (n) {
      Object.assign(ensure(n), embeddedRates[n]);
    });
    Object.keys(live).forEach(function (n) {
      Object.assign(ensure(n), live[n]);
    });
    return merged;
  }

  function buildCards() {
    const rates = mergeRates();
    // Union of KPI names + rate names
    const names = new Set(kpiRows.map(r => r.name));
    Object.keys(rates).forEach(n => names.add(n));

    const cards = [];
    names.forEach(function (name) {
      const kpi = kpiRows.find(r => r.name === name) || {
        name, fuelScore: null, execScore: null, attScore: null, attAchieve: null, attTarget: null, accident: 0, profile: profileFor(name)
      };
      const prof = kpi.profile || profileFor(name);
      const r = rates[name] || {};
      const app = r.app != null ? r.app : null;
      const dep = r.dep != null ? r.dep : null;
      const travel = r.travel != null ? r.travel : null;
      const mainline = r.mainline != null ? r.mainline : null;
      const wfd = r.wfd != null ? r.wfd : null;
      const pl3 = r.pl3 != null ? r.pl3 : (kpi.pl3Achieve != null ? kpi.pl3Achieve : null);
      const mult = prof.mult || {};
      const tg = prof.targets || {};

      const scores = {
        app: (prof.weights.app && tg.app != null) ? RATE_SCORE(app, tg.app, mult.app) : null,
        dep: (prof.weights.dep && tg.dep != null) ? RATE_SCORE(dep, tg.dep, mult.dep) : null,
        travel: (prof.weights.travel && tg.travel != null) ? RATE_SCORE(travel, tg.travel, mult.travel) : null,
        mainline: (prof.weights.mainline && tg.mainline != null) ? RATE_SCORE(mainline, tg.mainline, mult.mainline) : null,
        wfd: (prof.weights.wfd && tg.wfd != null) ? RATE_SCORE(wfd, tg.wfd, mult.wfd || 1000) : null,
        pl3: (prof.weights.pl3 && tg.pl3 != null) ? RATE_SCORE_3PL(pl3, tg.pl3) : null,
        fuel: kpi.fuelScore != null ? kpi.fuelScore : null,
        exec: kpi.execScore != null ? kpi.execScore : null,
        op: kpi.opScore != null ? kpi.opScore : null,
        att: kpi.attScore != null ? kpi.attScore : (
          kpi.attAchieve != null && kpi.attTarget ? (kpi.attAchieve / kpi.attTarget) * 100 : null
        )
      };

      // DC SPV col F: sum(score * weight) − accident*10  (weights may exceed 1.0)
      let overall = 0;
      let used = 0;
      const w = prof.weights;
      [['app', w.app], ['dep', w.dep], ['travel', w.travel], ['mainline', w.mainline],
       ['wfd', w.wfd], ['pl3', w.pl3], ['fuel', w.fuel], ['exec', w.exec], ['op', w.op]].forEach(function (pair) {
        const key = pair[0], wt = pair[1];
        if (!wt) return;
        if (scores[key] == null || isNaN(scores[key])) return;
        overall += scores[key] * wt;
        used += 1;
      });
      const accident = kpi.accident || 0;
      overall = overall - accident * 10;

      cards.push({
        name, profile: prof.label, weights: w, targets: tg,
        achieve: { app, dep, travel, mainline, wfd, pl3 },
        scores, overall: used ? overall : null,
        accident,
        attAchieve: kpi.attAchieve, attTarget: kpi.attTarget
      });
    });

    cards.sort(function (a, b) {
      const ao = a.overall == null ? -999 : a.overall;
      const bo = b.overall == null ? -999 : b.overall;
      return bo - ao || a.name.localeCompare(b.name);
    });
    return cards;
  }

  function pct(v, d) {
    if (v == null || isNaN(v)) return '—';
    return (v * 100).toFixed(d == null ? 2 : d) + '%';
  }
  function num(v, d) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toFixed(d == null ? 1 : d);
  }

  function render() {
    const host = document.getElementById('overallView');
    if (!host) return;
    const cards = buildCards();
    if (!cards.length) {
      host.innerHTML = '<div class="sup-empty-state"><div class="sup-empty-ico">📊</div>' +
        '<div class="sup-empty-title">No overall KPI data</div></div>';
      return;
    }

    let h = '';
    if (periodLabelText) {
      h += '<div class="sup-showing"><strong>' + periodLabelText + '</strong></div>';
    }
    h += '<div class="sup-overview-grid">';
    cards.forEach(function (c) {
      const ok = c.overall != null && c.overall >= 90;
      const mid = c.overall != null && c.overall >= 70;
      const cls = c.overall == null ? 'is-missing' : (ok ? 'is-ok' : (mid ? '' : 'is-bad'));
      h += '<div class="sup-overview-card ' + cls + '">';
      h += '<div class="sup-ov-top"><span class="sup-ov-title">' + c.name + '</span>';
      if (c.overall != null) {
        h += '<span class="sup-badge ' + (ok ? 'ok' : (mid ? 'muted' : 'bad')) + '">' + num(c.overall, 1) + '</span>';
      } else {
        h += '<span class="sup-badge muted">Incomplete</span>';
      }
      h += '</div>';
      h += '<div class="sup-ov-rate" style="font-size:1.6rem;">' + (c.overall != null ? num(c.overall, 1) : '—') + '</div>';
      h += '<div class="sup-ov-tgt">' + c.profile + (c.accident ? ' · Accidents: ' + c.accident : '') + '</div>';
      h += '<div class="sup-ov-stats">';
      function line(label, ach, score, tgt) {
        h += '<div class="sup-ov-stat"><span class="k">' + label + '</span>';
        h += '<span class="v">' + (ach != null ? pct(ach) : '—');
        if (score != null) h += ' → ' + num(score, 0);
        h += '</span></div>';
      }
      if (c.weights.app) line('App ' + Math.round(c.weights.app * 100) + '%', c.achieve.app, c.scores.app, c.targets.app);
      if (c.weights.dep) line('Dep ' + Math.round(c.weights.dep * 100) + '%', c.achieve.dep, c.scores.dep, c.targets.dep);
      if (c.weights.travel) line('TT ' + Math.round(c.weights.travel * 100) + '%', c.achieve.travel, c.scores.travel, c.targets.travel);
      if (c.weights.mainline) line('MTT ' + Math.round(c.weights.mainline * 100) + '%', c.achieve.mainline, c.scores.mainline, c.targets.mainline);
      if (c.weights.wfd) line('WFD ' + Math.round(c.weights.wfd * 100) + '%', c.achieve.wfd, c.scores.wfd, c.targets.wfd);
      if (c.weights.pl3) line('3PL ' + Math.round(c.weights.pl3 * 100) + '%', c.achieve.pl3, c.scores.pl3, c.targets.pl3);
      if (c.weights.op) {
        h += '<div class="sup-ov-stat"><span class="k">Op ' + Math.round(c.weights.op * 100) + '%</span><span class="v">' + num(c.scores.op, 1) + '</span></div>';
      }
      if (c.weights.fuel) {
        h += '<div class="sup-ov-stat"><span class="k">Fuel ' + Math.round(c.weights.fuel * 100) + '%</span><span class="v">' + num(c.scores.fuel, 1) + '</span></div>';
      }
      if (c.weights.att) {
        h += '<div class="sup-ov-stat"><span class="k">Attendance</span><span class="v">' + num(c.scores.att, 1) +
          (c.attAchieve != null ? ' (' + c.attAchieve + '/' + (c.attTarget || '—') + ')' : '') + '</span></div>';
      }
      h += '</div></div>';
    });
    h += '</div>';

    // Detail table
    h += '<div class="sup-table-block" style="margin-top:18px;"><h4 class="sup-section-title">Overall detail</h4>';
    h += '<div class="sup-table-wrap"><table class="sup-grid"><thead><tr>';
    h += '<th>Supervisor</th><th>Profile</th><th>App</th><th>Dep</th><th>TT</th><th>MTT</th><th>WFD</th><th>Fuel</th><th>Att</th><th>Overall</th>';
    h += '</tr></thead><tbody>';
    cards.forEach(function (c) {
      h += '<tr>';
      h += '<td class="left"><strong>' + c.name + '</strong></td>';
      h += '<td class="left">' + c.profile + '</td>';
      h += '<td>' + (c.achieve.app != null ? pct(c.achieve.app) : '—') + '</td>';
      h += '<td>' + (c.achieve.dep != null ? pct(c.achieve.dep) : '—') + '</td>';
      h += '<td>' + (c.achieve.travel != null ? pct(c.achieve.travel) : '—') + '</td>';
      h += '<td>' + (c.achieve.mainline != null ? pct(c.achieve.mainline) : '—') + '</td>';
      h += '<td>' + (c.achieve.wfd != null ? pct(c.achieve.wfd) : '—') + '</td>';
      h += '<td>' + num(c.scores.fuel, 1) + '</td>';
      h += '<td>' + num(c.scores.att, 1) + '</td>';
      const rc = c.overall == null ? 'mid' : (c.overall >= 90 ? 'ok' : (c.overall >= 70 ? 'mid' : 'bad'));
      h += '<td class="rate-cell ' + rc + '">' + (c.overall != null ? num(c.overall, 1) : '—') + '</td>';
      h += '</tr>';
    });
    h += '</tbody></table></div></div>';

    host.innerHTML = h;
  }

  async function processFile(file) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true });
    sourceFile = file.name;
    return processWorkbook(wb);
  }

  function getState() {
    return { supervisors: kpiRows.length, rates: Object.keys(embeddedRates).length, file: sourceFile };
  }

  function init() {
    render();
  }

  function onDataReady() { render(); }


  /* ---------- Combined Overall Excel (same layout as official SPV exports) ---------- */
  function styleTitle(ws, r, c, text, mergeTo) {
    ws[XLSX.utils.encode_cell({ r: r, c: c })] = {
      v: text, t: 's',
      s: {
        font: { bold: true, sz: 14, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'C00000' } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
    };
    if (mergeTo > c) ws['!merges'] = (ws['!merges'] || []).concat([{ s: { r: r, c: c }, e: { r: r, c: mergeTo } }]);
  }
  function styleSub(ws, r, c, text, mergeTo) {
    ws[XLSX.utils.encode_cell({ r: r, c: c })] = {
      v: text, t: 's',
      s: {
        font: { bold: true, sz: 10, color: { rgb: '5D4037' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'FFF8E1' } },
        alignment: { horizontal: 'center' }
      }
    };
    if (mergeTo > c) ws['!merges'] = (ws['!merges'] || []).concat([{ s: { r: r, c: c }, e: { r: r, c: mergeTo } }]);
  }
  function styleHdr(ws, r, c, text) {
    ws[XLSX.utils.encode_cell({ r: r, c: c })] = {
      v: text, t: 's',
      s: {
        font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'B71C1C' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
          top: { style: 'thin', color: { rgb: 'BDBDBD' } },
          bottom: { style: 'thin', color: { rgb: 'BDBDBD' } },
          left: { style: 'thin', color: { rgb: 'BDBDBD' } },
          right: { style: 'thin', color: { rgb: 'BDBDBD' } }
        }
      }
    };
  }
  function styleCell(ws, r, c, val, opts) {
    opts = opts || {};
    const cell = { v: val, t: typeof val === 'number' ? 'n' : 's' };
    if (opts.pct) { cell.t = 'n'; cell.z = '0.00%'; }
    cell.s = {
      font: { bold: !!opts.bold, sz: 10, color: opts.fontRgb ? { rgb: opts.fontRgb } : { rgb: '000000' } },
      fill: opts.fillRgb ? { patternType: 'solid', fgColor: { rgb: opts.fillRgb } } : undefined,
      alignment: { horizontal: opts.left ? 'left' : 'center', vertical: 'center' },
      border: {
        top: { style: 'thin', color: { rgb: 'BDBDBD' } },
        bottom: { style: 'thin', color: { rgb: 'BDBDBD' } },
        left: { style: 'thin', color: { rgb: 'BDBDBD' } },
        right: { style: 'thin', color: { rgb: 'BDBDBD' } }
      }
    };
    if (!cell.s.fill) delete cell.s.fill;
    ws[XLSX.utils.encode_cell({ r: r, c: c })] = cell;
  }
  function rateStyle(rate, target) {
    if (rate == null) return { fillRgb: 'FFFFFF', fontRgb: '9E9E9E' };
    if (rate >= target) return { fillRgb: 'C6EFCE', fontRgb: '006100' };
    return { fillRgb: 'FFC7CE', fontRgb: '9C0006' };
  }

  function writeSupervisorSheet(wb, sheetName, title, sub, list, target, mode) {
    // mode: 'usage' | 'simple' | 'mainline'
    const isUsage = mode === 'usage';
    const headers = isUsage
      ? ['#', 'Supervisor In-charge', 'No Departure', 'No Arrival', 'Total App Used', 'Grand Total', 'Target', 'Rate']
      : (mode === 'mainline'
        ? ['#', 'Supervisor In-charge', 'Total', 'Followed', 'Not followed', 'Target', 'Rate']
        : ['#', 'Supervisor In-charge', 'Total', 'On time', 'Late', 'Target', 'Rate']);
    const ws = {};
    const lastCol = headers.length - 1;
    styleTitle(ws, 0, 0, title, lastCol);
    styleSub(ws, 1, 0, sub, lastCol);
    headers.forEach(function (h, i) { styleHdr(ws, 2, i, h); });

    (list || []).forEach(function (r, idx) {
      const row = 3 + idx;
      styleCell(ws, row, 0, idx + 1);
      styleCell(ws, row, 1, canonName(r.supervisor || '—') || '—', { left: true, bold: true });
      if (isUsage) {
        const nd = r.noDeparture || 0, na = r.noArrival || 0;
        const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
        const gt = r.grandTotal != null ? r.grandTotal : (nd + na + au);
        styleCell(ws, row, 2, nd, nd ? { fontRgb: '9C0006', bold: true } : {});
        styleCell(ws, row, 3, na, na ? { fontRgb: '9C0006', bold: true } : {});
        styleCell(ws, row, 4, au, { fontRgb: '006100', bold: true });
        styleCell(ws, row, 5, gt);
        styleCell(ws, row, 6, target, { pct: true, bold: true });
        const rs = rateStyle(r.rate, target);
        styleCell(ws, row, 7, r.rate, { pct: true, bold: true, fillRgb: rs.fillRgb, fontRgb: rs.fontRgb });
      } else {
        styleCell(ws, row, 2, r.total || 0);
        styleCell(ws, row, 3, r.followed || 0, { fontRgb: '006100', bold: true });
        styleCell(ws, row, 4, r.notFollowed || 0, (r.notFollowed ? { fontRgb: '9C0006', bold: true } : {}));
        styleCell(ws, row, 5, target, { pct: true, bold: true });
        const rs = rateStyle(r.rate, target);
        styleCell(ws, row, 6, r.rate, { pct: true, bold: true, fillRgb: rs.fillRgb, fontRgb: rs.fontRgb });
      }
    });

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 3 + (list || []).length, c: lastCol } });
    ws['!cols'] = isUsage
      ? [{ wch: 5 }, { wch: 28 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 10 }]
      : [{ wch: 5 }, { wch: 28 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 10 }];
    ws['!rows'] = [{ hpt: 26 }, { hpt: 18 }, { hpt: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  }

  function exportOverallExcel() {
    // Single sheet · columns A–G balanced for every section
    // A # | B Supervisor | C Total / App Used | D On time or Missed | E Late / Grand Total | F Target | G Rate
    const wb = XLSX.utils.book_new();
    const ws = {};
    let row = 0;
    const lastCol = 6; // A–G

    function title(text) {
      styleTitle(ws, row, 0, text, lastCol);
      row += 1;
    }
    function sub(text) {
      styleSub(ws, row, 0, text, lastCol);
      row += 1;
    }
    function hdr(headers) {
      headers.forEach(function (h, i) { styleHdr(ws, row, i, h); });
      row += 1;
    }
    function blank() { row += 1; }

    function writeSimpleSection(sectionTitle, period, target, list, mode) {
      // mode: simple | mainline | usage
      if (!list || !list.length) return;
      title(sectionTitle);
      sub('Supervisor · ' + (period || 'All') + ' · Target ' + ((target || 0) * 100).toFixed(target >= 0.99 ? 0 : 1) + '%');
      if (mode === 'usage') {
        hdr(['#', 'Supervisor In-charge', 'Total App Used', 'Missed (No Dep+Arr)', 'Grand Total', 'Target', 'Rate']);
      } else if (mode === 'mainline') {
        hdr(['#', 'Supervisor In-charge', 'Total', 'Followed', 'Not followed', 'Target', 'Rate']);
      } else {
        hdr(['#', 'Supervisor In-charge', 'Total', 'On time', 'Late', 'Target', 'Rate']);
      }
      list.forEach(function (r, idx) {
        styleCell(ws, row, 0, idx + 1);
        styleCell(ws, row, 1, canonName(r.supervisor || '—') || '—', { left: true, bold: true });
        if (mode === 'usage') {
          const au = r.appUsed != null ? r.appUsed : (r.followed || 0);
          const missed = (r.noDeparture || 0) + (r.noArrival || 0);
          const gt = r.grandTotal != null ? r.grandTotal : (au + missed);
          styleCell(ws, row, 2, au, { fontRgb: '006100', bold: true });
          styleCell(ws, row, 3, missed, missed ? { fontRgb: '9C0006', bold: true } : {});
          styleCell(ws, row, 4, gt);
          styleCell(ws, row, 5, target, { pct: true, bold: true });
          const rs = rateStyle(r.rate, target);
          styleCell(ws, row, 6, r.rate, { pct: true, bold: true, fillRgb: rs.fillRgb, fontRgb: rs.fontRgb });
        } else {
          styleCell(ws, row, 2, r.total || 0);
          styleCell(ws, row, 3, r.followed || 0, { fontRgb: '006100', bold: true });
          styleCell(ws, row, 4, r.notFollowed || 0, (r.notFollowed ? { fontRgb: '9C0006', bold: true } : {}));
          styleCell(ws, row, 5, target, { pct: true, bold: true });
          const rs = rateStyle(r.rate, target);
          styleCell(ws, row, 6, r.rate, { pct: true, bold: true, fillRgb: rs.fillRgb, fontRgb: rs.fontRgb });
        }
        row += 1;
      });
      blank();
    }

    // Branchline Travel
    if (typeof SphBranchline !== 'undefined' && SphBranchline.getExportSnapshot) {
      const snap = SphBranchline.getExportSnapshot('travel');
      if (snap && snap.bySupervisor && snap.bySupervisor.length) {
        writeSimpleSection('SLU Branchline Travel time · Supervisor Performance', snap.period, snap.target || 0.985, snap.bySupervisor, 'simple');
      }
    }
    // Mainline
    if (typeof SphMainline !== 'undefined' && SphMainline.getExportSnapshot) {
      const snap = SphMainline.getExportSnapshot();
      if (snap && snap.bySupervisor && snap.bySupervisor.length) {
        writeSimpleSection('SLU Mainline Travel time · Supervisor Performance', snap.period, snap.target || 0.96, snap.bySupervisor, 'mainline');
      }
    }
    // Departure
    if (typeof SphBranchline !== 'undefined' && SphBranchline.getExportSnapshot) {
      const snap = SphBranchline.getExportSnapshot('departure');
      if (snap && snap.bySupervisor && snap.bySupervisor.length) {
        writeSimpleSection('SLU Branchline Departure · Supervisor Performance', snap.period, snap.target || 0.97, snap.bySupervisor, 'simple');
      }
    }
    // App Usage (standalone module preferred)
    const usageSnap = (typeof SphAppUsage !== 'undefined' && SphAppUsage.getExportSnapshot)
      ? SphAppUsage.getExportSnapshot()
      : (typeof SphBranchline !== 'undefined' && SphBranchline.getExportSnapshot ? SphBranchline.getExportSnapshot('usage') : null);
    if (usageSnap && usageSnap.bySupervisor && usageSnap.bySupervisor.length) {
      writeSimpleSection('SLU Branchline App Usage · Supervisor Performance', usageSnap.period, usageSnap.target || 0.99, usageSnap.bySupervisor, 'usage');
    }
    // Waiting
    if (typeof SphWaiting !== 'undefined' && SphWaiting.getExportSnapshot) {
      const snap = SphWaiting.getExportSnapshot();
      if (snap && snap.bySupervisor && snap.bySupervisor.length) {
        writeSimpleSection('SLU Waiting for Departure · Supervisor Performance', snap.period, snap.target || 0.97, snap.bySupervisor, 'simple');
      }
    }

    if (row === 0) {
      alert('No supervisor data to export.');
      return;
    }

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: row, c: lastCol } });
    ws['!cols'] = [{ wch: 5 }, { wch: 28 }, { wch: 14 }, { wch: 18 }, { wch: 12 }, { wch: 10 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Supervisor Performance');
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, 'SPH_Overall_Supervisor_Performance_' + stamp + '.xlsx');
  }



  return { detect, processWorkbook, processFile, getState, init, render, onDataReady, exportOverallExcel };
})();
