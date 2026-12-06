# Gazole Development Block — VB-G RAM G BDO Command Center

Daily monitoring dashboard for Gazole Development Block, Malda, West Bengal. New report entry is configured to begin **05 December 2026**. A separate, read-only archive of historical snapshots from **07 November through 02 December 2026** has been restored from the original public repository history.

## What this version does

- Keeps the dashboard and saved daily reports publicly viewable, with a selectable date range beginning 07.11.2026. Archived snapshots remain read-only; new server reports may be entered from 05.12.2026 onward. The selected end date is used for the daily GP matrix; Excel export includes the selected day and every saved day in the chosen range.
- Restores 17 historical daily snapshots, six official MIS source links, and a 57-scheme pending snapshot as on 02.12.2026. The live server reports overlay the archive for matching dates when storage is configured; the archive still displays if the API/storage is unavailable.
- Shows an **Admin Login** option in the top-right corner. Only the authenticated admin can enter/import reports, change per-GP targets, or update the PIN; public visitors can view, print, and export reports.
- Starts every GP with a **500 PD/day** target. The signed-in user can change targets by GP in the dashboard.
- Supports direct daily data entry and `.xlsx`, `.xls`, or `.csv` import. A separate reviewed JSON import flow accepts the Gazole Chrome MIS collector output; generic spreadsheet import cannot bypass its review gates. Download the dashboard's Excel template to see the supported columns.
- Includes a Manifest V3 Chrome Extension in `chrome-extension/` for collecting the visible official NMMS table from an authorized Chrome session. The extension exports GP-wise works, muster rolls, persondays, and visible muster-roll links as JSON; review and map the daily file in the dashboard before applying figures.
- Stores PIN hashes, sessions, targets, and reports in Vercel KV/Upstash Redis or a private Vercel Blob store—not in the GitHub repository. PINs are hashed with PBKDF2, login attempts are rate-limited, and the session cookie is HttpOnly, Secure, SameSite=Strict.

The six restored source links open the official VB-G RAM G MIS portal at `vbgramgrep.dord.gov.in`. The MIS Sources tab checks each configured official URL server-side and labels it as reachable, login-required, unavailable, or timed out. This is a connectivity/manifest check only: the dashboard does **not** automatically sign in to, bypass encrypted payloads, scrape, or synchronize protected government reports. Authorized staff must collect the daily MIS JSON in an approved session and upload it after signing in, or enter figures manually/upload an official spreadsheet.

Historical data and references are stored in `data/archive_report.json`, `data/portal_sources.json`, and `data/pending_schemes.json`. These are static, read-only repository files recovered from original commit `46ee07e`; they do not contain the admin PIN. Live report edits remain in KV/Upstash and are not committed to GitHub.

## Deploy on Vercel

1. Import this repository into Vercel and deploy it as a static/Other project. There is no build command; Vercel serves `index.html`, `app.js`, and the serverless route in `api/[...path].js`.
2. Create a Vercel KV database (or an Upstash Redis database connected to the Vercel project), or connect a private Vercel Blob store. The API reads KV/Upstash REST variables when present; otherwise it uses the private Blob store's `BLOB_READ_WRITE_TOKEN`.
3. In **Vercel → Project → Settings → Environment Variables**, add:
   - `APP_INITIAL_PIN`: the initial six-digit login PIN. Add it only to Vercel's protected environment-variable store; do not put it in GitHub, `index.html`, or `app.js`.
   - `SESSION_SECRET`: a randomly generated secret of at least 32 characters. Generate one locally with `openssl rand -base64 48`, then add the output as a Vercel environment variable.
   - The KV/Upstash URL and token if the KV integration did not add them automatically, or `BLOB_READ_WRITE_TOKEN` supplied by a connected private Blob store.
4. Redeploy after setting variables. Open the HTTPS deployment and sign in with username `BDO.Gazole.Maldah` and the initial PIN supplied through the protected Vercel variable. Change the PIN immediately through **Change PIN**.
5. After the first successful login has initialized the server-side PIN hash, remove `APP_INITIAL_PIN` from Vercel Environment Variables and redeploy. Thereafter the stored PBKDF2 hash is the only PIN verifier.
6. Back up the KV/Upstash database or private Blob store using that provider's backup/export facility. Reports are not written back to GitHub.

Open the deployed site directly in a browser to view reports. Select **Admin Login** in the top-right corner to sign in for updates. Some third-party iframe/embedded browsers block secure session cookies, even when the deployment itself uses HTTPS.

## Automated CI/CD with GitHub Actions

The repository includes `.github/workflows/ci-cd.yml`. Every pull request targeting `main` runs JavaScript, JSON, asset, and configuration validation. Pull requests from the same repository also receive a Vercel preview deployment. Every push to `main`, plus manual `workflow_dispatch` runs, builds and deploys the production artifact to Vercel.

Create these three **GitHub Actions secrets** under **Settings → Secrets and variables → Actions**:

- `VERCEL_TOKEN`: a Vercel personal or team token with access to the project.
- `VERCEL_ORG_ID`: the Vercel account or team ID from the project settings.
- `VERCEL_PROJECT_ID`: the Vercel project ID from the project settings.

The workflow uses Vercel's prebuilt deployment flow and does not copy `.env` values into GitHub. Keep `APP_INITIAL_PIN`, `SESSION_SECRET`, `BLOB_READ_WRITE_TOKEN`, and KV/Upstash credentials configured only in the Vercel project Environment Variables. If GitHub Environments are enabled, configure `preview` and `production` protection rules to require approval before deployments.

`.env.example` lists the variable names only. A local `.env` is ignored by Git, but for live deployment use Vercel's environment-variable settings.

## Daily use

1. Select a start and end date in the dashboard date-range controls. Public viewing starts at 07.11.2026. New report entries start at 05.12.2026, and future-dated reports cannot be saved.
2. Choose **Enter Daily Data**. Enter figures directly, or download/fill the Excel template and import it. Review every imported row before saving.
3. To use the Chrome collector, choose **Upload MIS collector JSON** and select its daily `.json` file. The browser checks schema version and requires exactly one recognized row for each of the 15 GPs, then shows each source's success/failure status, collection time, metric labels, and coverage. Select the report date yourself and confirm it; if the file contains a report date, it must match the selected date.
4. Map only numeric, human-readable source metrics whose meanings have been checked against the official MIS report. Mapping starts at **Do not import**; metrics with generic `column_N` headers cannot be mapped. The dashboard does not guess that a source metric means PD, attendance, or a work count. Review the 15-GP mapped-value preview, confirm the mappings, apply them to the entry table, inspect the resulting rows, and then click **Save daily report**. The JSON file alone never saves a report.
5. Values missing for a mapped metric remain unavailable (`—`) on a new report; failed sources are not treated as zero. When updating an existing date, values not supplied by the current upload are preserved. Available totals identify their GP coverage, and the dashboard displays collector time, confirmed mappings, and failed sources as provenance. Raw JSON, portal URLs, and collector links are not sent to the report API or stored as report data. Optional mapping preferences are kept only in that browser's local storage.
6. Use **GP Targets** to update one or more per-GP daily targets. The default is 500 per GP per day.
7. Use **Export Excel (.xlsx)** to export a selected-day sheet and a range sheet. Print/PDF and WhatsApp brief use the selected reporting day.
8. **SECURE / SAAP Details** edits the SECURE, AS/TS, and SAAP figures for the displayed day. All edits require an authenticated session.

## Spreadsheet columns

The first worksheet should contain a GP column (`Gram Panchayat` or `GP`) and any supported fields: `PD today`, `Cumulative PD`, `PD from PBA`, `PBA running`, `PD demand`, `NMMS attendance`, `NMMS works`, `Muster rolls`, `AS/TS pending`, `AS/TS estimated PD`, `SECURE pending`, `SECURE estimated PD`, `Sent for SAAP`, and `SAAP estimated PD`. Unrecognized GP names are skipped; all 15 GP rows must be reviewed and saved as one daily report.

## Repository and secret hygiene

- Never commit a PIN, password, Redis/KV token, session secret, `.env` file, or exported private report data.
- If any real PIN or token is ever committed, remove it from the repository history as appropriate and rotate it immediately; deleting the latest file alone does not invalidate exposed credentials.
- The six-digit PIN is a low-entropy credential. Use the Vercel rate-limited login, change the initial PIN immediately, and do not reuse a personal banking or email PIN.
- Do not rely on a static-only deployment for login protection. The API and a linked persistent KV/Upstash store or private Vercel Blob store are required for authenticated saving and retrieval.
