/* Strict, client-side parser for the Gazole MIS collector combined JSON. */
(function (root) {
  'use strict';

  const GP_NAMES = ['ALAL','BABUPUR','BAIRGACHHI-I','BAIRGACHHI-II','CHAKNAGAR','DEOTALA','GAZOLE-I','GAZOLE-II','KARKACH','MAJHRA','PANDUA','RANIGANJ-I','RANIGANJ-II','SAHAJADPUR','SALAIDANGA'];
  const GP_LOOKUP = new Map(GP_NAMES.map(name => [name.replace(/[^A-Z0-9]/g, ''), name]));
  const SOURCE_LABELS = {
    nmms_attendance: 'NMMS Daily Attendance',
    daily_running_works: 'Daily Running Works with Category',
    all_pd_achieved: 'ALL PD Achieve till today',
    pba_pd_achieved: 'PBA PD Achieve till today',
    daily_worker_pba: 'Daily Worker and PBA Worker',
    all_ongoing_works: 'All Ongoing Works'
  };
  const FIELD_LABELS = {
    todayAch: 'PD today', pdAchieved: 'Cumulative PD', pdPBA: 'PD from PBA',
    pbaRunning: 'PBA running', demand: 'PD demand', nmms: 'NMMS attendance', nmmsWorks: 'NMMS works', nmmsMusterRolls: 'Muster rolls',
    astsPending: 'AS/TS pending', astsEstPD: 'AS/TS estimated PD', securePending: 'SECURE pending', secureEstPD: 'SECURE estimated PD',
    saapCount: 'Sent for SAAP', saapEstPD: 'SAAP estimated PD'
  };
  const NON_METRIC_KEYS = new Set(['gp','panchayat','gram panchayat','gram panchayat name','sno','s no','s.no','serial no','sl no','links','musterrolllinks','sourceurl','reportdate','collectedat']);

  function canonicalGP(value) {
    const key = String(value == null ? '' : value).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return GP_LOOKUP.get(key) || null;
  }

  function numeric(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 && value <= 1e9 ? Math.floor(value) : null;
    if (typeof value !== 'string') return null;
    const text = value.trim().replace(/,/g, '');
    if (!text || !/^\d+(?:\.\d+)?$/.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) && number >= 0 && number <= 1e9 ? Math.floor(number) : null;
  }

  function normalizeDate(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    let match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      const date = new Date(`${text}T00:00:00Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === text ? text : null;
    }
    match = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (!match) return null;
    const iso = `${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === iso ? iso : null;
  }

  function isGenericHeader(label) { return /^column_\d+$/i.test(String(label || '').trim()); }
  function isIdentityHeader(label) { return NON_METRIC_KEYS.has(String(label || '').trim().toLowerCase().replace(/[.]/g, '')); }

  function parse(input) {
    const payload = typeof input === 'string' ? JSON.parse(input) : input;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.schemaVersion !== 1) {
      throw new Error('This is not a supported Gazole MIS collector JSON (schemaVersion 1).');
    }
    let rows = payload.rows;
    let sourceSummary = payload.sourceSummary;
    if (!Array.isArray(rows)) throw new Error('The JSON is missing its rows section.');
    if (!Array.isArray(sourceSummary)) {
      if (String(payload.source || '').trim().toLowerCase() !== 'nmms daily attendance') {
        throw new Error('The JSON is missing its recognized source summary.');
      }
      sourceSummary = [{ key: 'nmms_attendance', status: 'ok' }];
      rows = rows.map(row => ({
        gp: row?.gp,
        sources: {
          nmms_attendance: {
            columns: {
              'No. of Works': row?.works,
              'No. of Muster Rolls': row?.musterRolls,
              'Persondays Generated': row?.persondays
            }
          }
        }
      }));
    }

    const byGP = new Map();
    const invalidGPs = [];
    for (const inputRow of rows) {
      const gp = canonicalGP(inputRow && inputRow.gp);
      if (!gp) { invalidGPs.push(String(inputRow && inputRow.gp || '(blank)')); continue; }
      if (byGP.has(gp)) throw new Error(`Duplicate GP row found: ${gp}.`);
      byGP.set(gp, inputRow);
    }
    const missingGPs = GP_NAMES.filter(gp => !byGP.has(gp));
    if (invalidGPs.length || missingGPs.length || byGP.size !== GP_NAMES.length) {
      const parts = [];
      if (missingGPs.length) parts.push(`missing ${missingGPs.join(', ')}`);
      if (invalidGPs.length) parts.push(`unrecognized GP name(s): ${invalidGPs.slice(0,5).join(', ')}`);
      throw new Error(`Import stopped: expected exactly one row for each of the 15 Gazole GPs (${parts.join('; ')}).`);
    }

    const statusBySource = new Map();
    for (const entry of sourceSummary) {
      if (!entry || typeof entry.key !== 'string') continue;
      if (!(entry.key in SOURCE_LABELS)) continue;
      if (statusBySource.has(entry.key)) throw new Error(`Duplicate source status found for ${SOURCE_LABELS[entry.key]}.`);
      statusBySource.set(entry.key, {
        key: entry.key,
        label: SOURCE_LABELS[entry.key],
        status: entry.status === 'ok' ? 'ok' : 'failed',
        error: typeof entry.error === 'string' ? entry.error.slice(0,240) : ''
      });
    }
    if (!statusBySource.size) throw new Error('No recognized collector sources were found in sourceSummary.');
    for (const [key, label] of Object.entries(SOURCE_LABELS)) {
      if (!statusBySource.has(key)) statusBySource.set(key, { key, label, status: 'failed', error: 'No status was included in the collector summary.' });
    }

    const metricMap = new Map();
    for (const source of statusBySource.values()) {
      if (source.status !== 'ok') continue;
      for (const gp of GP_NAMES) {
        const row = byGP.get(gp);
        const sourceData = row && row.sources && row.sources[source.key];
        if (!sourceData || typeof sourceData !== 'object' || Array.isArray(sourceData)) continue;
        const values = sourceData.columns && typeof sourceData.columns === 'object' && !Array.isArray(sourceData.columns)
          ? sourceData.columns
          : sourceData;
        for (const [rawLabel, rawValue] of Object.entries(values)) {
          if (isIdentityHeader(rawLabel) || rawLabel === 'musterRollLinks' || rawLabel === 'links' || rawLabel === 'sourceUrl' || rawLabel === 'reportDate' || rawLabel === 'collectedAt') continue;
          const value = numeric(rawValue);
          if (value === null) continue;
          const label = String(rawLabel).trim();
          if (!label) continue;
          const id = `${source.key}::${label}`;
          if (!metricMap.has(id)) metricMap.set(id, {
            id, sourceKey: source.key, sourceLabel: source.label, metricKey: label,
            label, generic: isGenericHeader(label), values: Object.fromEntries(GP_NAMES.map(name => [name, null]))
          });
          metricMap.get(id).values[gp] = value;
        }
      }
    }

    const metrics = [...metricMap.values()].map(metric => ({
      ...metric,
      coverage: GP_NAMES.filter(gp => metric.values[gp] !== null).length,
      sample: metric.values.ALAL
    })).sort((a,b) => SOURCE_LABELS[a.sourceKey].localeCompare(SOURCE_LABELS[b.sourceKey]) || a.label.localeCompare(b.label));
    const sourceStatuses = [...statusBySource.values()];
    const sourceCoverage = Object.fromEntries(sourceStatuses.map(source => [source.key,
      source.status === 'ok' ? GP_NAMES.filter(gp => {
        const data = byGP.get(gp)?.sources?.[source.key];
        return data && typeof data === 'object' && !Array.isArray(data);
      }).length : 0
    ]));
    return {
      schemaVersion: 1,
      collectedAt: typeof payload.collectedAt === 'string' && Number.isFinite(Date.parse(payload.collectedAt)) ? payload.collectedAt : null,
      reportDate: normalizeDate(payload.reportDate),
      sourceStatuses,
      sourceCoverage,
      metrics,
      genericCount: metrics.filter(metric => metric.generic).length,
      gpNames: GP_NAMES.slice(),
      fieldLabels: { ...FIELD_LABELS }
    };
  }

  const api = { parse, canonicalGP, numeric, normalizeDate, isGenericHeader, sourceLabels: { ...SOURCE_LABELS }, fieldLabels: { ...FIELD_LABELS } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GazoleMISImporter = api;
})(typeof window !== 'undefined' ? window : globalThis);
