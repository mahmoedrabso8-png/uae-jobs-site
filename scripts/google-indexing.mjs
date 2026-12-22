// scripts/google-indexing.mjs — Google Indexing API publisher for uaejobs.maelumatii.com JobPosting URLs.
// Runs only when GOOGLE_INDEXING_SA_JSON is configured. Zero external dependencies (Node 20 crypto + fetch).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JOBS_FILE = path.join(ROOT, 'docs', 'indexing-jobs.json');
const CACHE_DIR = path.join(ROOT, '.cache');
const STATE_FILE = path.join(CACHE_DIR, 'google-indexing-state.json');
const MAX_PER_DAY = Number(process.env.GOOGLE_INDEXING_DAILY_CAP || 10);

const rawSa = process.env.GOOGLE_INDEXING_SA_JSON || '';
if (!rawSa.trim()) {
  console.log('google-indexing: GOOGLE_INDEXING_SA_JSON not set; skipping.');
  process.exit(0);
}

let sa;
try {
  sa = JSON.parse(rawSa);
  if (!sa.client_email || !sa.private_key) throw new Error('missing client_email/private_key');
} catch (e) {
  console.error('google-indexing: invalid GOOGLE_INDEXING_SA_JSON:', e.message);
  process.exit(0);
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

async function getAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/indexing',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const sig = b64url(crypto.createSign('RSA-SHA256').update(`${header}.${claim}`).sign(sa.private_key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claim}.${sig}`,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`OAuth failed (${res.status}): ${JSON.stringify(data)}`);
  return data.access_token;
}

async function main() {
  if (!fs.existsSync(JOBS_FILE)) {
    console.log('google-indexing: docs/indexing-jobs.json not found; skipping.');
    return;
  }
  const liveList = JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8'));
  const liveSet = new Set(liveList.map((x) => x.url));
  const today = new Date().toISOString().slice(0, 10);

  // Google counts the quota day in Pacific time.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  let state = { day, sentToday: 0, updated: {}, deleted: {} };
  if (fs.existsSync(STATE_FILE)) {
    try { state = { ...state, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) }; } catch {}
  }
  if (state.day !== day) {
    state.day = day;
    state.sentToday = 0;
  }

  const remaining = Math.max(0, MAX_PER_DAY - state.sentToday);
  if (remaining === 0) {
    console.log(`google-indexing: daily cap reached (${state.sentToday}/${MAX_PER_DAY}).`);
    return;
  }

  const queue = [];
  // 1. The roles written on this site (the rest are announced by jobs.maelumatii.com, their main copy).
  for (const item of liveList.filter((x) => x.own)) {
    if (!state.updated[item.url]) queue.push({ url: item.url, type: 'URL_UPDATED' });
  }
  // 2. Pages submitted earlier that no longer exist. A page that is still live is never reported as deleted.
  for (const url of Object.keys(state.updated)) {
    if (!liveSet.has(url) && !state.deleted[url]) queue.push({ url, type: 'URL_DELETED' });
  }

  if (!queue.length) {
    console.log('google-indexing: nothing new to submit.');
    return;
  }

  const token = await getAccessToken();
  let ok = 0, fail = 0;
  for (const item of queue.slice(0, remaining)) {
    const res = await fetch('https://indexing.googleapis.com/v3/urlNotifications:publish', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(item),
    });
    if (res.ok) {
      ok++;
      state.sentToday++;
      if (item.type === 'URL_UPDATED') state.updated[item.url] = today;
      else state.deleted[item.url] = today;
    } else {
      fail++;
      const txt = await res.text();
      console.error(`google-indexing: ${item.type} ${item.url} -> ${res.status} ${txt.slice(0, 180)}`);
      if (res.status === 429) { if (/per day/i.test(txt)) state.sentToday = MAX_PER_DAY; break; }
    }
  }

  const cutoff = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  for (const k of Object.keys(state.updated)) if (state.updated[k] < cutoff) delete state.updated[k];
  for (const k of Object.keys(state.deleted)) if (state.deleted[k] < cutoff) delete state.deleted[k];

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
  console.log(`google-indexing: submitted ok=${ok} fail=${fail} sentToday=${state.sentToday}/${MAX_PER_DAY}`);
}

main().catch((e) => {
  console.error('google-indexing: error:', e.message);
  process.exit(0);
});
