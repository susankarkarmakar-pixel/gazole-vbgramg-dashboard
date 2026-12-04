# Official MIS access findings

- Dashboard repository: https://github.com/susankarkarmakar-pixel/gazole-vbgramg-dashboard
- Official portal homepage: https://vbgramg.dord.gov.in/vbgramg/home.aspx
- Official homepage exposes MIS Report and View Attendance Report links in its Statistics section.
- Existing dashboard source links are stored in `data/portal_sources.json` and use encrypted `payload` URLs on `vbgramgrep.dord.gov.in`.
- Direct HTTP probes from the sandbox to the existing `vbgramgrep.dord.gov.in` report URLs returned HTTP 401 Unauthorized for all six configured sources.
- Direct HTTP probes to canonical `vbgramg.dord.gov.in` report endpoints also returned HTTP 401 Unauthorized.
- `functions.fetch` could extract the official homepage, but could not extract the report pages. Sandbox browser navigation to the homepage also returned `{"code":"401","message":"Unauthorized"}`.
- Current app flow in `app.js`: `loadRange()` calls `/api/reports` and asynchronously calls `/api/portal-sources`. The new endpoint validates the checked-in official manifest and reports connectivity/authentication status for each source; it does not return report contents or attempt to bypass portal access controls.
- Current README explicitly says the six links are references only and the dashboard does not automatically sign in to, scrape, or synchronize the government portal.
- Safe implementation requires an approved API, authorized portal session/token, or official export-file ingestion. Do not bypass encrypted payloads or portal access controls.
