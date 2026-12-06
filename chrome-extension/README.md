# Gazole MIS NMMS Collector

This Manifest V3 extension reads the currently visible GP-wise table from an official `vbgramgrep.dord.gov.in/vbgramg/` page while the user is already signed in through Chrome. It collects the GP name, No. of Works, No. of Muster Rolls, Persondays Generated, and any muster-roll links present in the row. It does not decode payloads, bypass authentication, or submit changes to the government portal.

## Install in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose this `chrome-extension` folder.
5. Open the official NMMS Daily Attendance report in the same Chrome profile and confirm the visible table contains all 15 Gazole GP rows. A partial table is intentionally rejected by the dashboard.
6. Open the extension, click **Collect current table**, then **Download JSON**.

## Import into the dashboard

Sign in to the dashboard, choose **Enter Daily Data**, select the report date, and use **Upload MIS collector JSON**. Review and manually map each labeled metric before applying it; the dashboard does not assume that persondays or works correspond to a dashboard field. Confirm the report date, inspect all 15 GP values, then save separately. Raw JSON and muster-roll links are not uploaded to the dashboard API or stored as report data.

## Limits

The extension collects the links visible in the current table. It does not automatically open every muster-roll detail page yet. That can be added after the exact detail-page table structure is confirmed in the authorized browser session.
