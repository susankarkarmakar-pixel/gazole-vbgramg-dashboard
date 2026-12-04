/* Gazole VB-G RAM G daily dashboard client. Secrets and authoritative data live server-side. */
(() => {
  'use strict';
  const START_DATE = '2026-12-05';
  const ARCHIVE_START_DATE = '2026-11-07';
  const GP_NAMES = ['ALAL','BABUPUR','BAIRGACHHI-I','BAIRGACHHI-II','CHAKNAGAR','DEOTALA','GAZOLE-I','GAZOLE-II','KARKACH','MAJHRA','PANDUA','RANIGANJ-I','RANIGANJ-II','SAHAJADPUR','SALAIDANGA'];
  const FIELDS = [
    ['todayAch','PD today'], ['pdAchieved','Cumulative PD'], ['pdPBA','PD from PBA'],
    ['pbaRunning','PBA running'], ['demand','PD demand'], ['nmms','NMMS attendance'], ['nmmsWorks','NMMS works'], ['nmmsMusterRolls','Muster rolls'],
    ['astsPending','AS/TS pending'], ['astsEstPD','AS/TS estimated PD'],
    ['securePending','SECURE pending'], ['secureEstPD','SECURE estimated PD'],
    ['saapCount','Sent for SAAP'], ['saapEstPD','SAAP estimated PD']
  ];
  let targets = Object.fromEntries(GP_NAMES.map(gp => [gp, 500]));
  let loggedIn = false;
  let currentUser = '';
  let activeRange = { from: ARCHIVE_START_DATE, to: ARCHIVE_START_DATE };
  let ARCHIVE_DATA = null;
  let analyticsMomentumChartInst = null;
  let analyticsAttendanceChartInst = null;
  let analyticsBacklogChartInst = null;
  let analyticsPipelineChartInst = null;
  let analyticsQuadrantChartInst = null;
  let analyticsCumulativeChartInst = null;
  let analyticsFunnelChartInst = null;
  let analyticsParetoChartInst = null;
  let analyticsMonthComparisonChartInst = null;
  let portalStatusLoading = false;

  const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const toDisplayDate = iso => { const [y,m,d] = String(iso).split('-'); return `${d}.${m}.${y}`; };
  const fromDisplayDate = value => { const [d,m,y] = String(value).split('.'); return `${y}-${m}-${d}`; };
  const safeNum = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api = async (path, options = {}) => {
    const response = await fetch(`/api/${path}`, { credentials: 'same-origin', cache: 'no-store', ...options,
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
    return payload;
  };
  const animateMetrics = root => {
    document.querySelectorAll(`${root} .text-2xl, ${root} .text-xl`).forEach(el => {
      const match = el.textContent.match(/-?[\d,]+(?:\.\d+)?/);
      if (!match) return;
      const target = Number(match[0].replace(/,/g,''));
      if (!Number.isFinite(target)) return;
      const prefix = el.textContent.slice(0, match.index), suffix = el.textContent.slice(match.index + match[0].length);
      const started = performance.now();
      const tick = now => { const progress = Math.min(1, (now - started) / 550); const eased = 1 - Math.pow(1 - progress, 3); el.textContent = `${prefix}${target % 1 ? (target * eased).toFixed(1) : Math.round(target * eased).toLocaleString('en-IN')}${suffix}`; if (progress < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
  };
  const setLoading = active => document.body.classList.toggle('is-loading', active);
  const applySavedUi = () => { document.body.classList.toggle('theme-dim', localStorage.getItem('gazole-theme') === 'dim'); document.body.classList.toggle('presentation-mode', localStorage.getItem('gazole-presentation') === 'on'); };
  const toggleTheme = () => { const next = document.body.classList.contains('theme-dim') ? 'light' : 'dim'; localStorage.setItem('gazole-theme', next); applySavedUi(); showToast(next === 'dim' ? 'Dim theme enabled.' : 'Light theme enabled.'); };
  const togglePresentation = () => { const next = document.body.classList.contains('presentation-mode') ? 'off' : 'on'; localStorage.setItem('gazole-presentation', next); applySavedUi(); showToast(next === 'on' ? 'Presentation mode enabled.' : 'Presentation mode disabled.'); };
  async function loadStaticArchive() {
    const files = ['archive_report.json','portal_sources.json','pending_schemes.json'];
    const results = await Promise.all(files.map(async file => {
      const response = await fetch(`/data/${file}`, { cache:'force-cache' });
      if (!response.ok) throw new Error(`Could not load ${file}.`);
      return response.json();
    }));
    ARCHIVE_DATA = { report:results[0], sources:results[1], pending:results[2] };
  }
  async function refreshPortalSourceStatus() {
    if (portalStatusLoading) return;
    portalStatusLoading = true;
    try {
      const result = await api('portal-sources');
      PORTAL_SOURCES = { ...(PORTAL_SOURCES || {}), block: result.block, sources: result.sources || [] };
      window.PORTAL_SOURCE_CHECKS = result.checks || [];
      window.PORTAL_SOURCE_CHECKED_AT = result.checkedAt || null;
      if (typeof renderAutomationTab === 'function') renderAutomationTab();
    } catch (error) {
      window.PORTAL_SOURCE_ERROR = error.message;
      if (typeof renderAutomationTab === 'function') renderAutomationTab();
    } finally {
      portalStatusLoading = false;
    }
  }
  window.refreshPortalSourceStatus = refreshPortalSourceStatus;
  const emptyRow = gp => ({ gp, pdAchieved:0, pdPBA:0, schemesNonPBA:0, pbaRunning:0, demand:0, nmms:0, nmmsWorks:0, nmmsMusterRolls:0, musterRollLinks:[], projPD:0,
    todayAch:0, pbaApproved:0, pbaOngoing:0, allOngoing:0, earthOngoing:0, earthEstPD:0, astsPending:0,
    astsEstPD:0, securePending:0, secureEstPD:0, saapCount:0, saapEstPD:0 });

  function ensureStylesAndControls() {
    const actions = document.getElementById('authActions');
    if (actions) actions.innerHTML = `<button id="adminLoginButton" class="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">Admin Login</button>
      <span id="sessionBadge" class="text-[11px] text-emerald-200 font-semibold hidden"></span>
      <button id="dailyEntryButton" class="hidden px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">Enter Daily Data</button>
      <button id="targetButton" class="hidden px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold">GP Targets</button>
      <button id="pinButton" class="hidden px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold">Change PIN</button>
      <button id="logoutButton" class="hidden px-3 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-semibold">Sign out</button>`;
    const legacyQuick = document.querySelector('button[onclick="openOfflineModal()"]');
    if (legacyQuick) legacyQuick.textContent = 'SECURE / SAAP details';
    const dateControls = document.getElementById('rangeControls');
    if (dateControls) {
      const today = todayISO();
      const end = today < ARCHIVE_START_DATE ? ARCHIVE_START_DATE : today;
      dateControls.innerHTML = `<span class="range-caption">REPORT WINDOW</span><label class="text-[10px] text-slate-300 font-semibold">From <input id="rangeStart" type="date" min="${ARCHIVE_START_DATE}" max="${end}" value="${ARCHIVE_START_DATE}" class="ml-1 rounded px-1.5 py-1 text-slate-900 text-xs"></label>
        <label class="text-[10px] text-slate-300 font-semibold">To <input id="rangeEnd" type="date" min="${ARCHIVE_START_DATE}" max="${end}" value="${end}" class="ml-1 rounded px-1.5 py-1 text-slate-900 text-xs"></label>
        <div class="range-presets"><button type="button" data-range-preset="latest">Latest</button><button type="button" data-range-preset="7">7 reports</button><button type="button" data-range-preset="all">All</button></div><button id="applyRange" class="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold">Apply range</button>`;
      dateControls.querySelectorAll('[data-range-preset]').forEach(button => button.addEventListener('click', () => {
        const preset = button.dataset.rangePreset; const dates = (ARCHIVE_DATA?.report?.dates || []).map(fromDisplayDate).sort();
        const latest = dates.length ? dates[dates.length - 1] : end; const from = preset === 'all' ? ARCHIVE_START_DATE : preset === '7' ? (dates[Math.max(0, dates.length - 7)] || ARCHIVE_START_DATE) : latest;
        document.getElementById('rangeStart').value = from; document.getElementById('rangeEnd').value = latest; loadRange().catch(error => showToast(error.message));
      }));
    }
    const loginModal = document.createElement('div');
    loginModal.id = 'loginModal';
    loginModal.className = 'hidden fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4';
    loginModal.innerHTML = `<div class="relative w-full max-w-md rounded-2xl bg-white p-7 shadow-2xl"><button id="closeLoginModal" type="button" class="absolute right-4 top-4 rounded px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100">Close</button><form id="loginForm" class="pt-2">
      <div class="text-xs font-extrabold uppercase tracking-widest text-emerald-700">Gazole BDO Command Center</div>
      <h2 class="mt-2 text-2xl font-extrabold text-slate-900">Official sign in</h2>
      <p class="mt-2 text-sm text-slate-600">The public report stays open. Sign in only to enter data or manage GP targets and the PIN.</p>
      <label class="mt-5 block text-xs font-bold text-slate-700">Username<input id="loginUser" autocomplete="username" required class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" value="BDO.Gazole.Maldah"></label>
      <label class="mt-3 block text-xs font-bold text-slate-700">6-digit PIN<input id="loginPin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="current-password" required class="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" placeholder="Enter PIN"></label>
      <p id="loginError" class="hidden mt-3 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-800"></p>
      <button class="mt-4 w-full rounded-lg bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800">Sign in securely</button>
      <p class="mt-4 text-[11px] text-slate-500">Use only on the official HTTPS dashboard. Do not share your PIN.</p>
    </form></div>`;
    document.body.appendChild(loginModal);
    document.body.insertAdjacentHTML('beforeend', `
      <div id="dailyEntryModal" class="hidden fixed inset-0 z-[70] items-center justify-center bg-slate-950/60 p-3 no-print"><div class="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div class="flex items-center justify-between bg-slate-900 px-5 py-4 text-white"><div><h2 class="font-extrabold">Daily GP Report Entry</h2><p class="text-xs text-slate-300">Enter official SECURE/portal figures for all Gram Panchayats</p></div><button data-close="dailyEntryModal" class="rounded bg-slate-700 px-3 py-1.5">Close</button></div>
        <div class="flex flex-wrap items-end gap-3 border-b p-4"><label class="text-xs font-bold">Report date<input id="entryDate" type="date" min="${START_DATE}" max="${todayISO()}" class="mt-1 block rounded border px-2 py-1.5"></label><button id="templateDownload" class="rounded bg-blue-50 px-3 py-2 text-xs font-bold text-blue-800">Download Excel template</button><label class="rounded bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">Import Excel / CSV / MIS JSON<input id="excelFile" type="file" accept=".xlsx,.xls,.csv,.json,application/json" class="ml-2 max-w-52 text-[11px]"></label><span id="importMessage" class="text-xs text-slate-600"></span></div>
        <div class="flex-1 overflow-auto"><table class="w-full min-w-[1300px] border-collapse text-xs"><thead id="entryHead" class="sticky top-0 bg-slate-100 text-left text-slate-700"></thead><tbody id="entryBody" class="divide-y"></tbody></table></div>
        <div class="flex justify-between border-t bg-slate-50 p-4"><span class="text-[11px] text-slate-500">Data is saved to the authenticated server, not GitHub.</span><button id="saveDaily" class="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white">Save daily report</button></div>
      </div></div>
      <div id="targetModal" class="hidden fixed inset-0 z-[70] items-center justify-center bg-slate-950/60 p-4 no-print"><div class="w-full max-w-xl rounded-2xl bg-white shadow-2xl"><div class="flex justify-between bg-slate-900 p-4 text-white"><h2 class="font-extrabold">Daily PD target by GP</h2><button data-close="targetModal">Close</button></div><p class="p-4 pb-0 text-xs text-slate-600">Initial target is 500 PD per GP per day. Change individual GP targets below.</p><div id="targetBody" class="grid max-h-[55vh] grid-cols-1 gap-2 overflow-auto p-4 sm:grid-cols-2"></div><div class="flex justify-end border-t p-4"><button id="saveTargets" class="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white">Save targets</button></div></div></div>
      <div id="pinModal" class="hidden fixed inset-0 z-[70] items-center justify-center bg-slate-950/60 p-4 no-print"><form id="pinForm" class="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl"><div class="mb-4 flex justify-between"><h2 class="font-extrabold">Change sign-in PIN</h2><button type="button" data-close="pinModal">Close</button></div><label class="mb-3 block text-xs font-bold">Current PIN<input id="oldPin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required class="mt-1 w-full rounded border p-2"></label><label class="mb-3 block text-xs font-bold">New PIN (6 digits)<input id="newPin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required class="mt-1 w-full rounded border p-2"></label><label class="block text-xs font-bold">Confirm new PIN<input id="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required class="mt-1 w-full rounded border p-2"></label><p id="pinError" class="hidden mt-3 text-xs text-rose-700"></p><button class="mt-4 w-full rounded bg-slate-900 p-2.5 text-xs font-bold text-white">Update PIN</button></form></div>`);
  }

  async function setAuthenticated(user) {
    loggedIn = true; currentUser = user || 'BDO.Gazole.Maldah';
    document.getElementById('loginModal').classList.add('hidden');
    document.getElementById('adminLoginButton').classList.add('hidden');
    document.getElementById('adminQuickActions')?.classList.remove('hidden');
    ['dailyEntryButton','targetButton','pinButton','logoutButton'].forEach(id => document.getElementById(id).classList.remove('hidden'));
    const badge = document.getElementById('sessionBadge'); badge.textContent = `Signed in: ${currentUser}`; badge.classList.remove('hidden');
    try { await loadRange(); }
    catch (error) { showToast(error.message); }
  }

  async function loadRange() {
    setLoading(true);
    const today = todayISO();
    const start = document.getElementById('rangeStart')?.value || ARCHIVE_START_DATE;
    const end = document.getElementById('rangeEnd')?.value || today;
    if (start < ARCHIVE_START_DATE || start > end || end > today) throw new Error('Select a date range from 07 Nov 2026 through today.');
    activeRange = { from: start, to: end };
    let result = {}, apiAvailable = false;
    try { result = await api(`reports?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`); apiAvailable = true; } catch (_) { result = {}; }
    const archived = ARCHIVE_DATA?.report || {};
    const archivedDates = (archived.dates || []).map(fromDisplayDate);
    const liveDates = result.dates || Object.keys(result.byDate || {});
    const dates = [...new Set([...archivedDates, ...liveDates])].filter(d => d >= start && d <= end).sort();
    targets = { ...Object.fromEntries(GP_NAMES.map(gp => [gp,500])), ...(result.targets || {}) };
    const byDate = {};
    for (const iso of dates) {
      const display = toDisplayDate(iso);
      const incoming = result.byDate?.[iso] || archived.byDate?.[display] || [];
      const map = Object.fromEntries(incoming.map(row => [row.gp, row]));
      byDate[display] = GP_NAMES.map(gp => ({ ...emptyRow(gp), ...(map[gp] || {}) }));
    }
    let selected = dates.length ? dates[dates.length - 1] : end;
    if (!byDate[toDisplayDate(selected)]) byDate[toDisplayDate(selected)] = GP_NAMES.map(emptyRow);
    CURRENT_DATE = toDisplayDate(selected);
    APP_DATA = { meta: { ...(archived.meta || {}), blockName:'GAZOLE DEVELOPMENT BLOCK', districtName:'MALDA', schemeName:'VB-G RAM G', lastSyncedAt:result.updatedAt || archived.meta?.lastSyncedAt || null, liveStorageAvailable:apiAvailable,
        archiveCount:(archived.dates || []).length, archiveFirstDate:archived.dates?.[0] || '', archiveLastDate:archived.dates?.[archived.dates.length-1] || '' },
      gpMaster: GP_NAMES.map(gp => ({ gp, dailyTarget:safeNum(targets[gp]), target7d:safeNum(targets[gp]), target15d:safeNum(targets[gp]), pdBase:0 })),
      dates: dates.map(toDisplayDate), byDate, syncLog: [], anomalies: archived.anomalies || [] };
    if (!APP_DATA.dates.length) APP_DATA.dates = [CURRENT_DATE];
    let notice=document.getElementById('emptyReportNotice');
    if(!notice){notice=document.createElement('div');notice.id='emptyReportNotice';notice.className='mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900';document.querySelector('main')?.prepend(notice);}
    const displayedISO=fromDisplayDate(CURRENT_DATE);
    const messages = [];
    if (!apiAvailable) messages.push('Live report storage is unavailable; this page is showing the recovered, read-only historical archive.');
    if (!dates.length) messages.push('No report exists in this selected range. The displayed rows are blank placeholders, not portal values.');
    else if (displayedISO < end) messages.push(`No report exists for the selected end date ${toDisplayDate(end)}. Showing the latest saved report: ${CURRENT_DATE}.`);
    if (messages.length) { notice.textContent=messages.join(' '); notice.classList.remove('hidden'); }
    else notice.classList.add('hidden');
    PORTAL_SOURCES = ARCHIVE_DATA?.sources || { sources:[] };
    window.PORTAL_SOURCE_ERROR = null;
    PENDING_SCHEMES = ARCHIVE_DATA?.pending || { asOnDate:'', schemes:[] };
    const status = document.getElementById('syncStatusBadge');
    status.classList.toggle('text-amber-300',!apiAvailable);
    status.classList.toggle('text-emerald-300',apiAvailable);
    status.innerHTML = `<span class="w-2 h-2 rounded-full ${apiAvailable?'bg-emerald-400':'bg-amber-400'}"></span> ${apiAvailable?'Public daily report':'Read-only archive'}${loggedIn ? ` · Admin: ${esc(currentUser)}` : ''} · Range ${esc(toDisplayDate(start))}–${esc(toDisplayDate(end))}`;
    const scopeLabel = document.getElementById('reportScopeLabel');
    if (scopeLabel) scopeLabel.textContent = `${CURRENT_DATE} latest · ${toDisplayDate(start)} to ${toDisplayDate(end)}`;
    const gpSel = document.getElementById('delayGpFilter');
    if (gpSel) gpSel.innerHTML = '<option value="ALL">All GPs</option>' + GP_NAMES.map(gp => `<option value="${gp}">${gp}</option>`).join('');
    renderAll();
    refreshPortalSourceStatus();
    animateMetrics('#kpiGrid');
    animateMetrics('#analyticsKpiGrid');
    setLoading(false);
  }

  window.focusReportRange = function() {
    document.getElementById('rangeControls')?.scrollIntoView({ behavior:'smooth', block:'center' });
    document.getElementById('rangeStart')?.focus();
  };
  window.applyReportPreset = async function(preset) {
    const startInput = document.getElementById('rangeStart');
    const endInput = document.getElementById('rangeEnd');
    if (!startInput || !endInput) return;
    const dates = (ARCHIVE_DATA?.report?.dates || []).map(fromDisplayDate).sort();
    const latest = dates[dates.length - 1] || todayISO();
    if (preset === 'latest') { startInput.value = latest; endInput.value = latest; }
    try { await loadRange(); showToast(preset === 'latest' ? 'Latest report selected.' : 'Report date range updated.'); }
    catch (error) { showToast(error.message); }
  };

  function renderPublicUnavailable() {
    loadRange().catch(error => showToast(error.message));
  }

  window.getEnrichedRows = function(dateKey) {
    const source = APP_DATA?.byDate?.[dateKey] || GP_NAMES.map(emptyRow);
    const master = Object.fromEntries(GP_NAMES.map(gp => [gp, safeNum(targets[gp] ?? 500)]));
    return GP_NAMES.map(gp => {
      const row = { ...emptyRow(gp), ...(source.find(r => r.gp === gp) || {}) };
      const dailyTarget = master[gp];
      const dailyPct = dailyTarget ? +(row.todayAch / dailyTarget * 100).toFixed(1) : 0;
      const nmmsPct = row.demand ? +(row.nmms / row.demand * 100).toFixed(1) : 0;
      const anomalies = [];
      if (row.demand > 0 && row.nmms > row.demand) anomalies.push('NMMS > Demand');
      if (row.pbaApproved > 0 && row.pbaOngoing > row.pbaApproved) anomalies.push('PBA Ongoing > Approved');
      if (row.pbaRunning === 0) anomalies.push('Zero PBA');
      return { ...row, dailyTarget, target7d:dailyTarget, target15d:dailyTarget, dailyPct, pct7d:dailyPct, nmmsPct,
        pdNonPBA:row.pdAchieved - row.pdPBA, pdImprovement:row.pdAchieved, anomalies };
    });
  };

  window.renderKpis = function(rows) {
    const total = key => rows.reduce((sum,r) => sum + safeNum(r[key]),0);
    const achieved = total('todayAch'), target = total('dailyTarget'), pct = target ? (achieved / target * 100).toFixed(1) : '0.0';
    const demand = total('demand'), nmms = total('nmms');
    const dateKeys = (APP_DATA?.dates || []).filter(d => fromDisplayDate(d) < fromDisplayDate(CURRENT_DATE)); const previous = dateKeys.length ? window.getEnrichedRows(dateKeys[dateKeys.length - 1]) : [];
    const prevTotal = key => previous.reduce((sum,r) => sum + safeNum(r[key]),0); const delta = (current, old) => old ? `${current >= old ? '+' : ''}${((current-old)/old*100).toFixed(1)}% vs previous` : 'Baseline report';
    const cards = [
      { title:'Daily PD Achieved', val:fmt(achieved), sub:`${pct}% of ${fmt(target)} target · ${delta(achieved,prevTotal('todayAch'))}`, accent:'border-l-emerald-600' },
      { title:'Cumulative PD', val:fmt(total('pdAchieved')), sub:`Report ${CURRENT_DATE} · ${delta(total('pdAchieved'),prevTotal('pdAchieved'))}`, accent:'border-l-blue-600' },
      { title:'NMMS Attendance', val:`${demand ? (nmms/demand*100).toFixed(1) : '0.0'}%`, sub:`${fmt(nmms)} / ${fmt(demand)} demand · ${delta(nmms,prevTotal('nmms'))}`, accent:'border-l-indigo-600' },
      { title:'AS/TS Pending', val:`${fmt(total('astsPending'))} works`, sub:`${fmt(total('astsEstPD'))} PD · ${delta(total('astsPending'),prevTotal('astsPending'))}`, accent:'border-l-rose-600' },
      { title:'Under SECURE', val:`${fmt(total('securePending'))} works`, sub:`${fmt(total('secureEstPD'))} PD · ${delta(total('securePending'),prevTotal('securePending'))}`, accent:'border-l-amber-500' }
    ];
    document.getElementById('kpiGrid').innerHTML = cards.map(c => `<div class="bg-white rounded-xl border border-slate-200 border-l-4 ${c.accent} p-4 shadow-sm print-card motion-card"><div class="text-[11px] font-bold uppercase tracking-wider text-slate-500">${c.title}</div><div class="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">${c.val}</div><div class="mt-0.5 text-xs text-slate-500 tabular-nums">${c.sub}</div></div>`).join('');
  };

  window.renderBlockTrendChart = function() {
    const dates = (APP_DATA.dates || []).filter(d => fromDisplayDate(d) >= activeRange.from && fromDisplayDate(d) <= activeRange.to);
    const ctx = document.getElementById('blockTrendChart').getContext('2d');
    if (blockTrendChartInst) blockTrendChartInst.destroy();
    const dailyPD = dates.map(d => (APP_DATA.byDate[d] || []).reduce((sum,r) => sum + safeNum(r.todayAch),0));
    const nmms = dates.map(d => (APP_DATA.byDate[d] || []).reduce((sum,r) => sum + safeNum(r.nmms),0));
    const demand = dates.map(d => (APP_DATA.byDate[d] || []).reduce((sum,r) => sum + safeNum(r.demand),0));
    const datasets = TREND_MODE === 'pd' ? [{ label:'Daily PD achieved', data:dailyPD, borderColor:'#0f172a', backgroundColor:'rgba(15,23,42,.08)', fill:true, tension:.3, borderWidth:2.5 }] : [
      { label:'Demand generated', data:demand, borderColor:'#2563eb', backgroundColor:'rgba(37,99,235,.08)', fill:true, tension:.3, borderWidth:2.5 },
      { label:'NMMS attendance', data:nmms, borderColor:'#f59e0b', backgroundColor:'rgba(245,158,11,.12)', fill:true, tension:.3, borderWidth:2.5 }];
    const peak = Math.max(1, ...datasets.flatMap(dataset => dataset.data));
    const compact = window.matchMedia?.('(max-width: 640px)').matches;
    blockTrendChartInst = new Chart(ctx,{ type:'line', data:{labels:dates.map(d => d.slice(0,5)),datasets:datasets.map(dataset => ({...dataset,pointRadius:dates.length > 14 ? 2 : 3,pointHoverRadius:6,spanGaps:true}))}, options:{responsive:true,maintainAspectRatio:false,resizeDelay:120,interaction:{mode:'index',intersect:false},layout:{padding:{top:compact?0:4,right:compact?2:10,bottom:compact?0:2,left:compact?0:4}},
      plugins:{legend:{position:'top',align:'start',labels:{boxWidth:compact?10:12,padding:compact?8:16,font:{size:compact?9:11,weight:'600'}}},tooltip:{padding:10,displayColors:true,callbacks:{title:items=>`Report date: ${items[0]?.label || ''}`,label:item=>` ${item.dataset.label}: ${fmt(item.raw)} persondays`}}},scales:{y:{beginAtZero:true,suggestedMax:Math.ceil(peak*1.12),ticks:{precision:0,maxTicksLimit:compact?5:7,font:{size:compact?9:11}},grid:{color:'#e8eef5'},title:{display:!compact,text:'Persondays'}},x:{grid:{display:false},ticks:{autoSkip:true,maxTicksLimit:compact?6:12,maxRotation:0,minRotation:0,padding:compact?4:8,font:{size:compact?9:11}}}}} });
    document.getElementById('trendDaysCount').textContent = dates.length;
  };

  window.renderAnalyticsStudio = function() {
    if (!APP_DATA || !window.Chart || !document.getElementById('analyticsMomentumChart')) return;
    const rows = getEnrichedRows(CURRENT_DATE);
    const sum = key => rows.reduce((total, row) => total + safeNum(row[key]), 0);
    const totalTarget = sum('dailyTarget'), totalPD = sum('todayAch'), totalDemand = sum('demand'), totalNMMS = sum('nmms');
    const backlog = rows.map(row => ({ ...row, blockedPD: safeNum(row.astsEstPD) + safeNum(row.secureEstPD) })).sort((a,b) => b.blockedPD - a.blockedPD);
    const dates = (APP_DATA.dates || []).filter(d => fromDisplayDate(d) >= activeRange.from && fromDisplayDate(d) <= activeRange.to);
    const destroy = chart => { if (chart) chart.destroy(); };
    document.getElementById('analyticsDateLabel').textContent = `${CURRENT_DATE} · ${dates.length} snapshots`;
    const kpis = [
      ['Target attainment', `${totalTarget ? (totalPD / totalTarget * 100).toFixed(1) : '0.0'}%`, `${fmt(totalPD)} of ${fmt(totalTarget)} PD`, 'blue'],
      ['Attendance conversion', `${totalDemand ? (totalNMMS / totalDemand * 100).toFixed(1) : '0.0'}%`, `${fmt(totalNMMS)} present of ${fmt(totalDemand)} demand`, 'amber'],
      ['Blocked persondays', fmt(sum('astsEstPD') + sum('secureEstPD')), `${fmt(sum('astsPending') + sum('securePending'))} works in pipeline`, 'rose'],
      ['On-track GPs', `${rows.filter(r => r.dailyPct >= 60).length} / ${rows.length}`, 'Achievement at or above 60%', 'green']
    ];
    document.getElementById('analyticsKpiGrid').innerHTML = kpis.map(([title,value,sub,color]) => `<div class="analytics-kpi ${color}"><div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">${title}</div><div class="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">${value}</div><div class="mt-0.5 text-xs text-slate-500">${sub}</div></div>`).join('');

    const labels = dates.map(d => d.slice(0,5));
    const dailyPD = dates.map(d => (APP_DATA.byDate[d] || []).reduce((n,r) => n + safeNum(r.todayAch), 0));
    const dailyTarget = dates.map(() => totalTarget);
    destroy(analyticsMomentumChartInst);
    analyticsMomentumChartInst = new Chart(document.getElementById('analyticsMomentumChart'), { type:'line', data:{labels, datasets:[
      {label:'PD achieved',data:dailyPD,borderColor:'#2563eb',backgroundColor:'rgba(37,99,235,.12)',fill:true,tension:.35,borderWidth:3},
      {label:'Block target',data:dailyTarget,borderColor:'#94a3b8',borderDash:[6,5],pointRadius:0,borderWidth:2}
    ]}, options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'top',labels:{boxWidth:12,font:{size:11,weight:'600'}}}},scales:{y:{beginAtZero:true,grid:{color:'#eef2f7'}},x:{grid:{display:false}}}} });

    const attendanceRate = dates.map(d => { const rr=APP_DATA.byDate[d]||[], demand=rr.reduce((n,r)=>n+safeNum(r.demand),0), nmms=rr.reduce((n,r)=>n+safeNum(r.nmms),0); return demand ? +(nmms/demand*100).toFixed(1) : 0; });
    destroy(analyticsAttendanceChartInst);
    analyticsAttendanceChartInst = new Chart(document.getElementById('analyticsAttendanceChart'), { type:'bar', data:{labels, datasets:[{label:'Attendance rate',data:attendanceRate,backgroundColor:attendanceRate.map(v=>v>=60?'#10b981':v>=30?'#f59e0b':'#f43f5e'),borderRadius:7,barThickness:18}]}, options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>` ${c.raw}%`}}},scales:{y:{beginAtZero:true,max:100,ticks:{callback:v=>`${v}%`},grid:{color:'#eef2f7'}},x:{grid:{display:false}}}} });

    destroy(analyticsBacklogChartInst);
    analyticsBacklogChartInst = new Chart(document.getElementById('analyticsBacklogChart'), { type:'bar', data:{labels:backlog.map(r=>r.gp),datasets:[{label:'AS/TS blocked PD',data:backlog.map(r=>safeNum(r.astsEstPD)),backgroundColor:'#fb7185',borderRadius:5},{label:'SECURE pipeline PD',data:backlog.map(r=>safeNum(r.secureEstPD)),backgroundColor:'#fbbf24',borderRadius:5}]}, options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',interaction:{mode:'index',intersect:false},plugins:{legend:{position:'top',labels:{boxWidth:12,font:{size:11,weight:'600'}}}},scales:{x:{beginAtZero:true,grid:{color:'#eef2f7'}},y:{stacked:true,grid:{display:false},ticks:{font:{size:10,weight:'600'}}}}} });

    const schemes = PENDING_SCHEMES?.schemes || [];
    const buckets = [schemes.filter(s=>safeNum(s.daysPending)>15).length, schemes.filter(s=>safeNum(s.daysPending)>=8 && safeNum(s.daysPending)<=15).length, schemes.filter(s=>safeNum(s.daysPending)<8).length];
    destroy(analyticsPipelineChartInst);
    analyticsPipelineChartInst = new Chart(document.getElementById('analyticsPipelineChart'), { type:'doughnut', data:{labels:['Critical · 16+ days','Warning · 8–15 days','Fresh · 0–7 days'],datasets:[{data:buckets,backgroundColor:['#f43f5e','#f59e0b','#10b981'],borderWidth:0,hoverOffset:8}]}, options:{responsive:true,maintainAspectRatio:false,cutout:'68%',plugins:{legend:{position:'bottom',labels:{padding:16,usePointStyle:true,font:{size:11,weight:'600'}}},tooltip:{callbacks:{label:c=>` ${c.label}: ${c.raw} schemes`}}}} });

    const heatmap = document.getElementById('analyticsHeatmap');
    const heatDates = dates.slice(-14);
    heatmap.innerHTML = `<div class="heatmap-grid" style="--heat-cols:${Math.max(heatDates.length,1)}"><div class="heatmap-corner">GP / Date</div>${heatDates.map(d=>`<div class="heatmap-date">${esc(d.slice(0,5))}</div>`).join('')}${rows.map(row=>`<div class="heatmap-label">${esc(row.gp)}</div>${heatDates.map(d=>{const rr=getEnrichedRows(d).find(x=>x.gp===row.gp)||row;const v=Math.min(Number(rr.dailyPct)||0,100);const cls=v<30?'heat-critical':v<60?'heat-warning':'heat-good';return `<button class="heat-cell ${cls}" title="${esc(row.gp)} · ${esc(d)} · ${v}%" onclick="openDrawer('${esc(row.gp)}')">${v.toFixed(0)}</button>`;}).join('')}`).join('')}</div><div class="heatmap-legend"><span><i class="heat-critical"></i>Critical &lt;30%</span><span><i class="heat-warning"></i>Moderate 30–59%</span><span><i class="heat-good"></i>On track ≥60%</span></div>`;

    const monthSourceDates = dates.length ? dates : (APP_DATA.dates || []);
    const monthKeys = [...new Set(monthSourceDates.map(d => fromDisplayDate(d).slice(0,7)))].sort();
    const monthStats = monthKeys.map(month => {
      const stats = Object.fromEntries(GP_NAMES.map(gp => [gp, { achieved:0, target:0 }]));
      monthSourceDates.filter(d => fromDisplayDate(d).startsWith(month)).forEach(d => getEnrichedRows(d).forEach(row => { stats[row.gp].achieved += safeNum(row.todayAch); stats[row.gp].target += safeNum(row.dailyTarget); }));
      return { month, values: Object.fromEntries(GP_NAMES.map(gp => [gp, stats[gp].target ? +(stats[gp].achieved / stats[gp].target * 100).toFixed(1) : 0])), details:stats };
    });
    const monthLabel = month => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month:'short', year:'numeric', timeZone:'UTC' });
    const gpFilter = document.getElementById('analyticsGpTrendFilter');
    const previousSelection = gpFilter ? [...gpFilter.selectedOptions].map(option => option.value) : [];
    if (gpFilter) {
      gpFilter.innerHTML = GP_NAMES.map(gp => `<option value="${esc(gp)}">${esc(gp)}</option>`).join('');
      previousSelection.forEach(gp => { const option = [...gpFilter.options].find(item => item.value === gp); if (option) option.selected = true; });
      if (!gpFilter.dataset.bound) {
        gpFilter.addEventListener('change', () => renderAnalyticsStudio());
        document.getElementById('analyticsGpTrendReset')?.addEventListener('click', () => { [...gpFilter.options].forEach(option => { option.selected = false; }); renderAnalyticsStudio(); });
        gpFilter.dataset.bound = 'true';
      }
    }
    const selectedGPs = previousSelection.length ? previousSelection : GP_NAMES;
    const lineColors = ['#0f766e','#2563eb','#e11d48','#d97706','#7c3aed','#0891b2','#475569','#16a34a','#db2777','#4f46e5','#ca8a04','#0d9488','#9333ea','#be123c','#0369a1'];
    destroy(analyticsMonthComparisonChartInst);
    analyticsMonthComparisonChartInst = new Chart(document.getElementById('analyticsMonthComparisonChart'), { type:'line', data:{labels:monthKeys.map(monthLabel),datasets:selectedGPs.map((gp,index)=>({label:gp,data:monthStats.map(item=>item.values[gp] || 0),borderColor:lineColors[index % lineColors.length],backgroundColor:lineColors[index % lineColors.length]+'22',borderWidth:2.5,pointRadius:4,pointHoverRadius:6,tension:.28,fill:false}))}, options:{responsive:true,maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend:{position:'top',labels:{boxWidth:12,font:{size:10,weight:'600'}}},tooltip:{callbacks:{label:c=>` ${c.dataset.label}: ${c.raw}% achievement`}}},scales:{y:{beginAtZero:true,max:100,ticks:{callback:v=>`${v}%`},grid:{color:'#eef2f7'},title:{display:true,text:'Monthly target achievement'}},x:{grid:{display:false},ticks:{font:{size:10,weight:'600'}}}}} });
    const monthBadge = document.getElementById('analyticsMonthBadge');
    if (monthBadge) monthBadge.textContent = `${selectedGPs.length} GPs · ${monthKeys.length} months`;
    const monthHint = document.getElementById('analyticsMonthFilterHint');
    if (monthHint) monthHint.textContent = selectedGPs.length === GP_NAMES.length ? 'Showing all GPs · Select specific GPs for a clearer trend' : `Showing ${selectedGPs.length} selected GP${selectedGPs.length === 1 ? '' : 's'}`;
    const monthTable = document.getElementById('analyticsMonthDataTable');
    if (monthTable) {
      monthTable.innerHTML = `<table class="w-full text-[10px] text-left"><thead class="sticky top-0 bg-slate-100 text-slate-600 uppercase"><tr><th class="px-2 py-2">GP</th><th class="px-2 py-2">Month</th><th class="px-2 py-2 text-right">Target</th><th class="px-2 py-2 text-right">Achieved</th><th class="px-2 py-2 text-right">%</th></tr></thead><tbody class="divide-y divide-slate-100">${selectedGPs.flatMap(gp => monthStats.map(item => { const detail=item.details[gp] || {target:0,achieved:0}; const pct=item.values[gp] || 0; const color=pct>=60?'text-emerald-700':pct>=30?'text-amber-700':'text-rose-700'; return `<tr class="hover:bg-slate-50"><td class="px-2 py-1.5 font-bold text-slate-800">${esc(gp)}</td><td class="px-2 py-1.5 text-slate-500">${esc(monthLabel(item.month))}</td><td class="px-2 py-1.5 text-right tabular-nums">${fmt(detail.target)}</td><td class="px-2 py-1.5 text-right tabular-nums">${fmt(detail.achieved)}</td><td class="px-2 py-1.5 text-right font-extrabold ${color}">${pct.toFixed(1)}%</td></tr>`; })).join('')}</tbody></table>`;
    }

    destroy(analyticsQuadrantChartInst);
    analyticsQuadrantChartInst = new Chart(document.getElementById('analyticsQuadrantChart'), { type:'bubble', data:{datasets:rows.map(row=>({label:row.gp,data:[{x:Math.min(row.dailyPct,100),y:Math.min(row.nmmsPct,100),r:Math.max(5,Math.min(18,Math.sqrt(row.blockedPD||1)/10))}],backgroundColor:getStatusColor(row.dailyPct).bar+'cc',borderColor:getStatusColor(row.dailyPct).bar,borderWidth:1}))}, options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>{const r=rows[c.datasetIndex];return `${r.gp}: ${r.dailyPct}% delivery · ${r.nmmsPct}% attendance · ${fmt(r.blockedPD)} blocked PD`;}}}},scales:{x:{min:0,max:100,title:{display:true,text:'Daily delivery achievement %'}},y:{min:0,max:100,title:{display:true,text:'NMMS attendance %'}}}} });

    const cumulative = dates.map(d => (APP_DATA.byDate[d]||[]).reduce((n,r)=>n+safeNum(r.pdAchieved),0));
    const pbaCumulative = dates.map(d => (APP_DATA.byDate[d]||[]).reduce((n,r)=>n+safeNum(r.pdPBA),0));
    destroy(analyticsCumulativeChartInst);
    analyticsCumulativeChartInst = new Chart(document.getElementById('analyticsCumulativeChart'), {type:'line',data:{labels,datasets:[{label:'Cumulative PD',data:cumulative,borderColor:'#10b981',backgroundColor:'rgba(16,185,129,.12)',fill:true,tension:.3,borderWidth:3},{label:'PBA PD',data:pbaCumulative,borderColor:'#6366f1',backgroundColor:'rgba(99,102,241,.08)',fill:true,tension:.3,borderWidth:2}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'top',labels:{boxWidth:12,font:{size:11,weight:'600'}}}},scales:{y:{beginAtZero:true,grid:{color:'#eef2f7'}},x:{grid:{display:false}}}}});

    const pendingCount = schemes.length;
    const startedEstimate = rows.reduce((n,r)=>n+safeNum(r.pbaRunning),0);
    const funnelLabels = ['Pending register','AS/TS pending','Under SECURE','Sent for SAAP','Running PBA'];
    const funnelValues = [pendingCount, sum('astsPending'), sum('securePending'), sum('saapCount'), startedEstimate];
    destroy(analyticsFunnelChartInst);
    analyticsFunnelChartInst = new Chart(document.getElementById('analyticsFunnelChart'), {type:'bar',data:{labels:funnelLabels,datasets:[{label:'Items',data:funnelValues,backgroundColor:['#0f172a','#f43f5e','#f59e0b','#8b5cf6','#10b981'],borderRadius:7,barThickness:24}]},options:{responsive:true,maintainAspectRatio:false,indexAxis:'y',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true,grid:{color:'#eef2f7'}},y:{grid:{display:false}}}}});

    const paretoTotal = backlog.reduce((n,r)=>n+r.blockedPD,0); let running=0;
    const paretoPct = backlog.map(r=>{running+=r.blockedPD;return paretoTotal?+(running/paretoTotal*100).toFixed(1):0;});
    destroy(analyticsParetoChartInst);
    analyticsParetoChartInst = new Chart(document.getElementById('analyticsParetoChart'), {data:{labels:backlog.map(r=>r.gp),datasets:[{type:'bar',label:'Blocked PD',data:backlog.map(r=>r.blockedPD),backgroundColor:'#fb7185',borderRadius:5,yAxisID:'y'},{type:'line',label:'Cumulative %',data:paretoPct,borderColor:'#0f172a',backgroundColor:'#0f172a',pointRadius:3,tension:.25,yAxisID:'y1'}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'top',labels:{boxWidth:12,font:{size:11,weight:'600'}}}},scales:{y:{beginAtZero:true,grid:{color:'#eef2f7'},title:{display:true,text:'Blocked PD'}},y1:{position:'right',min:0,max:100,grid:{drawOnChartArea:false},ticks:{callback:v=>`${v}%`},title:{display:true,text:'Cumulative share'}},x:{grid:{display:false}}}}});

    const quality = [
      ['NMMS > demand', rows.filter(r=>r.demand>0 && r.nmms>r.demand).length, 'rose'],
      ['PBA > approved', rows.filter(r=>r.pbaApproved>0 && r.pbaOngoing>r.pbaApproved).length, 'amber'],
      ['Zero PBA running', rows.filter(r=>r.pbaRunning===0).length, 'rose'],
      ['Missing GP rows', Math.max(0, GP_NAMES.length-rows.length), 'slate'],
      ['Critical delivery', rows.filter(r=>r.dailyPct<30).length, 'rose'],
      ['Reports in range', dates.length, 'green']
    ];
    const qualityCount = quality.reduce((n,item)=>n+item[1],0);
    document.getElementById('analyticsQualityBadge').textContent = qualityCount ? `${qualityCount} signals` : 'No issues found';
    document.getElementById('analyticsQualityGrid').innerHTML = quality.map(([label,value,color])=>`<div class="quality-tile ${color}"><div class="text-[10px] font-bold uppercase tracking-wide text-slate-500">${label}</div><div class="mt-1 text-xl font-extrabold text-slate-900">${fmt(value)}</div></div>`).join('');

    const priority = rows.map(row => ({...row, score:(100-Math.min(row.dailyPct,100)) + Math.min(row.blockedPD / 500, 40) + (row.demand && row.nmms/row.demand < .4 ? 20 : 0)})).sort((a,b)=>b.score-a.score).slice(0,6);
    document.getElementById('analyticsPriorityList').innerHTML = priority.map((r,i) => `<button onclick="openDrawer('${esc(r.gp)}')" class="priority-item"><span class="priority-rank">${i+1}</span><span class="min-w-0 flex-1 text-left"><strong>${esc(r.gp)}</strong><small>${r.dailyPct}% delivery · ${r.nmmsPct}% attendance</small></span><span class="text-right"><strong>${fmt(r.blockedPD)}</strong><small>blocked PD</small></span></button>`).join('');
  };

  window.renderOverviewTable = function() {
    const q = (document.getElementById('gpSearch').value || '').trim().toUpperCase();
    const filter = document.getElementById('statusFilter').value;
    let rows = getEnrichedRows(CURRENT_DATE).filter(r => !q || r.gp.includes(q));
    if (filter === 'red') rows = rows.filter(r => r.dailyPct < 30);
    else if (filter === 'amber') rows = rows.filter(r => r.dailyPct >= 30 && r.dailyPct < 60);
    else if (filter === 'green') rows = rows.filter(r => r.dailyPct >= 60);
    else if (filter === 'zeropba') rows = rows.filter(r => r.pbaRunning === 0);
    else if (filter === 'anomaly') rows = rows.filter(r => r.anomalies.length > 0);
    rows.sort((a,b) => { const av=a[CURRENT_SORT.key],bv=b[CURRENT_SORT.key]; const cmp=typeof av==='string'?av.localeCompare(bv):av-bv; return CURRENT_SORT.dir==='asc'?cmp:-cmp; });
    document.getElementById('gpTableBody').innerHTML = rows.map(r => {
      const st=getStatusColor(r.dailyPct); const badges=r.anomalies.map(a=>`<span class="ml-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">${esc(a)}</span>`).join('');
      return `<tr onclick="openDrawer('${r.gp}')" class="cursor-pointer transition hover:bg-slate-50"><td class="px-3 py-2.5 font-bold text-slate-900">${r.gp}${badges}</td><td class="px-3 py-2.5 text-right text-slate-600">${fmt(r.dailyTarget)}</td><td class="px-3 py-2.5 text-right font-bold text-slate-900">${fmt(r.todayAch)}</td><td class="px-3 py-2.5 text-right"><span class="rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${st.bg}">${r.dailyPct}%</span></td><td class="px-3 py-2.5 text-right text-slate-700">${fmt(r.pdAchieved)}</td><td class="px-3 py-2.5 text-right font-semibold ${r.pbaRunning===0?'text-rose-600':'text-slate-700'}">${fmt(r.pbaRunning)}</td><td class="px-3 py-2.5 text-center no-print"><span class="rounded bg-slate-100 px-2 py-1 text-[11px] font-bold">Inspect →</span></td></tr>`;
    }).join('');
    const all=getEnrichedRows(CURRENT_DATE), total=k=>all.reduce((s,r)=>s+safeNum(r[k]),0);
    const ach=total('todayAch'), target=total('dailyTarget'), dem=total('demand'), nm=total('nmms');
    document.getElementById('gpTableFoot').innerHTML=`<tr><td class="px-3 py-3">BLOCK TOTAL (${GP_NAMES.length} GPs)</td><td class="px-3 py-3 text-right">${fmt(target)}</td><td class="px-3 py-3 text-right">${fmt(ach)}</td><td class="px-3 py-3 text-right text-emerald-300">${target?(ach/target*100).toFixed(1):'0.0'}%</td><td class="px-3 py-3 text-right">${fmt(total('pdAchieved'))}</td><td class="px-3 py-3 text-right">${fmt(total('pbaRunning'))}</td><td></td></tr>`;
  };

  window.exportExcelReport = function() {
    const wb=XLSX.utils.book_new(), rangeRows=[];
    const dates=(APP_DATA.dates||[]).filter(d=>fromDisplayDate(d)>=activeRange.from&&fromDisplayDate(d)<=activeRange.to);
    for (const date of dates) for (const r of getEnrichedRows(date)) rangeRows.push({Date:date,'Gram Panchayat':r.gp,'Daily PD Target':r.dailyTarget,'PD Achieved Today':r.todayAch,'Daily Achievement %':`${r.dailyPct}%`,'Cumulative PD':r.pdAchieved,'NMMS':r.nmms,'Demand':r.demand,'PBA Running':r.pbaRunning,'AS/TS Pending':r.astsPending,'AS/TS Est. PD':r.astsEstPD,'Under SECURE':r.securePending,'SECURE Est. PD':r.secureEstPD,'Sent for SAAP':r.saapCount,'SAAP Est. PD':r.saapEstPD});
    const selected=getEnrichedRows(CURRENT_DATE).map((r,i)=>({Sl:i+1,'Gram Panchayat':r.gp,'Daily PD Target':r.dailyTarget,'PD Achieved Today':r.todayAch,'Daily Achievement %':`${r.dailyPct}%`,'Cumulative PD':r.pdAchieved,'NMMS':r.nmms,'Demand':r.demand,'PBA Running':r.pbaRunning,'AS/TS Pending':r.astsPending,'AS/TS Est. PD':r.astsEstPD,'Under SECURE':r.securePending,'SECURE Est. PD':r.secureEstPD,'Sent for SAAP':r.saapCount,'SAAP Est. PD':r.saapEstPD}));
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(selected),'Selected Day');
    XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rangeRows),'Daily Range');
    XLSX.writeFile(wb,`Gazole_Daily_Report_${activeRange.from}_to_${activeRange.to}.xlsx`);
    showToast('Daily date-range Excel report exported.');
  };

  window.downloadPdfReport = async function() {
    if (!window.html2pdf) { showToast('PDF engine is still loading. Opening print-to-PDF instead.'); window.print(); return; }
    const active = Array.from(document.querySelectorAll('main>section')).find(section => !section.classList.contains('hidden'));
    if (!active) { showToast('Open a dashboard report tab before exporting PDF.'); return; }
    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'position:fixed;left:-10000px;top:0;width:1120px;background:#fff;color:#0f172a;padding:24px;z-index:-1;';
    const heading = document.createElement('div');
    heading.innerHTML = `<div style="font:800 20px Inter,Arial,sans-serif;color:#0f4c5c;">Gazole Development Block — BDO Command Center</div><div style="font:600 11px Inter,Arial,sans-serif;color:#64748b;margin:4px 0 16px;">VB-G RAM G · Selected report: ${esc(typeof CURRENT_DATE !== 'undefined' ? CURRENT_DATE : '')}</div>`;
    wrapper.appendChild(heading);
    const clone = active.cloneNode(true);
    clone.classList.remove('hidden');
    clone.querySelectorAll('.no-print,.no-presentation,button,input,select,textarea').forEach(el => el.remove());
    clone.querySelectorAll('.sticky,.sticky-filter-bar').forEach(el => { el.style.position = 'static'; el.style.top = 'auto'; });
    wrapper.appendChild(clone);
    document.body.appendChild(wrapper);
    showToast('Preparing PDF download…');
    const date = typeof CURRENT_DATE !== 'undefined' ? CURRENT_DATE.replaceAll('.', '-') : 'report';
    try {
      await window.html2pdf().set({ margin:[8,8,8,8], filename:`Gazole_BDO_Dashboard_${date}.pdf`, image:{type:'jpeg',quality:.95}, html2canvas:{scale:1.35,backgroundColor:'#ffffff',useCORS:true,logging:false}, jsPDF:{unit:'mm',format:'a4',orientation:'landscape',compress:true}, pagebreak:{mode:['css','legacy']} }).from(wrapper).save();
      showToast('Dashboard PDF downloaded.');
    } catch (error) {
      console.error('PDF export failed:', error); showToast('PDF download failed. Opening print-to-PDF instead.'); window.print();
    } finally { wrapper.remove(); }
  };

  window.renderWhatsAppPack = function() {
    const rows=getEnrichedRows(CURRENT_DATE), sum=key=>rows.reduce((n,r)=>n+safeNum(r[key]),0);
    const achieved=sum('todayAch'), target=sum('dailyTarget'), demand=sum('demand'), nmms=sum('nmms');
    const sorted=rows.slice().sort((a,b)=>b.dailyPct-a.dailyPct), top=sorted.slice(0,3), bottom=sorted.slice(-3).reverse();
    const text=`*GAZOLE DEVELOPMENT BLOCK — VB-G RAM G DAILY BRIEF*\nDate: *${CURRENT_DATE}*\n\n*BLOCK SNAPSHOT*\n• Daily PD achieved: *${fmt(achieved)} / ${fmt(target)} (${target?(achieved/target*100).toFixed(1):'0.0'}%)*\n• Cumulative PD: *${fmt(sum('pdAchieved'))}*\n• NMMS attendance: *${fmt(nmms)} / ${fmt(demand)} (${demand?(nmms/demand*100).toFixed(1):'0.0'}%)*\n• AS/TS pending: *${fmt(sum('astsPending'))} works (${fmt(sum('astsEstPD'))} estimated PD)*\n• Under SECURE: *${fmt(sum('securePending'))} works*\n\n*TOP DAILY TARGET ACHIEVEMENT*\n${top.map((r,i)=>`${i+1}. ${r.gp} — *${r.dailyPct}%* (${fmt(r.todayAch)} / ${fmt(r.dailyTarget)} PD)`).join('\n')}\n\n*LOWEST DAILY TARGET ACHIEVEMENT*\n${bottom.map((r,i)=>`${i+1}. ${r.gp} — *${r.dailyPct}%* (${fmt(r.todayAch)} / ${fmt(r.dailyTarget)} PD)`).join('\n')}\n\n— *BDO Office, Gazole*`;
    document.getElementById('waBriefText').value=text;
    const canvas=document.getElementById('waCanvas'),ctx=canvas.getContext('2d');
    ctx.fillStyle='#0f172a';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#059669';ctx.fillRect(0,0,canvas.width,14);
    ctx.fillStyle='#fff';ctx.font='bold 46px Inter, sans-serif';ctx.fillText('GAZOLE BDO DAILY REPORT',60,110);
    ctx.font='30px Inter, sans-serif';ctx.fillStyle='#cbd5e1';ctx.fillText(`Report date: ${CURRENT_DATE}`,60,165);
    ctx.fillStyle='#10b981';ctx.font='bold 64px Inter, sans-serif';ctx.fillText(`${fmt(achieved)} / ${fmt(target)} PD`,60,280);
    ctx.fillStyle='#fff';ctx.font='bold 34px Inter, sans-serif';ctx.fillText(`Daily target achievement: ${target?(achieved/target*100).toFixed(1):'0.0'}%`,60,340);
    ctx.fillStyle='#cbd5e1';ctx.font='28px Inter, sans-serif';ctx.fillText(`Cumulative PD: ${fmt(sum('pdAchieved'))}`,60,410);
    ctx.fillText(`NMMS: ${fmt(nmms)} / ${fmt(demand)}`,60,460);
    ctx.fillText(`AS/TS pending: ${fmt(sum('astsPending'))} · SECURE: ${fmt(sum('securePending'))}`,60,510);
    ctx.fillStyle='#fff';ctx.font='bold 32px Inter, sans-serif';ctx.fillText('GP DAILY ACHIEVEMENT',60,600);
    ctx.font='26px Inter, sans-serif';let y=655;
    for(const r of rows){ctx.fillStyle=r.dailyPct<30?'#fda4af':r.dailyPct<60?'#fcd34d':'#6ee7b7';ctx.fillText(`${r.gp.padEnd(18)} ${String(r.dailyPct).padStart(5)}%   ${fmt(r.todayAch)} / ${fmt(r.dailyTarget)} PD`,70,y);y+=31;}
  };

  function currentRows() { return APP_DATA?.byDate?.[CURRENT_DATE] || GP_NAMES.map(emptyRow); }
  function showModal(id) { const el=document.getElementById(id); el.classList.remove('hidden'); el.classList.add('flex'); }
  function closeModal(id) { const el=document.getElementById(id); el.classList.add('hidden'); el.classList.remove('flex'); }
  function requireLogin() { if (!loggedIn) { showToast('Admin sign-in is required to edit reports. Use Admin Login in the top-right.'); return false; } return true; }

  function drawEntryRows(rows) {
    document.getElementById('entryHead').innerHTML=`<tr><th class="p-2">Gram Panchayat</th>${FIELDS.map(([,label])=>`<th class="p-2">${label}</th>`).join('')}</tr>`;
    document.getElementById('entryBody').innerHTML=GP_NAMES.map((gp,i)=>{const r=rows.find(x=>x.gp===gp)||emptyRow(gp);return `<tr><td class="whitespace-nowrap p-2 font-bold">${gp}</td>${FIELDS.map(([key])=>`<td class="p-1"><input type="number" min="0" step="1" data-row="${i}" data-field="${key}" value="${safeNum(r[key])}" class="w-24 rounded border px-2 py-1.5 text-right"></td>`).join('')}</tr>`;}).join('');
  }
  function readEntryRows() {
    return GP_NAMES.map((gp,i)=>{const row=emptyRow(gp); for(const [key] of FIELDS) row[key]=safeNum(document.querySelector(`[data-row="${i}"][data-field="${key}"]`)?.value); row.projPD=row.demand+row.pbaRunning; return row;});
  }
  function openDailyEntry() {
    if(!requireLogin())return;
    const today=todayISO(), date=document.getElementById('entryDate');
    date.min=START_DATE; date.max=today<START_DATE?START_DATE:today;
    const entryISO=today<START_DATE?START_DATE:(CURRENT_DATE&&fromDisplayDate(CURRENT_DATE)>=START_DATE?fromDisplayDate(CURRENT_DATE):today);
    date.value=entryISO;
    const entryDateDisplay=toDisplayDate(entryISO);
    drawEntryRows(APP_DATA?.byDate?.[entryDateDisplay] || GP_NAMES.map(emptyRow));
    const saveButton=document.getElementById('saveDaily');
    saveButton.disabled=today<START_DATE;
    saveButton.classList.toggle('opacity-50',today<START_DATE);
    saveButton.title=today<START_DATE?'New report entry opens on 05 Dec 2026.':'Save daily report';
    document.getElementById('importMessage').textContent=today<START_DATE?'New report entry opens on 05 Dec 2026; the historical archive is read-only.':'';
    showModal('dailyEntryModal');
  }
  window.openDailyEntryFromNav = openDailyEntry;
  async function saveReport(date,rows) {
    if(date<START_DATE||date>todayISO())throw new Error('Report date must be 05 Dec 2026 or later and cannot be in the future.');
    const result=await api('reports',{method:'POST',body:JSON.stringify({date,rows})});
    if(date<activeRange.from) document.getElementById('rangeStart').value=date;
    if(date>activeRange.to) document.getElementById('rangeEnd').value=date;
    await loadRange(); return result;
  }
  function canonicalHeader(s) { return String(s||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,''); }
  const IMPORT_ALIASES = {
    gp:['gram panchayat','gp','gram panchayat name'], todayAch:['pd today','today pd','pd achieved today',"today's pd achievement",'daily pd','pd achieved today (pd)'],
    pdAchieved:['cumulative pd','pd achieved','total pd achieved'], pdPBA:['pd from pba','pba pd'], pbaRunning:['pba running','today running pba','running pba'],
    demand:['demand','pd demand','pd demand excl pba','pd demand (excl pba)'], nmms:['nmms','nmms attendance','nmms attendance (workers)'],
    astsPending:['as/ts pending','as/ts not started','as/ts recd not started','asts pending'], astsEstPD:['as/ts estimated pd','as/ts est pd','as/ts blocked pd','asts est pd'],
    securePending:['secure pending','under secure','under secure / estimate','secure schemes'], secureEstPD:['secure estimated pd','secure est pd','secure est pd (pd)'],
    saapCount:['sent for saap','saap count','saap'], saapEstPD:['saap estimated pd','saap est pd']
  };
  function normalizeImportedRows(rows) {
    const normalized = GP_NAMES.map(emptyRow), byGP = Object.fromEntries(normalized.map(row => [row.gp, row]));
    for (const source of Array.isArray(rows) ? rows : []) {
      const gp = String(source.gp || source.panchayat || source.gramPanchayat || '').trim().toUpperCase();
      if (!byGP[gp]) continue;
      const row = byGP[gp];
      row.nmms = safeNum(source.persondays ?? source.persondaysGenerated ?? source.nmms);
      row.nmmsWorks = safeNum(source.works ?? source.noOfWorks ?? source.nmmsWorks);
      row.nmmsMusterRolls = safeNum(source.musterRolls ?? source.noOfMusterRolls ?? source.nmmsMusterRolls);
      row.musterRollLinks = Array.isArray(source.musterRollLinks) ? source.musterRollLinks.filter(value => /^https:\/\//i.test(String(value))) : [];
    }
    return normalized;
  }
  function importWorkbook(file) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader(); reader.onerror=()=>reject(new Error('Could not read the selected file.'));
      reader.onload=e=>{try{
        if (/\.json$/i.test(file.name)) {
          const payload = JSON.parse(new TextDecoder().decode(e.target.result));
          const rows = payload.rows || payload.data || payload;
          if (!Array.isArray(rows)) throw new Error('The JSON file must contain a rows array.');
          window.__importedReportDate = String(payload.reportDate || '');
          resolve(normalizeImportedRows(rows));
          return;
        }
        const book=XLSX.read(e.target.result,{type:'array'}), sheet=book.Sheets[book.SheetNames[0]], raw=XLSX.utils.sheet_to_json(sheet,{defval:''});
        if(!raw.length)throw new Error('The first sheet has no data rows.');
        const rows=GP_NAMES.map(emptyRow), byGP=Object.fromEntries(rows.map(r=>[r.gp,r]));
        for(const source of raw){const cols=Object.fromEntries(Object.entries(source).map(([k,v])=>[canonicalHeader(k),v]));
          const gpKey=Object.keys(cols).find(k=>['gp','grampanchayat','grampanchayatname'].includes(k));
          if(!gpKey)continue; const gp=String(cols[gpKey]).trim().toUpperCase(); if(!byGP[gp])continue;
          for(const [field,aliases] of Object.entries(IMPORT_ALIASES)){if(field==='gp')continue;const keySet=aliases.map(canonicalHeader);const k=Object.keys(cols).find(x=>keySet.includes(x));if(k!==undefined&&cols[k]!=='')byGP[gp][field]=safeNum(cols[k]);}
          byGP[gp].projPD=byGP[gp].demand+byGP[gp].pbaRunning;
        }
        resolve(rows);
      }catch(err){reject(err);}}; reader.readAsArrayBuffer(file);
    });
  }
  function downloadTemplate() {
    const data=GP_NAMES.map(gp=>({ 'Gram Panchayat':gp,'PD today':0,'Cumulative PD':0,'PD from PBA':0,'PBA running':0,'PD demand':0,'NMMS attendance':0,'NMMS works':0,'Muster rolls':0,'AS/TS pending':0,'AS/TS estimated PD':0,'SECURE pending':0,'SECURE estimated PD':0,'Sent for SAAP':0,'SAAP estimated PD':0 }));
    const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(data),'Daily Data'); XLSX.writeFile(wb,'Gazole_Daily_Data_Template.xlsx');
  }

  window.openOfflineModal = function() {
    if(!requireLogin())return;
    const rows=currentRows();
    document.getElementById('offlineEditBody').innerHTML=GP_NAMES.map((gp,i)=>{const r=rows.find(x=>x.gp===gp)||emptyRow(gp);return `<tr><td class="p-2 font-bold">${gp}</td><td class="p-1.5 text-right"><input type="number" min="0" id="ed_asts_${i}" value="${safeNum(r.astsPending)}" class="w-16 rounded border px-2 py-1 text-right"></td><td class="p-1.5 text-right"><input type="number" min="0" id="ed_astspd_${i}" value="${safeNum(r.astsEstPD)}" class="w-24 rounded border px-2 py-1 text-right"></td><td class="p-1.5 text-right"><input type="number" min="0" id="ed_sec_${i}" value="${safeNum(r.securePending)}" class="w-16 rounded border px-2 py-1 text-right"></td><td class="p-1.5 text-right"><input type="number" min="0" id="ed_secpd_${i}" value="${safeNum(r.secureEstPD)}" class="w-24 rounded border px-2 py-1 text-right"></td><td class="p-1.5 text-right"><input type="number" min="0" id="ed_saap_${i}" value="${safeNum(r.saapCount)}" class="w-16 rounded border px-2 py-1 text-right"></td></tr>`;}).join('');
    document.querySelector('#offlineModal .relative > div:first-child p')?.replaceChildren(document.createTextNode(`Update protected SECURE / SAAP fields for ${CURRENT_DATE}. Changes save on the server.`));
    showModal('offlineModal');
  };
  window.closeOfflineModal = function(){closeModal('offlineModal');};
  window.applyOfflineEdits = async function(){
    try{const rows=currentRows();GP_NAMES.forEach((gp,i)=>{let r=rows.find(x=>x.gp===gp);if(!r){r=emptyRow(gp);rows.push(r);}r.astsPending=safeNum(document.getElementById(`ed_asts_${i}`).value);r.astsEstPD=safeNum(document.getElementById(`ed_astspd_${i}`).value);r.securePending=safeNum(document.getElementById(`ed_sec_${i}`).value);r.secureEstPD=safeNum(document.getElementById(`ed_secpd_${i}`).value);r.saapCount=safeNum(document.getElementById(`ed_saap_${i}`).value);}); await saveReport(fromDisplayDate(CURRENT_DATE),rows);closeModal('offlineModal');showToast('SECURE / SAAP figures saved securely.');}
    catch(e){showToast(e.message);}
  };

  async function init() {
    ensureStylesAndControls();
    applySavedUi();
    document.getElementById('themeToggle')?.addEventListener('click', toggleTheme);
    document.getElementById('presentationToggle')?.addEventListener('click', togglePresentation);
    const today=todayISO();
    try { await loadStaticArchive(); } catch (error) { console.warn('Static archive could not be loaded:',error.message); }
    document.getElementById('loginForm').addEventListener('submit',async e=>{
      e.preventDefault();const error=document.getElementById('loginError');error.classList.add('hidden');
      try{const result=await api('auth-login',{method:'POST',body:JSON.stringify({username:document.getElementById('loginUser').value.trim(),pin:document.getElementById('loginPin').value})});document.getElementById('loginPin').value='';await setAuthenticated(result.username);}
      catch(err){error.textContent=err.message;error.classList.remove('hidden');}
    });
    document.getElementById('adminLoginButton').addEventListener('click',()=>{document.getElementById('loginError').classList.add('hidden');showModal('loginModal');});
    document.getElementById('logoutButton').addEventListener('click',async()=>{try{await api('auth-logout',{method:'POST',body:'{}'});}catch(_){}loggedIn=false;currentUser='';document.getElementById('adminQuickActions')?.classList.add('hidden');document.getElementById('adminLoginButton').classList.remove('hidden');['dailyEntryButton','targetButton','pinButton','logoutButton','sessionBadge'].forEach(id=>document.getElementById(id).classList.add('hidden'));try{await loadRange();}catch(e){renderPublicUnavailable();}});
    document.getElementById('applyRange').addEventListener('click',async()=>{try{await loadRange();showToast('Daily report range updated.');}catch(e){showToast(e.message);}});
    document.getElementById('btnRefresh').onclick=async()=>{try{await loadRange();showToast('Latest public daily report loaded.');}catch(e){renderPublicUnavailable();}};
    document.getElementById('dailyEntryButton').addEventListener('click',openDailyEntry);
    document.getElementById('targetButton').addEventListener('click',()=>{if(!requireLogin())return;document.getElementById('targetBody').innerHTML=GP_NAMES.map(gp=>`<label class="flex items-center justify-between gap-2 rounded border p-2 text-xs font-bold">${gp}<input type="number" min="0" max="100000" step="1" data-target-gp="${gp}" value="${safeNum(targets[gp]??500)}" class="w-28 rounded border px-2 py-1 text-right"></label>`).join('');showModal('targetModal');});
    document.getElementById('saveTargets').addEventListener('click',async()=>{try{const next=Object.fromEntries(GP_NAMES.map(gp=>[gp,safeNum(document.querySelector(`[data-target-gp="${gp}"]`).value)]));await api('targets',{method:'PUT',body:JSON.stringify({targets:next})});targets=next;await loadRange();closeModal('targetModal');showToast('Daily PD targets updated.');}catch(e){showToast(e.message);}});
    document.getElementById('pinButton').addEventListener('click',()=>{document.getElementById('pinError').classList.add('hidden');showModal('pinModal');});
    document.getElementById('pinForm').addEventListener('submit',async e=>{e.preventDefault();const oldPin=document.getElementById('oldPin').value,newPin=document.getElementById('newPin').value;const p=document.getElementById('pinError');p.classList.add('hidden');if(newPin!==document.getElementById('confirmPin').value){p.textContent='New PIN confirmation does not match.';p.classList.remove('hidden');return;}try{await api('auth-change-pin',{method:'POST',body:JSON.stringify({oldPin,newPin})});closeModal('pinModal');e.target.reset();showToast('PIN changed. Sign in with your new PIN next time.');}catch(err){p.textContent=err.message;p.classList.remove('hidden');}});
    document.getElementById('templateDownload').addEventListener('click',downloadTemplate);
    document.getElementById('excelFile').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;const status=document.getElementById('importMessage');try{const rows=await importWorkbook(file);const imported=String(window.__importedReportDate||'').match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);if(imported){const year=imported[3].length===2?`20${imported[3]}`:imported[3];const date=`${year}-${imported[2].padStart(2,'0')}-${imported[1].padStart(2,'0')}`;if(date>=START_DATE&&date<=todayISO())document.getElementById('entryDate').value=date;}drawEntryRows(rows);status.textContent='Imported recognized GP rows and NMMS details. Review before saving.';}catch(err){status.textContent=err.message;}e.target.value='';});
    document.getElementById('saveDaily').addEventListener('click',async()=>{try{const date=document.getElementById('entryDate').value;if(!date)throw new Error('Select a report date.');await saveReport(date,readEntryRows());closeModal('dailyEntryModal');showToast('Daily report saved securely.');}catch(e){showToast(e.message);}});
    document.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>closeModal(btn.dataset.close)));
    document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('#dailyEntryModal,#targetModal,#pinModal,#offlineModal').forEach(el=>closeModal(el.id));});
    document.getElementById('rangeStart').max=today < ARCHIVE_START_DATE ? ARCHIVE_START_DATE : today;
    document.getElementById('rangeEnd').max=today < ARCHIVE_START_DATE ? ARCHIVE_START_DATE : today;
    document.getElementById('closeLoginModal').addEventListener('click',()=>closeModal('loginModal'));
    document.getElementById('loginModal').addEventListener('click',e=>{if(e.target.id==='loginModal')closeModal('loginModal');});
    try {
      const session=await api('auth-session');
      if(session.authenticated) await setAuthenticated(session.username);
      else await loadRange();
    } catch (_) { loggedIn=false; await loadRange(); }
  }
  init().catch(err=>{const p=document.getElementById('loginError');if(p){p.textContent=err.message;p.classList.remove('hidden');}});
})();
