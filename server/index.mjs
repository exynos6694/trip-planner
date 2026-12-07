/**
 * 여행 플래너 공유 서버 (외부 패키지 없음, Node 20+)
 * - 여행 일정을 한 곳(data/state.json)에 저장하고, 고칠 때마다 접속한 모두에게 실시간(SSE)으로 보낸다.
 * - 동시에 고친 경우 버전을 비교해 409를 돌려주고, 브라우저가 합친 뒤 다시 보낸다.
 * - BAZE AI 요청을 대신 보내 준다 (키는 서버에만 있음).
 * - 함께 쓰는 구글 지도 키를 입장한 사람에게 나눠 주고, 매달 무료 사용량을 넘지 않게 건수를 센다.
 * - xAI Grok 요청(X·웹 실시간 검색)을 대신 보내 주고, 매달 쓴 금액이 한도를 넘지 않게 막는다.
 * - 빌드된 웹앱(dist/)을 그대로 서빙한다.
 *
 * 환경 변수 (.env 파일도 읽음): PORT, HOST, ACCESS_CODE, BAZE_API_KEY, BAZE_BASE, AI_MODEL, DATA_DIR, DIST_DIR,
 *   GOOGLE_MAPS_KEY, GOOGLE_CAPS (예: "text=500,details=500"),
 *   XAI_API_KEY, XAI_BASE, GROK_MODEL (기본 grok-4.7), GROK_MONTHLY_USD (기본 5)
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// .env (KEY=VALUE) 읽기. 이미 설정된 환경 변수가 우선
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {
  /* .env 없음 */
}

const PORT = Number(process.env.PORT || 8790);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const DIST_DIR = path.resolve(process.env.DIST_DIR || path.join(ROOT, '..', 'dist'));
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const BAZE_KEY = process.env.BAZE_API_KEY || '';
const BAZE_BASE = (process.env.BAZE_BASE || 'https://factchat-cloud.mindlogic.ai/v1/gateway').replace(/\/+$/, '');
const AI_MODEL = process.env.AI_MODEL || 'claude-sonnet-5-5';
const GOOGLE_KEY = process.env.GOOGLE_MAPS_KEY || '';
const XAI_KEY = process.env.XAI_API_KEY || '';
const XAI_BASE = (process.env.XAI_BASE || 'https://api.x.ai/v1').replace(/\/+$/, '');
const GROK_MODEL = process.env.GROK_MODEL || 'grok-4.7';
const GROK_CAP_USD = Math.max(0, Number(process.env.GROK_MONTHLY_USD ?? 5) || 0);

/* ---------------- 저장소 ---------------- */

const STATE_FILE = path.join(DATA_DIR, 'state.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

/** trips: id → { trip, version, by, at } / deleted: 지운 여행 (30일 보관, 복구용) */
let state = { trips: {}, deleted: {} };
try {
  state = { trips: {}, deleted: {}, ...JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) };
} catch {
  /* 처음 실행 */
}

let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => flush().catch((e) => console.error('save failed', e)), 300);
};
const flush = async () => {
  clearTimeout(saveTimer);
  saveTimer = null;
  const day = new Date().toISOString().slice(0, 10);
  const backup = path.join(BACKUP_DIR, `state-${day}.json`);
  // 하루에 한 번, 그날 첫 변경 직전 상태를 백업
  if (!fs.existsSync(backup) && fs.existsSync(STATE_FILE)) await fsp.copyFile(STATE_FILE, backup);
  const cutoff = Date.now() - 30 * 86400e3;
  for (const [id, d] of Object.entries(state.deleted)) if (d.deletedAt < cutoff) delete state.deleted[id];
  const tmp = `${STATE_FILE}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(state));
  await fsp.rename(tmp, STATE_FILE);
  for (const f of await fsp.readdir(BACKUP_DIR)) {
    const m = f.match(/^state-(\d{4}-\d{2}-\d{2})\.json$/);
    if (m && Date.parse(m[1]) < cutoff) await fsp.unlink(path.join(BACKUP_DIR, f)).catch(() => {});
  }
};
const flushSync = () => {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  fs.writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(state));
  fs.renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
};

/* ---------------- 실시간 (SSE) ---------------- */

const clients = new Set();
const broadcast = (evt, exceptCid) => {
  const data = `data: ${JSON.stringify(evt)}\n\n`;
  for (const c of clients) if (c.cid !== exceptCid) c.res.write(data);
};
setInterval(() => {
  for (const c of clients) c.res.write(': ping\n\n');
}, 25e3).unref();

/* ---------------- 도우미 ---------------- */

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
};

const readBody = (req, limit) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// 틀린 입장 코드를 계속 넣는 곳은 잠시 막는다
const fails = new Map();
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const blocked = (ip) => {
  const f = fails.get(ip);
  return !!f && f.n >= 20 && Date.now() - f.at < 3600e3;
};
const authed = (req, url) => {
  if (!ACCESS_CODE) return true;
  const ip = clientIp(req);
  if (blocked(ip)) return false;
  const ok = safeEqual(req.headers['x-trip-code'] || url.searchParams.get('code') || '', ACCESS_CODE);
  if (!ok) {
    const f = fails.get(ip);
    fails.set(ip, { n: f && Date.now() - f.at < 3600e3 ? f.n + 1 : 1, at: Date.now() });
  }
  return ok;
};

const userOf = (req) => {
  try {
    return decodeURIComponent(String(req.headers['x-user-name'] || '')).slice(0, 40);
  } catch {
    return '';
  }
};
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/* ---------------- 캘린더 구독 ---------------- */
// 휴대폰 캘린더가 주기적으로 받아 가는 읽기 전용 주소. 입장 코드 대신 일정마다 다른 토큰을 쓴다
// (입장 코드를 바꾸면 토큰도 바뀌어 예전 구독은 끊긴다). 예약번호는 넣지 않는다.
let buildICS = null;
import('./ics.mjs')
  .then((m) => (buildICS = m.buildICS))
  .catch(() => console.warn('ics.mjs 없음: 캘린더 구독 꺼짐 (npm run build로 만든다)'));
const calToken = (id) => crypto.createHmac('sha256', `cal:${ACCESS_CODE}`).update(id).digest('base64url').slice(0, 24);
const originOf = (req) => {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
};

/* ---------------- AI 프록시 (BAZE) ---------------- */

// 글 생성과 모델 목록만 허용 (이미지·영상 등 비싼 API는 막음)
const AI_PATHS = /^\/(claude\/v1\/messages|chat\/completions|models\/?)$/;

const proxyAI = async (req, res, rest, search) => {
  if (!BAZE_KEY) return json(res, 503, { error: { message: '서버에 AI 키가 설정되어 있지 않아요.' } });
  if (!AI_PATHS.test(rest)) return json(res, 404, { error: { message: '지원하지 않는 AI 요청이에요.' } });
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req, 4e6);
  const headers = { authorization: `Bearer ${BAZE_KEY}` };
  for (const h of ['content-type', 'accept', 'anthropic-version', 'anthropic-beta']) if (req.headers[h]) headers[h] = req.headers[h];
  const ac = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });
  let r;
  try {
    r = await fetch(BAZE_BASE + rest + search, { method: req.method, headers, body, signal: ac.signal });
  } catch {
    if (!res.headersSent) json(res, 502, { error: { message: 'AI 서버에 연결하지 못했어요.' } });
    return;
  }
  res.writeHead(r.status, {
    'content-type': r.headers.get('content-type') || 'application/json',
    'cache-control': 'no-cache',
    'x-accel-buffering': 'no',
  });
  if (!r.body) return res.end();
  try {
    for await (const chunk of r.body) res.write(chunk);
  } catch {
    /* 사용자가 취소 */
  }
  res.end();
};

/* ---------------- 정적 파일 ---------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const serveStatic = async (req, res, url) => {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch {
    return json(res, 400, { error: 'bad path' });
  }
  if (rel.endsWith('/')) rel += 'index.html';
  let file = path.join(DIST_DIR, path.normalize(rel));
  if (!file.startsWith(DIST_DIR + path.sep)) return json(res, 403, { error: 'forbidden' });
  let st = await fsp.stat(file).catch(() => null);
  if (!st?.isFile()) {
    if (path.extname(rel)) return json(res, 404, { error: 'not found' });
    file = path.join(DIST_DIR, 'index.html'); // 해시 라우팅이라 거의 쓰이지 않지만 안전하게
    st = await fsp.stat(file).catch(() => null);
    if (!st) return json(res, 404, { error: 'not built' });
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    'content-length': st.size,
    'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
};

/* ---------------- 구글 지도 무료 한도 ---------------- */

/**
 * Google Maps Platform은 기능(SKU)마다 매달 무료 사용량이 있다: Essentials 10,000 · Pro 5,000 · Enterprise 1,000건.
 * 앱은 구글을 부르기 전에 여기서 한 건씩 기록하고, 무료 사용량의 80%에 닿은 기능은 그달 끝까지 무료 지도·검색으로 바꾼다.
 * 등급이 애매한 기능은 더 낮은 등급 기준으로 잡았다.
 */
const G_CAPS = {
  map: 8000, // 지도 열기 — Dynamic Maps (Essentials)
  autocomplete: 8000, // 검색 자동완성 — Autocomplete Requests (Essentials)
  details: 800, // 장소 상세 — Place Details Enterprise + Atmosphere
  text: 800, // 장소 검색 — Text Search Enterprise (평점·영업시간 포함)
  nearby: 800, // 주변 찾기 — Nearby Search Enterprise
  routes: 4000, // 이동 경로 — Compute Routes (대중교통이 Pro로 잡혀도 5,000 안쪽)
  directions: 4000, // 이동 경로(예비) — Directions
};
for (const part of (process.env.GOOGLE_CAPS || '').split(',')) {
  const [k, v] = part.split('=').map((x) => x.trim());
  if (Object.hasOwn(G_CAPS, k) && v !== '' && Number.isFinite(+v) && +v >= 0) G_CAPS[k] = Math.floor(+v);
}

const USAGE_FILE = path.join(DATA_DIR, 'google-usage.json');
// 구글 결제 달은 미국 태평양 시간 기준
const gMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(new Date());
let gUsage = { month: gMonth(), used: {} };
try {
  const u = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'));
  if (u && typeof u.month === 'string' && u.used && typeof u.used === 'object') gUsage = u;
} catch {
  /* 처음 실행 */
}
const usageNow = () => {
  const m = gMonth();
  if (gUsage.month !== m) gUsage = { month: m, used: {} };
  return gUsage;
};
let usageTimer = null;
const saveUsage = () => {
  if (usageTimer) return;
  usageTimer = setTimeout(() => {
    usageTimer = null;
    const tmp = `${USAGE_FILE}.tmp`;
    fsp
      .writeFile(tmp, JSON.stringify(gUsage))
      .then(() => fsp.rename(tmp, USAGE_FILE))
      .catch((e) => console.error('usage save failed', e));
  }, 500);
};
/* ---------------- Grok (xAI) ---------------- */
// 화면에서 보낸 글에 서버가 검색 도구를 붙여 xAI Responses API로 보낸다. 모델·도구·횟수는 서버가 정한다.
// 매 요청의 토큰·검색 비용을 계산해 이번 달 합계가 GROK_MONTHLY_USD를 넘으면 더 보내지 않는다.
const GROK_PRICE = (m) => (/^grok-4\.(3|20)/.test(m) ? { in: 1.25, out: 2.5 } : { in: 2, out: 6 }); // $/100만 토큰
const grokUsage = () => {
  const u = usageNow();
  u.grok ??= { usd: 0, calls: 0 };
  return u.grok;
};
let grokInflight = 0;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const clip = (v, n) => String(v ?? '').slice(0, n);

const grokCost = (r, chars) => {
  const u = r?.usage || {};
  const p = GROK_PRICE(GROK_MODEL);
  const tin = Number(u.input_tokens ?? u.prompt_tokens) || Math.ceil(chars / 2);
  const tout = Number(u.output_tokens ?? u.completion_tokens) || 2000;
  const t = u.server_side_tool_usage_details || {};
  const tools = (Number(t.x_posts_fetched) || 0) * 0.005 + (Number(t.x_users_fetched) || 0) * 0.01 + (Number(t.web_search_calls) || 0) * 0.005;
  return (tin * p.in + tout * p.out) / 1e6 + tools;
};

const handleGrok = async (req, res) => {
  if (!XAI_KEY) return json(res, 503, { error: '서버에 Grok(xAI) 키가 설정되어 있지 않아요.' });
  const g = grokUsage();
  if (g.usd >= GROK_CAP_USD) return json(res, 429, { error: `이번 달 Grok 사용 한도($${GROK_CAP_USD})를 다 썼어요.`, usd: g.usd, cap: GROK_CAP_USD });
  if (grokInflight >= 3) return json(res, 429, { error: 'Grok이 다른 요청을 처리 중이에요. 잠시 뒤 다시 시도해 주세요.' });

  const body = JSON.parse((await readBody(req, 200e3)).toString('utf8') || '{}');
  const mode = body.mode === 'check' ? 'check' : 'chat';
  const msgs = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-16)
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .map((m) => ({ role: m.role, content: clip(m.content, 8000) }));
  if (!msgs.length) return json(res, 400, { error: 'empty' });
  const search = body.search || {};
  const tools = [];
  if (search.x !== false) {
    const x = { type: 'x_search' };
    if (DATE_RE.test(search.from || '')) x.from_date = search.from;
    if (DATE_RE.test(search.to || '')) x.to_date = search.to;
    tools.push(x);
  }
  if (search.web !== false) tools.push({ type: 'web_search' });

  const payload = {
    model: GROK_MODEL,
    input: [{ role: 'system', content: clip(body.system, 20000) }, ...msgs],
    tools,
    max_turns: mode === 'check' ? 4 : 3,
    max_output_tokens: 8000,
  };
  // 일정 점검은 JSON으로 받으므로 본문에 [[1]](url) 같은 인용 표시를 넣지 않게 한다
  if (mode === 'check') payload.include = ['no_inline_citations'];

  grokInflight++;
  const chars = JSON.stringify(payload).length;
  let r, data;
  try {
    r = await fetch(`${XAI_BASE}/responses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${XAI_KEY}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(180e3),
    });
    data = await r.json().catch(() => null);
  } catch (e) {
    return json(res, 502, { error: e?.name === 'TimeoutError' ? 'Grok 응답이 너무 오래 걸려요. 다시 시도해 주세요.' : 'Grok 서버에 연결하지 못했어요.' });
  } finally {
    grokInflight--;
  }
  if (!r.ok) {
    const msg = data?.error?.message || data?.error || data?.message || `HTTP ${r.status}`;
    console.warn('grok error', r.status, String(msg).slice(0, 300));
    return json(res, 502, { error: `Grok 오류: ${String(msg).slice(0, 200)}` });
  }

  const cost = grokCost(data, chars);
  g.usd = Math.round((g.usd + cost) * 1e4) / 1e4;
  g.calls += 1;
  saveUsage();

  const texts = [];
  const cites = new Set(Array.isArray(data?.citations) ? data.citations.filter((c) => typeof c === 'string') : []);
  for (const item of data?.output || []) {
    if (item?.type !== 'message') continue;
    for (const c of item.content || []) {
      if (c?.type !== 'output_text') continue;
      texts.push(c.text || '');
      for (const a of c.annotations || []) if (a?.url) cites.add(a.url);
    }
  }
  const t = data?.usage?.server_side_tool_usage_details || {};
  return json(res, 200, {
    text: texts.join('\n').trim(),
    citations: [...cites].slice(0, 30),
    model: data?.model || GROK_MODEL,
    usd: Math.round(cost * 1e4) / 1e4,
    month: { usd: g.usd, cap: GROK_CAP_USD, calls: g.calls },
    searched: { x: Number(t.x_search_calls) || 0, posts: Number(t.x_posts_fetched) || 0, web: Number(t.web_search_calls) || 0 },
  });
};

const saveUsageSync = () => {
  try {
    fs.writeFileSync(USAGE_FILE, JSON.stringify(gUsage));
  } catch {
    /* 무시 */
  }
};

/* ---------------- 라우팅 ---------------- */

const handle = async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (!p.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method' });
    return serveStatic(req, res, url);
  }

  if (p === '/api/config') {
    return json(res, 200, { shared: true, needCode: !!ACCESS_CODE, ai: !!BAZE_KEY, aiModel: AI_MODEL, google: !!GOOGLE_KEY, grok: !!XAI_KEY, grokModel: GROK_MODEL });
  }

  const cal = p.match(/^\/api\/cal\/([^/]+)\.ics$/);
  if (cal && (req.method === 'GET' || req.method === 'HEAD')) {
    const id = cal[1];
    const cur = ID_RE.test(id) ? state.trips[id] : null;
    if (!cur || !buildICS || !safeEqual(url.searchParams.get('t') || '', calToken(id))) return json(res, 404, { error: 'not found' });
    let body;
    try {
      body = buildICS(cur.trip, { feed: true, codes: false, appUrl: `${originOf(req)}/#/trip/${id}` });
    } catch (e) {
      console.error('ics', e);
      return json(res, 500, { error: 'ics' });
    }
    res.writeHead(200, {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="trip.ics"',
      'cache-control': 'no-cache',
    });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }

  if (!authed(req, url)) return json(res, 401, { error: '입장 코드가 올바르지 않아요.' });

  // 캘린더 구독 주소 (입장한 사람에게만 알려 준다)
  if (p === '/api/cal-link' && req.method === 'GET') {
    const id = url.searchParams.get('trip') || '';
    if (!ID_RE.test(id) || !state.trips[id]) return json(res, 404, { error: 'no trip' });
    if (!buildICS) return json(res, 503, { error: 'no ics' });
    return json(res, 200, { path: `/api/cal/${id}.ics?t=${calToken(id)}` });
  }

  if (p === '/api/trips' && req.method === 'GET') {
    return json(res, 200, { trips: Object.values(state.trips).map(({ trip, version, by, at }) => ({ trip, version, by, at })) });
  }

  const m = p.match(/^\/api\/trips\/([^/]+)$/);
  if (m) {
    const id = m[1];
    if (!ID_RE.test(id)) return json(res, 400, { error: 'bad id' });
    const cur = state.trips[id];
    const by = userOf(req);
    const cid = String(req.headers['x-client-id'] || '');

    if (req.method === 'PUT') {
      const body = JSON.parse((await readBody(req, 10e6)).toString('utf8') || '{}');
      const trip = body.trip;
      if (!trip || typeof trip !== 'object' || trip.id !== id || !Array.isArray(trip.days)) return json(res, 400, { error: 'bad trip' });
      const curV = cur?.version ?? 0;
      if (Number(body.baseVersion ?? 0) !== curV) return json(res, 409, { trip: cur?.trip ?? null, version: curV });
      const version = curV + 1;
      state.trips[id] = { trip, version, by, at: Date.now() };
      save();
      broadcast({ type: 'trip', id, version, trip, by }, cid);
      return json(res, 200, { version });
    }

    if (req.method === 'DELETE') {
      if (cur) {
        state.deleted[id] = { ...cur, deletedBy: by, deletedAt: Date.now() };
        delete state.trips[id];
        save();
        broadcast({ type: 'delete', id, by }, cid);
      }
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'method' });
  }

  if (p === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    const client = { res, cid: url.searchParams.get('cid') || '' };
    clients.add(client);
    req.on('close', () => clients.delete(client));
    return;
  }

  if (p.startsWith('/api/ai/')) return proxyAI(req, res, p.slice('/api/ai'.length), url.search);

  // 구글 지도 키와 이번 달 사용량 (키는 브라우저에서 쓰는 지도용이라 입장한 사람에게만 준다)
  if (p === '/api/google' && req.method === 'GET') {
    if (!GOOGLE_KEY) return json(res, 404, { error: 'no google key' });
    const u = usageNow();
    return json(res, 200, { key: GOOGLE_KEY, month: u.month, used: u.used, caps: G_CAPS });
  }

  // 구글 유료 기능을 쓰기 전에 한 건 기록. 무료 한도(80%)에 닿으면 ok: false
  if (p === '/api/google/use' && req.method === 'POST') {
    if (!GOOGLE_KEY) return json(res, 404, { error: 'no google key' });
    const body = JSON.parse((await readBody(req, 1000)).toString('utf8') || '{}');
    const sku = String(body.sku || '');
    if (!Object.hasOwn(G_CAPS, sku)) return json(res, 400, { error: 'bad sku' });
    const n = Math.min(50, Math.max(1, Math.floor(Number(body.n) || 1)));
    const u = usageNow();
    const used = u.used[sku] || 0;
    if (used + n > G_CAPS[sku]) return json(res, 200, { ok: false, used, cap: G_CAPS[sku] });
    u.used[sku] = used + n;
    saveUsage();
    return json(res, 200, { ok: true, used: used + n, cap: G_CAPS[sku] });
  }

  // Grok: X·웹 실시간 검색으로 일정 점검·여행 비서
  if (p === '/api/grok' && req.method === 'POST') return handleGrok(req, res);
  if (p === '/api/grok/usage' && req.method === 'GET') {
    const g = grokUsage();
    return json(res, 200, { on: !!XAI_KEY, model: GROK_MODEL, month: usageNow().month, usd: g.usd, calls: g.calls, cap: GROK_CAP_USD });
  }

  return json(res, 404, { error: 'not found' });
};

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(req.method, req.url, e);
    if (!res.headersSent) json(res, e.status || (e instanceof SyntaxError ? 400 : 500), { error: e.status === 413 ? '데이터가 너무 커요.' : '서버 오류' });
    else res.end();
  });
});
server.requestTimeout = 0; // SSE·AI 스트리밍은 오래 열려 있다
server.listen(PORT, HOST, () => {
  console.log(`trip-planner server on http://${HOST}:${PORT} (trips: ${Object.keys(state.trips).length}, code: ${ACCESS_CODE ? 'on' : 'off'}, ai: ${BAZE_KEY ? 'on' : 'off'}, google: ${GOOGLE_KEY ? 'on' : 'off'}, grok: ${XAI_KEY ? GROK_MODEL : 'off'})`);
});

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    try {
      flushSync();
      saveUsageSync();
    } finally {
      process.exit(0);
    }
  });
}
