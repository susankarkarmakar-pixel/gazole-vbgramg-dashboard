const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const pbkdf2 = promisify(crypto.pbkdf2);
const { get, put } = require('@vercel/blob');

const USERNAME = 'BDO.Gazole.Maldah';
const START_DATE = '2026-12-05';
const ARCHIVE_START_DATE = '2026-11-07';
const GP_NAMES = ['ALAL','BABUPUR','BAIRGACHHI-I','BAIRGACHHI-II','CHAKNAGAR','DEOTALA','GAZOLE-I','GAZOLE-II','KARKACH','MAJHRA','PANDUA','RANIGANJ-I','RANIGANJ-II','SAHAJADPUR','SALAIDANGA'];
const REPORT_FIELDS = ['todayAch','pdAchieved','pdPBA','schemesNonPBA','pbaRunning','demand','nmms','nmmsWorks','nmmsMusterRolls','projPD','pbaApproved','pbaOngoing','allOngoing','earthOngoing','earthEstPD','astsPending','astsEstPD','securePending','secureEstPD','saapCount','saapEstPD'];
const MIS_SOURCE_KEYS = new Set(['nmms_attendance','daily_running_works','all_pd_achieved','pba_pd_achieved','daily_worker_pba','all_ongoing_works']);
const PBKDF2_ITERATIONS = 310000;

function json(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(value));
}
function config() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if ((!url || !token) && !process.env.BLOB_READ_WRITE_TOKEN) {
    const error = new Error('Server setup is incomplete. Configure a private Vercel Blob store or KV/Upstash REST and SESSION_SECRET (32+ characters). APP_INITIAL_PIN is needed only for the first login.');
    error.status = 503;
    throw error;
  }
  if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    const error = new Error('Server setup is incomplete. Configure SESSION_SECRET (32+ characters). APP_INITIAL_PIN is needed only for the first login.');
    error.status = 503;
    throw error;
  }
  return { url: url ? url.replace(/\/$/, '') : '', token: token || '' };
}
const BLOB_STATE_PATH = 'gazole/private/state.json';
async function blobState() {
  let result;
  try { result = await get(BLOB_STATE_PATH, { access: 'private' }); } catch (error) {
    if (error?.name !== 'BlobNotFoundError') throw error;
    return {};
  }
  if (!result || result.statusCode !== 200) return {};
  return JSON.parse(await new Response(result.stream).text());
}
async function saveBlobState(state) {
  await put(BLOB_STATE_PATH, JSON.stringify(state), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
}
async function redis(command, ...args) {
  const c = config();
  if (!c.url) {
    const state = await blobState();
    const key = String(args[0] || '');
    if (command === 'GET') return state[key] ?? null;
    if (command === 'SET') {
      state[key] = args[1];
      await saveBlobState(state);
      return 'OK';
    }
    if (command === 'DEL') {
      const existed = Object.prototype.hasOwnProperty.call(state, key);
      delete state[key];
      await saveBlobState(state);
      return existed ? 1 : 0;
    }
    if (command === 'INCR') {
      state[key] = Number(state[key] || 0) + 1;
      await saveBlobState(state);
      return state[key];
    }
    if (command === 'EXPIRE') return 1;
    throw new Error('Unsupported persistent data store command.');
  }
  const response = await fetch(c.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([command, ...args])
  });
  if (!response.ok) throw new Error('Persistent data store request failed.');
  const data = await response.json();
  if (data.error) throw new Error('Persistent data store request failed.');
  return data.result;
}
function safeEqual(a, b) {
  const left = Buffer.from(String(a)); const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}
function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
function makeSession() {
  const secret = process.env.SESSION_SECRET;
  const payload = Buffer.from(JSON.stringify({ sub: USERNAME, exp: Date.now() + 12 * 60 * 60 * 1000, nonce: crypto.randomBytes(16).toString('hex') })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}
function verifySession(req) {
  try {
    const token = getCookie(req, 'gazole_session');
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return false;
    const expected = crypto.createHmac('sha256', process.env.SESSION_SECRET).update(payload).digest('base64url');
    if (!safeEqual(signature, expected)) return false;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded.sub === USERNAME && Number(decoded.exp) > Date.now();
  } catch (_) { return false; }
}
function setSessionCookie(res, value) {
  res.setHeader('Set-Cookie', `gazole_session=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'gazole_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
}
function checkSameOrigin(req) {
  const origin = req.headers.origin;
  if (origin) {
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    return origin === `${proto}://${host}`;
  }
  return !req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin';
}
function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  return {};
}
function validPin(pin) { return typeof pin === 'string' && /^\d{6}$/.test(pin); }
async function createPinHash(pin) {
  const salt = crypto.randomBytes(16).toString('base64url');
  const derived = await pbkdf2(pin, salt, PBKDF2_ITERATIONS, 32, 'sha256');
  return JSON.stringify({ salt, hash: derived.toString('base64url'), iterations: PBKDF2_ITERATIONS });
}
async function verifyPin(pin, stored) {
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      const derived = await pbkdf2(pin, parsed.salt, parsed.iterations, 32, 'sha256');
      return safeEqual(derived.toString('base64url'), parsed.hash);
    } catch (_) { return false; }
  }
  const initial = process.env.APP_INITIAL_PIN || '';
  return validPin(initial) && safeEqual(pin, initial);
}
async function rateLimit(req, bucket) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 80);
  const key = `gazole:ratelimit:${bucket}:${crypto.createHash('sha256').update(ip).digest('hex')}`;
  const count = Number(await redis('INCR', key));
  if (count === 1) await redis('EXPIRE', key, '900');
  return count;
}
function isoTodayIndia() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === date;
}
function validateProvenance(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.kind !== 'mis-collector-json-v1') return null;
  const collectedAt = input.collectedAt == null ? null : (typeof input.collectedAt === 'string' && input.collectedAt.length <= 64 && Number.isFinite(Date.parse(input.collectedAt)) ? input.collectedAt : undefined);
  if (collectedAt === undefined) return null;
  const cleanKeys = value => {
    if (!Array.isArray(value) || value.length > MIS_SOURCE_KEYS.size) return null;
    const keys = [...new Set(value)];
    return keys.length === value.length && keys.every(key => MIS_SOURCE_KEYS.has(key)) ? keys : null;
  };
  const sources = cleanKeys(input.sources), failedSources = cleanKeys(input.failedSources);
  if (!sources || !failedSources || sources.some(key => failedSources.includes(key))) return null;
  if (!input.fields || typeof input.fields !== 'object' || Array.isArray(input.fields)) return null;
  const fields = {};
  for (const [field, detail] of Object.entries(input.fields)) {
    if (!REPORT_FIELDS.includes(field) || !detail || typeof detail !== 'object' || Array.isArray(detail) || !MIS_SOURCE_KEYS.has(detail.source)) return null;
    const fieldCollectedAt=detail.collectedAt==null?null:(typeof detail.collectedAt==='string'&&detail.collectedAt.length<=64&&Number.isFinite(Date.parse(detail.collectedAt))?detail.collectedAt:undefined);
    if(fieldCollectedAt===undefined||typeof detail.metric !== 'string' || detail.metric.length < 1 || detail.metric.length > 120 || /https?:\/\//i.test(detail.metric)) return null;
    if (typeof detail.label !== 'string' || detail.label.length < 1 || detail.label.length > 120 || /https?:\/\//i.test(detail.label)) return null;
    fields[field] = { source: detail.source, metric: detail.metric, label: detail.label, collectedAt:fieldCollectedAt };
  }
  return { kind: 'mis-collector-json-v1', collectedAt, sources, failedSources, fields };
}
function validateRows(rows) {
  if (!Array.isArray(rows) || rows.length !== GP_NAMES.length) return null;
  const byGP = new Map();
  for (const input of rows) {
    if (!input || !GP_NAMES.includes(input.gp) || byGP.has(input.gp)) return null;
    const row = { gp: input.gp };
    for (const key of REPORT_FIELDS) {
      if (input[key] == null) { row[key] = null; continue; }
      const value = Number(input[key]);
      if (!Number.isFinite(value) || value < 0 || value > 1000000000) return null;
      row[key] = Math.floor(value);
    }
    row.musterRollLinks = Array.isArray(input.musterRollLinks) ? [...new Set(input.musterRollLinks.filter(value => /^https:\/\/vbgramgrep\.dord\.gov\.in\//i.test(String(value))).map(String))].slice(0, 200) : [];
    if (input.provenance != null) {
      const provenance = validateProvenance(input.provenance);
      if (!provenance) return null;
      row.provenance = provenance;
    }
    byGP.set(input.gp, row);
  }
  if (GP_NAMES.some(gp => !byGP.has(gp))) return null;
  return GP_NAMES.map(gp => byGP.get(gp));
}
async function requireSession(req, res) {
  if (!verifySession(req)) { json(res, 401, { error: 'Please sign in again.' }); return false; }
  return true;
}

function portalManifest() {
  const manifestPath = path.join(process.cwd(), 'data', 'portal_sources.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const sources = Array.isArray(manifest.sources) ? manifest.sources : [];
  if (!sources.length || sources.some(source => !source || !/^https:\/\/vbgramgrep\.dord\.gov\.in\//i.test(String(source.url || '')))) {
    const error = new Error('The official MIS source manifest is invalid.');
    error.status = 500;
    throw error;
  }
  return { ...manifest, sources };
}

async function inspectPortalSource(source) {
  const startedAt = Date.now();
  try {
    const response = await fetch(source.url, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'text/html,application/xhtml+xml', 'User-Agent': 'Gazole-BDO-Dashboard-Source-Check/1.0' },
      signal: AbortSignal.timeout(8000)
    });
    const status = response.status === 401 || response.status === 403 ? 'unauthorized' : response.ok ? 'reachable' : 'http_error';
    return { id: source.id, status, httpStatus: response.status, checkedAt: new Date().toISOString(), durationMs: Date.now() - startedAt };
  } catch (error) {
    return { id: source.id, status: error.name === 'TimeoutError' ? 'timeout' : 'unreachable', httpStatus: null, checkedAt: new Date().toISOString(), durationMs: Date.now() - startedAt };
  }
}

module.exports = async function handler(req, res) {
  let path;
  try {
    const parsed = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
    path = parsed.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');

    if (path === 'auth-session' && req.method === 'GET') {
      config();
      return json(res, 200, { authenticated: verifySession(req), username: verifySession(req) ? USERNAME : null });
    }
    if (path === 'auth-login' && req.method === 'POST') {
      config();
      if (!checkSameOrigin(req)) return json(res, 403, { error: 'Request origin was not accepted.' });
      let attempts;
      try { attempts = await rateLimit(req, 'login'); } catch (_) { throw new Error('Login service is temporarily unavailable.'); }
      if (attempts > 8) return json(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
      const input = body(req);
      if (!safeEqual(String(input.username || ''), USERNAME) || !validPin(input.pin)) return json(res, 401, { error: 'Username or PIN is incorrect.' });
      const stored = await redis('GET', 'gazole:pinHash');
      if (!(await verifyPin(input.pin, stored))) return json(res, 401, { error: 'Username or PIN is incorrect.' });
      if (!stored) await redis('SET', 'gazole:pinHash', await createPinHash(input.pin));
      await redis('DEL', `gazole:ratelimit:login:${crypto.createHash('sha256').update(String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim().slice(0,80)).digest('hex')}`);
      setSessionCookie(res, makeSession());
      return json(res, 200, { authenticated: true, username: USERNAME });
    }
    if (path === 'auth-logout' && req.method === 'POST') {
      if (!checkSameOrigin(req)) return json(res, 403, { error: 'Request origin was not accepted.' });
      clearSessionCookie(res);
      return json(res, 200, { ok: true });
    }
    if (path === 'auth-change-pin' && req.method === 'POST') {
      if (!(await requireSession(req,res))) return;
      if (!checkSameOrigin(req)) return json(res, 403, { error: 'Request origin was not accepted.' });
      const attempts = await rateLimit(req, 'pin-change');
      if (attempts > 8) return json(res, 429, { error: 'Too many PIN-change attempts. Try again in 15 minutes.' });
      const input = body(req);
      if (!validPin(input.oldPin) || !validPin(input.newPin)) return json(res, 400, { error: 'PIN must be exactly six digits.' });
      if (input.oldPin === input.newPin) return json(res, 400, { error: 'New PIN must be different from the current PIN.' });
      const stored = await redis('GET', 'gazole:pinHash');
      if (!(await verifyPin(input.oldPin, stored))) return json(res, 401, { error: 'Current PIN is incorrect.' });
      await redis('SET', 'gazole:pinHash', await createPinHash(input.newPin));
      return json(res, 200, { ok: true });
    }

    if (path === 'reports' && req.method === 'GET') {
      const query = new URL(req.url, `https://${req.headers.host}`).searchParams;
      const from = query.get('from') || ARCHIVE_START_DATE; const to = query.get('to') || isoTodayIndia();
      if (!validDate(from) || !validDate(to) || from < ARCHIVE_START_DATE || from > to || to > isoTodayIndia()) return json(res, 400, { error: 'Select a valid date range from 07 Nov 2026 through today.' });
      const [all, savedTargets, updatedAt] = await Promise.all([redis('GET','gazole:reports'), redis('GET','gazole:targets'), redis('GET','gazole:updatedAt')]);
      const reports = all ? (typeof all === 'string' ? JSON.parse(all) : all) : {};
      const storedTargets = savedTargets ? (typeof savedTargets === 'string' ? JSON.parse(savedTargets) : savedTargets) : {};
      const byDate = Object.fromEntries(Object.entries(reports).filter(([date]) => date >= from && date <= to));
      return json(res, 200, { dates:Object.keys(byDate).sort(), byDate, targets:Object.fromEntries(GP_NAMES.map(gp=>[gp,Number(storedTargets[gp] ?? 500)])), updatedAt:updatedAt || null });
    }
    if (path === 'portal-sources' && req.method === 'GET') {
      const manifest = portalManifest();
      const checks = await Promise.all(manifest.sources.filter(source => source.enabled !== false).map(inspectPortalSource));
      return json(res, 200, { block: manifest.block, checkedAt: new Date().toISOString(), sources: manifest.sources, checks });
    }
    if (path === 'reports' && req.method === 'POST') {
      if (!(await requireSession(req,res))) return;
      if (!checkSameOrigin(req)) return json(res, 403, { error: 'Request origin was not accepted.' });
      const input = body(req);
      if (!validDate(input.date) || input.date < START_DATE || input.date > isoTodayIndia()) return json(res, 400, { error: 'Report date must be 05 Dec 2026 or later and cannot be in the future.' });
      const rows = validateRows(input.rows);
      if (!rows) return json(res, 400, { error: 'The report must contain one valid row for each of the 15 Gazole GPs.' });
      const stored = await redis('GET','gazole:reports');
      const reports = stored ? (typeof stored === 'string' ? JSON.parse(stored) : stored) : {};
      reports[input.date] = rows;
      const updatedAt = new Date().toISOString();
      await redis('SET','gazole:reports',JSON.stringify(reports));
      await redis('SET','gazole:updatedAt',updatedAt);
      return json(res, 200, { ok:true, date:input.date, updatedAt });
    }
    if (path === 'targets' && req.method === 'PUT') {
      if (!(await requireSession(req,res))) return;
      if (!checkSameOrigin(req)) return json(res, 403, { error: 'Request origin was not accepted.' });
      const input = body(req); const next = input.targets;
      if (!next || typeof next !== 'object' || GP_NAMES.some(gp => !Number.isInteger(Number(next[gp])) || Number(next[gp]) < 0 || Number(next[gp]) > 100000)) return json(res, 400, { error: 'Provide a whole-number daily target from 0 to 100,000 for every GP.' });
      const targets = Object.fromEntries(GP_NAMES.map(gp=>[gp,Number(next[gp])]));
      await redis('SET','gazole:targets',JSON.stringify(targets));
      await redis('SET','gazole:updatedAt',new Date().toISOString());
      return json(res, 200, { ok:true, targets });
    }
    return json(res, 404, { error: 'API endpoint not found.' });
  } catch (error) {
    const status = error.status || 500;
    const message = status === 503 || /setup is incomplete/.test(error.message) ? error.message : status >= 500 ? 'The dashboard service is temporarily unavailable.' : error.message;
    return json(res, status, { error:message });
  }
};
