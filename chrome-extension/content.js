(() => {
  'use strict';

  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const number = value => {
    const match = clean(value).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : 0;
  };
  const absolute = href => {
    try { return new URL(href, location.href).href; } catch (_) { return ''; }
  };
  const headerIndex = (headers, patterns) => headers.findIndex(header => patterns.some(pattern => pattern.test(header)));

  function reportDate() {
    const selected = document.querySelector('select option:checked')?.textContent || document.querySelector('input[type="date"]')?.value || '';
    const match = clean(selected).match(/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/);
    return match ? match[0].replaceAll('-', '/') : clean(selected);
  }

  function collect() {
    const candidates = [...document.querySelectorAll('table')].map(table => {
      const rows = [...table.querySelectorAll('tr')];
      const headerRow = rows.find(row => {
        const text = clean(row.innerText).toLowerCase();
        return /panchayat/.test(text) && /persondays?/.test(text) && /muster/.test(text);
      });
      if (!headerRow) return null;
      const headers = [...headerRow.children].map(cell => clean(cell.innerText).toLowerCase());
      const gpIndex = headerIndex(headers, [/panchayat/]);
      const worksIndex = headerIndex(headers, [/no\.?\s*of\s*works/, /works/]);
      const rollsIndex = headerIndex(headers, [/muster/]);
      const persondaysIndex = headerIndex(headers, [/persondays?/, /person\s*days?/]);
      if (gpIndex < 0 || persondaysIndex < 0) return null;
      const dataRows = rows.slice(rows.indexOf(headerRow) + 1).map(row => {
        const cells = [...row.children];
        const gp = clean(cells[gpIndex]?.innerText);
        if (!gp || /^total$/i.test(gp) || !/[A-Z]/i.test(gp)) return null;
        const musterRollLinks = rollsIndex >= 0 ? [...cells[rollsIndex].querySelectorAll('a[href]')].map(a => absolute(a.getAttribute('href'))).filter(Boolean) : [];
        return {
          gp,
          works: worksIndex >= 0 ? number(cells[worksIndex]?.innerText) : 0,
          musterRolls: rollsIndex >= 0 ? number(cells[rollsIndex]?.innerText) : musterRollLinks.length,
          persondays: number(cells[persondaysIndex]?.innerText),
          musterRollLinks
        };
      }).filter(Boolean);
      return { rows: dataRows, headers };
    }).filter(Boolean).sort((a, b) => b.rows.length - a.rows.length)[0];

    if (!candidates || !candidates.rows.length) throw new Error('No GP-wise NMMS table was found. Open the report page and try again.');
    return {
      schemaVersion: 1,
      source: 'NMMS Daily Attendance',
      sourceUrl: location.href,
      collectedAt: new Date().toISOString(),
      reportDate: reportDate(),
      rows: candidates.rows
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type !== 'collect-current-report') return false;
    try { sendResponse({ ok: true, report: collect() }); }
    catch (error) { sendResponse({ ok: false, error: error.message }); }
    return true;
  });
})();
