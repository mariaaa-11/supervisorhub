/* SPH APP — filename-first routing + modular supervisors */
const SphApp = (() => {
  let active = 'overall';
  let busy = false;

  /** Filename → module(s). ONE primary kind from the file name (user rule). */
  function kindsFromFileName(fileName) {
    const n = String(fileName || '').toLowerCase().replace(/[_-]+/g, ' ');

    // Order matters: most specific first
    if (/waiting\s*for\s*departure|waiting.?departure|\bwfd\b/.test(n)) return ['wfd'];
    if (/fleet\s*spv|spv\s*kpi|\bkpi\s*grading/.test(n)) return ['overall'];
    if (/app\s*usage|appusage|\bbau\b/.test(n)) return ['usage'];
    if (/branchline\s*departure|departure\s*rate|\bbdr\b/.test(n) && !/waiting/.test(n)) return ['departure'];
    if (/branchline\s*travel|\bblt\b/.test(n)) return ['travel'];
    if (/branchline/.test(n) && /travel\s*time/.test(n)) return ['travel'];
    if (/mainline/.test(n) && /waiting/.test(n)) return ['wfd'];
    if (/mainline/.test(n)) return ['mtt'];
    // generic travel time without branch/main → branchline travel
    if (/travel\s*time/.test(n) && !/mainline|waiting|departure|app\s*usage/.test(n)) return ['travel'];
    return [];
  }

  function setStatus(tab, text, hasData) {
    const el = document.querySelector('.sph-tab-status[data-status="' + tab + '"]');
    if (el) el.textContent = text;
    const btn = document.querySelector('.sph-tab[data-module="' + tab + '"]');
    if (btn) btn.classList.toggle('has-data', !!hasData);
  }

  function showLoading(msg) {
    const box = document.getElementById('loading');
    const msgEl = document.getElementById('loadingMsg');
    if (msgEl) msgEl.textContent = msg || 'Reading Excel…';
    if (box) box.classList.remove('hidden');
  }
  function hideLoading() {
    const box = document.getElementById('loading');
    if (box) box.classList.add('hidden');
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function setGlobalSummary(lines) {
    const el = document.getElementById('globalUploadStatus');
    if (!el) return;
    if (!lines || !lines.length) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = lines.map(function (l) {
      return '<div class="sph-route-line ' + (l.ok ? 'ok' : 'bad') + '">' +
        (l.ok ? '✓' : '✕') + ' <strong>' + escapeHtml(l.name) + '</strong> → ' +
        escapeHtml(l.msg) + '</div>';
    }).join('');
  }

  function refreshStatuses() {
    if (typeof SphOverall !== 'undefined') {
      const st = SphOverall.getState();
      const n = st.supervisors || 0;
      setStatus('overall', n ? (n + ' SPVs') : 'No data', !!n);
    }
    if (typeof SphMainline !== 'undefined') {
      const st = SphMainline.getState();
      const n = st.mappedRows || st.rowCount || 0;
      setStatus('mtt', n ? (n.toLocaleString() + ' rows') : 'No data', !!n);
    }
    if (typeof SphBranchline !== 'undefined') {
      const all = SphBranchline.getState();
      [['blt', 'travel'], ['bdr', 'departure']].forEach(function (pair) {
        const st = all[pair[1]] || {};
        const n = st.mappedRows || st.rowCount || 0;
        setStatus(pair[0], n ? (n.toLocaleString() + ' rows') : 'No data', !!n);
      });
    }
    if (typeof SphWaiting !== 'undefined') {
      const st = SphWaiting.getState();
      const n = st.mappedRows || st.rowCount || 0;
      setStatus('wfd', n ? (n.toLocaleString() + ' rows') : 'No data', !!n);
    }
  }

  async function handleGlobalFiles(fileList) {
    if (busy) return;
    const files = Array.from(fileList || []).filter(f => f && f.size > 0);
    if (!files.length) return;

    busy = true;
    showLoading('Reading ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '…');
    const report = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      showLoading((i + 1) + '/' + files.length + ': ' + file.name);
      try {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false, raw: true });
        const byName = kindsFromFileName(file.name);
        let routed = false;
        const parts = [];

        // --- Filename-first routing ---
        async function runOverall() {
          if (typeof SphOverall === 'undefined') return;
          const res = SphOverall.processWorkbook(wb);
          SphOverall.onDataReady();
          parts.push('Overall KPI · ' + (res.supervisors || 0) + ' SPVs');
        }
        async function runMtt() {
          if (typeof SphMainline === 'undefined') return;
          const res = SphMainline.processWorkbook(wb);
          SphMainline.onDataReady();
          parts.push('Mainline TT · ' + (res.count || 0).toLocaleString() + ' trips');
        }
        async function runUsage() {
          if (typeof SphAppUsage === 'undefined') return;
          const res = SphAppUsage.processWorkbook(wb);
          SphAppUsage.onDataReady();
          const mapped = res.mapped != null ? res.mapped : 0;
          parts.push('App Usage · ' + (res.count || 0).toLocaleString() + ' rows' +
            (mapped ? (' · ' + mapped.toLocaleString() + ' mapped') : ' · 0 mapped'));
          setStatus('bau', mapped ? (mapped.toLocaleString() + ' mapped') : ((res.count || 0).toLocaleString() + ' rows'), !!mapped || !!(res.count));
        }
        async function runBranch(kinds) {
          // usage is handled by SphAppUsage only
          const filtered = (kinds || []).filter(function (k) { return k !== 'usage'; });
          if (kinds && kinds.indexOf('usage') >= 0) await runUsage();
          if (!filtered.length) return;
          if (typeof SphBranchline === 'undefined') return;
          const out = await SphBranchline.processFile(file, filtered);
          SphBranchline.onDataReady();
          const labels = { travel: 'Branchline TT', departure: 'Departure Rate' };
          (out.results || []).forEach(function (r) {
            if (r.error) parts.push(labels[r.kind] + ' (error)');
            else parts.push(labels[r.kind] + ' · ' + (r.count || 0).toLocaleString() + ' rows');
          });
        }
        async function runWfd() {
          if (typeof SphWaiting === 'undefined') return;
          const res = SphWaiting.processWorkbook(wb);
          SphWaiting.onDataReady();
          parts.push('Waiting for Departure · ' + (res.count || 0).toLocaleString() + ' rows');
        }

        if (byName.length) {
          for (const k of byName) {
            if (k === 'overall') await runOverall();
            else if (k === 'mtt') await runMtt();
            else if (k === 'wfd') await runWfd();
            else if (k === 'travel' || k === 'usage' || k === 'departure') await runBranch([k]);
          }
          if (parts.length) {
            report.push({ name: file.name, ok: true, msg: parts.join(' · ') + ' (by filename)' });
            routed = true;
          }
        }

        // --- Content fallback when filename gave nothing ---
        if (!routed) {
          if (typeof SphOverall !== 'undefined' && SphOverall.detect(wb)) {
            await runOverall();
            routed = true;
          }
          if (typeof SphWaiting !== 'undefined' && SphWaiting.detect(wb, file.name)) {
            await runWfd();
            routed = true;
          }
          if (typeof SphMainline !== 'undefined' && SphMainline.detect(wb)) {
            await runMtt();
            routed = true;
          }
          if (typeof SphAppUsage !== 'undefined' && SphAppUsage.detect(wb, file.name)) {
            await runUsage();
            routed = true;
          }
          if (typeof SphBranchline !== 'undefined') {
            const kinds = SphBranchline.detectKinds(wb, file.name).filter(function (k) { return k !== 'usage'; });
            if (kinds.length) {
              await runBranch(kinds);
              routed = true;
            }
          }
          if (routed && parts.length) {
            report.push({ name: file.name, ok: true, msg: parts.join(' · ') });
          }
        }

        if (!routed) {
          report.push({
            name: file.name, ok: false,
            msg: 'Unknown file — name should include: app usage, departure, branchline travel, mainline, waiting for departure, or KPI'
          });
        }
      } catch (err) {
        report.push({
          name: file.name, ok: false,
          msg: err && err.message ? err.message : String(err)
        });
      }
    }

    if (typeof SphOverall !== 'undefined') SphOverall.onDataReady();

    hideLoading();
    busy = false;
    setGlobalSummary(report);
    refreshStatuses();
    collapseUploadAfterLoad(report);

    // Jump to first tab with data
    if (typeof SphOverall !== 'undefined' && (SphOverall.getState().supervisors || 0) > 0) switchTab('overall');
    else if (typeof SphMainline !== 'undefined' && (SphMainline.getState().mappedRows || 0) > 0) switchTab('mtt');
    else if (typeof SphBranchline !== 'undefined') {
      const all = SphBranchline.getState();
      if ((all.travel && all.travel.mappedRows) > 0) switchTab('blt');
      else if (typeof SphAppUsage !== 'undefined' && (SphAppUsage.getState().mappedRows || SphAppUsage.getState().rowCount) > 0) switchTab('bau');
      else if ((all.departure && all.departure.mappedRows) > 0) switchTab('bdr');
      else if (typeof SphWaiting !== 'undefined' && (SphWaiting.getState().mappedRows || 0) > 0) switchTab('wfd');
    } else if (typeof SphWaiting !== 'undefined' && (SphWaiting.getState().mappedRows || 0) > 0) {
      switchTab('wfd');
    }
  }

  function bindDrop(dropId, inputId, onFiles) {
    const drop = document.getElementById(dropId);
    const input = document.getElementById(inputId);
    if (!drop || !input) return;
    drop.addEventListener('click', function (e) {
      if (e.target === input) return;
      input.click();
    });
    drop.addEventListener('dragover', function (e) {
      e.preventDefault(); drop.classList.add('dragover');
    });
    drop.addEventListener('dragleave', function () { drop.classList.remove('dragover'); });
    drop.addEventListener('drop', function (e) {
      e.preventDefault(); drop.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files.length) onFiles(e.dataTransfer.files);
    });
    input.addEventListener('change', function (e) {
      if (e.target.files && e.target.files.length) onFiles(e.target.files);
      e.target.value = '';
    });
  }

  function switchTab(id) {
    active = id;
    document.querySelectorAll('.sph-tab').forEach(function (btn) {
      const on = btn.getAttribute('data-module') === id;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    document.querySelectorAll('.sph-panel').forEach(function (panel) {
      panel.classList.toggle('active', panel.getAttribute('data-module') === id);
    });
    if (id === 'overall' && typeof SphOverall !== 'undefined') SphOverall.render();
    if (id === 'mtt' && typeof SphMainline !== 'undefined') SphMainline.render();
    if (id === 'blt' && typeof SphBranchline !== 'undefined') SphBranchline.render('travel');
    if (id === 'bau' && typeof SphAppUsage !== 'undefined') SphAppUsage.render();
    else if (id === 'bau' && typeof SphBranchline !== 'undefined') SphBranchline.render('usage');
    if (id === 'bdr' && typeof SphBranchline !== 'undefined') SphBranchline.render('departure');
    if (id === 'wfd' && typeof SphWaiting !== 'undefined') SphWaiting.render();
  }

  function setUploadExpanded(open) {
    const shell = document.getElementById('sphUploadShell');
    const body = document.getElementById('sphUploadBody');
    const btn = document.getElementById('sphUploadToggle');
    if (!shell || !body || !btn) return;
    shell.classList.toggle('is-collapsed', !open);
    body.classList.toggle('hidden', !open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    const chev = btn.querySelector('.sph-upload-toggle-chevron');
    if (chev) chev.textContent = open ? '▾' : '▸';
    const lab = btn.querySelector('.sph-upload-toggle-label');
    if (lab) lab.textContent = open ? 'Upload files' : 'Upload more files';
  }

  function collapseUploadAfterLoad(report) {
    const ok = (report || []).some(function (r) { return r && r.ok; });
    if (ok) setUploadExpanded(false);
  }

  function init() {
    document.querySelectorAll('.sph-tab').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-module'));
      });
    });

    bindDrop('dropZone-global', 'fileInput-global', handleGlobalFiles);

    const upToggle = document.getElementById('sphUploadToggle');
    if (upToggle) {
      upToggle.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const shell = document.getElementById('sphUploadShell');
        const open = !(shell && shell.classList.contains('is-collapsed'));
        setUploadExpanded(!open);
      });
    }

    const overallExp = document.getElementById('overallSupExport');
    if (overallExp) {
      overallExp.addEventListener('click', function () {
        if (typeof SphOverall !== 'undefined' && SphOverall.exportOverallExcel) {
          SphOverall.exportOverallExcel();
        } else {
          alert('Overall export not ready');
        }
      });
    }

    if (typeof SphOverall !== 'undefined') SphOverall.init();
    if (typeof SphMainline !== 'undefined') SphMainline.init();
    if (typeof SphAppUsage !== 'undefined') SphAppUsage.init();
    if (typeof SphBranchline !== 'undefined') SphBranchline.init();
    if (typeof SphWaiting !== 'undefined') SphWaiting.init();

    document.addEventListener('keydown', function (e) {
      if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      const map = { '1': 'overall', '2': 'mtt', '3': 'blt', '4': 'bau', '5': 'bdr', '6': 'wfd' };
      if (map[e.key]) { e.preventDefault(); switchTab(map[e.key]); }
    });

    switchTab('overall');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { switchTab, handleGlobalFiles, kindsFromFileName };
})();
