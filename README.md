# Gazole Development Block — VB-G RAM G BDO Command Center

Automated daily monitoring dashboard for **Gazole Development Block, Malda District, West Bengal** under **VB-G RAM G** (`FY 2026-2027`).

## Repository Structure

```text
gazole-vbgramg-dashboard/
├── index.html                           # Live BDO Monitoring Dashboard (reads ./data/*.json)
├── vercel.json                          # Zero-cache headers so Vercel reflects daily sync instantly
├── requirements.txt                     # Python scraper dependencies
├── data/
│   ├── gazole_data.json                 # All 17 historical dates + daily auto-synced snapshots
│   ├── portal_sources.json              # All 6 vbgramgrep.dord.gov.in URLs & GP aliases
│   └── pending_schemes.json             # Sanction-to-Start (AS/TS) delay register
├── scripts/
│   ├── fetch_portal.py                  # Auto-fetcher (requests + Playwright Chromium fallback)
│   └── import_excel.py                  # Offline Excel merger for Joint BDO Sir Report (.xlsx)
└── .github/
    └── workflows/
        └── daily-sync.yml               # Automated Cron: 11:30 AM & 5:30 PM IST + Manual Run
```

---

## Step-by-Step Deployment Guide (5 Minutes)

### Step 1: Upload to GitHub
1. Create a new repository on GitHub (e.g., `gazole-vbgramg-dashboard`).
2. Unzip this package and upload all files & folders (make sure the hidden `.github/workflows/daily-sync.yml` folder is included — using **Git CLI** or **GitHub Desktop** is recommended so `.github` is preserved).
3. In GitHub repo settings: go to **Settings → Actions → General → Workflow permissions** → select **Read and write permissions** → click **Save**.

### Step 2: Deploy on Vercel (Free)
1. Go to [vercel.com](https://vercel.com) → **Add New Project** → import your GitHub repository `gazole-vbgramg-dashboard`.
2. Framework Preset: **Other** (no build command needed; static HTML + JSON).
3. Click **Deploy**. Within 30 seconds you will get your live URL (e.g., `https://gazole-vbgramg-dashboard.vercel.app`).
4. Every time GitHub Actions updates `data/gazole_data.json` (or you edit `index.html`), Vercel auto-deploys in ~20 seconds.

### Step 3: Embed in Google Sites (Full Page)
1. Open your Google Site → right sidebar **Pages** → hover over **`+`** → click **Full page embed**.
2. Name it `VB-G RAM G Command Center`.
3. Click **Add embed → By URL** → paste your Vercel live URL → click **Insert** → **Publish**.

---

## Running & Customizing Daily Automation

* **Automatic Schedule:** Runs daily at **11:30 AM IST** (NMMS check) and **5:30 PM IST** (Final Daily Report).
* **Manual On-Demand Sync:** Go to GitHub repo → **Actions** tab → **Daily VB-G RAM G Portal Sync** → click **Run workflow**.
* **Updating Portal Links:** If any `?payload=` URL expires, just paste the fresh link in `data/portal_sources.json` and commit — no Python code change needed.
* **Updating Offline SECURE / SAAP Excel:** Run locally:
  ```bash
  python scripts/import_excel.py "Joint BDO Sir Report 03.12.2026.xlsx"
  git add data/gazole_data.json && git commit -m "Update offline SECURE/SAAP" && git push
  ```
