(() => {
  'use strict';
  let latestReport = null;
  const status = document.getElementById('status');
  const preview = document.getElementById('preview');
  const collectButton = document.getElementById('collect');
  const downloadButton = document.getElementById('download');

  const setStatus = (message, type = '') => { status.textContent = message; status.className = type; };
  const fileDate = report => String(report.reportDate || new Date().toISOString().slice(0, 10)).replace(/[/: ]/g, '-');

  collectButton.addEventListener('click', async () => {
    collectButton.disabled = true;
    setStatus('Reading the current MIS table…');
    preview.textContent = '';
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !/^https:\/\/vbgramgrep\.dord\.gov\.in\/vbgramg\//i.test(tab.url || '')) throw new Error('Open an official vbgramgrep.dord.gov.in report page first.');
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'collect-current-report' });
      if (!response?.ok) throw new Error(response?.error || 'Could not collect the report.');
      latestReport = response.report;
      preview.textContent = latestReport.rows.map(row => `${row.gp}: works ${row.works} · muster rolls ${row.musterRolls} · persondays ${row.persondays} · links ${row.musterRollLinks.length}`).join('\n');
      downloadButton.disabled = false;
      setStatus(`Collected ${latestReport.rows.length} GP rows · ${latestReport.reportDate || 'date not detected'}.`, 'ok');
    } catch (error) {
      latestReport = null;
      downloadButton.disabled = true;
      setStatus(error.message, 'error');
    } finally { collectButton.disabled = false; }
  });

  downloadButton.addEventListener('click', () => {
    if (!latestReport) return;
    const blob = new Blob([JSON.stringify(latestReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `gazole-nmms-${fileDate(latestReport)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
