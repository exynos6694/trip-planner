/**
 * 여행 플래너 공유 서버 (외부 패키지 없음, Node 20+)
 * - 여행 일정을 한 곳(data/state.json)에 저장하고, 고칠 때마다 접속한 모두에게 실시간(SSE)으로 보낸다.
 * - 동시에 고친 경우 버전을 비교해 409를 돌려주고, 브라우저가 합친 뒤 다시 보낸다.
 * - BAZE AI 요청을 대신 보내 준다 (키는 서버에만 있음).
 * - 함께 쓰는 구글 지도 키를 입장한 사람에게 나눠 주고, 매달 무료 사용량을 넘지 않게 건수를 센다.
 * - 빌드된 웹앱(dist/)을 압축해서 서빙한다.
 * - 지운 여행은 30일 동안 보관하고, 입장한 사람이 다시 살릴 수 있다.
 * - 휴대폰에서 공유한 구글 지도의 줄인 링크가 어디로 가는지 알려 준다 (구글 API를 쓰지 않아 요금 없음).
 *
 * 환경 변수 (.env 파일도 읽음): PORT, HOST, ACCESS_CODE, BAZE_API_KEY, BAZE_BASE, AI_MODEL, DATA_DIR, DIST_DIR,
 *   GOOGLE_MAPS_KEY, GOOGLE_CAPS (예: "text=500,details=500")
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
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

/* ---------------- 저장소 ---------------- */

const STATE_FILE = path.join(DATA_DIR, 'state.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const BACKUP_RE = /^state-(\d{4}-\d{2}-\d{2})\.json$/;
const readState = (file) => {
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isObj(s) || !isObj(s.trips)) throw new Error('일정 파일의 모양이 이상함');
  return { ...s, deleted: isObj(s.deleted) ? s.deleted : {} };
};
const writeSync = (s) => {
  const tmp = `${STATE_FILE}.sync.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, STATE_FILE);
};

/**
 * 저장된 일정을 읽는다. 파일이 깨졌을 때 빈 일정으로 시작하면 접속한 기기들이 '모두 지워졌다'고 여겨 각자의 사본까지 지운다.
 * 그래서 깨진 파일은 따로 남기고 가장 최근 백업으로 시작하며, 백업도 없으면 시작하지 않는다.
 */
const loadState = () => {
  if (!fs.existsSync(STATE_FILE)) return { trips: {}, deleted: {} };
  try {
    return readState(STATE_FILE);
  } catch (e) {
    const kept = `${STATE_FILE}.broken-${Math.floor(fs.statSync(STATE_FILE).mtimeMs)}`;
    if (!fs.existsSync(kept)) fs.copyFileSync(STATE_FILE, kept);
    console.error(`state.json을 읽지 못했습니다: ${e.message}. 깨진 파일은 ${kept} 에 남겨 둡니다.`);
  }
  for (const f of fs.readdirSync(BACKUP_DIR).filter((x) => BACKUP_RE.test(x)).sort().reverse()) {
    try {
      const s = readState(path.join(BACKUP_DIR, f));
      // 백업보다 새 내용을 본 기기도 이 내용을 새로 받게 버전을 크게 올린다
      for (const t of Object.values(s.trips)) t.version = (t.version || 0) + 1000;
      writeSync(s); // 깨진 파일이 오늘 백업으로 복사되지 않게 바로 바꿔 둔다
      console.error(`백업 ${f} 의 일정으로 시작합니다.`);
      return s;
    } catch {
      /* 이 백업도 못 읽으면 그 전날 것 */
    }
  }
  console.error('읽을 수 있는 백업이 없어 서버를 시작하지 않습니다. 일정을 잃지 않게 data 폴더를 먼저 확인하세요.');
  process.exit(1);
};

/** trips: id → { trip, version, by, at } / deleted: 지운 여행 (30일 보관, 복구용) */
const state = loadState();

let saveTimer = null;
let dirty = false; // 아직 파일에 적지 않은 변경이 있는지
let writing = null; // 지금 저장 중이면 그 작업 (같은 임시 파일에 동시에 쓰지 않게 하나씩)
const save = (wait = 300) => {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, wait);
};
const flush = async () => {
  clearTimeout(saveTimer);
  saveTimer = null;
  while (writing) await writing;
  if (!dirty) return;
  writing = write()
    .catch((e) => {
      console.error('save failed', e);
      save(30e3); // 디스크가 찼을 때 등: 잠시 뒤 다시
    })
    .finally(() => (writing = null));
  await writing;
};
const write = async () => {
  const day = new Date().toISOString().slice(0, 10);
  const backup = path.join(BACKUP_DIR, `state-${day}.json`);
  // 하루에 한 번, 그날 첫 변경 직전 상태를 백업
  if (!fs.existsSync(backup) && fs.existsSync(STATE_FILE)) await fsp.copyFile(STATE_FILE, backup);
  const cutoff = Date.now() - 30 * 86400e3;
  for (const [id, d] of Object.entries(state.deleted)) if (d.deletedAt < cutoff) delete state.deleted[id];
  const tmp = `${STATE_FILE}.tmp`;
  dirty = false; // 여기부터 생긴 변경은 다음 저장에 담긴다
  try {
    await fsp.writeFile(tmp, JSON.stringify(state));
    await fsp.rename(tmp, STATE_FILE);
  } catch (e) {
    dirty = true;
    throw e;
  }
  for (const f of await fsp.readdir(BACKUP_DIR)) {
    const m = f.match(BACKUP_RE);
    if (m && Date.parse(m[1]) < cutoff) await fsp.unlink(path.join(BACKUP_DIR, f)).catch(() => {});
  }
};
/** 서버를 끌 때: 저장을 기다리던 것과 저장하던 중인 것까지 모두 적는다 */
const flushSync = () => {
  if (!dirty && !writing) return;
  clearTimeout(saveTimer);
  writeSync(state);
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

/* ---------------- 일정 검사 ---------------- */
// 모양이 깨진 일정이 한 기기에서 올라와 모두의 화면을 망가뜨리지 않게, 화면이 꼭 필요로 하는 뼈대만 확인한다.
const idList = (a) => Array.isArray(a) && a.every((x) => isObj(x) && typeof x.id === 'string' && x.id !== '');
const placeList = (a) => idList(a) && a.every((p) => typeof p.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lng));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** 문제가 있으면 무엇이 문제인지, 없으면 '' */
const tripProblem = (t, id) => {
  if (!isObj(t)) return 'trip';
  if (t.id !== id) return 'id';
  if (typeof t.title !== 'string') return 'title';
  if (!DATE_RE.test(t.startDate) || !DATE_RE.test(t.endDate)) return 'dates';
  if (!isObj(t.destination) || !Number.isFinite(t.destination.lat) || !Number.isFinite(t.destination.lng)) return 'destination';
  if (!Array.isArray(t.travelers) || !t.travelers.every((n) => typeof n === 'string')) return 'travelers';
  if (!idList(t.days) || !t.days.length || !t.days.every((d) => placeList(d.places))) return 'days';
  if (!placeList(t.wishlist)) return 'wishlist';
  for (const k of ['expenses', 'checklist', 'reservations', 'chat']) if (!idList(t[k])) return k;
  if (!t.expenses.every((e) => Array.isArray(e.split))) return 'expenses';
  if (!isObj(t.legs)) return 'legs';
  if (t.legNotes != null && !isObj(t.legNotes)) return 'legNotes';
  if (typeof t.notes !== 'string') return 'notes';
  return '';
};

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

/* ---------------- 구글 지도 줄인 링크 ---------------- */

// 휴대폰의 '공유'는 maps.app.goo.gl 같은 줄인 주소를 준다. 브라우저는 다른 사이트가 어디로 보내는지 볼 수 없어 서버가 대신 알아본다.
// 구글 주소로만 요청하고, 옮겨 가는 주소만 읽을 뿐 페이지 내용은 받지 않는다.
const G_SHORT = /^(?:maps\.app\.goo\.gl|goo\.gl|g\.co|share\.google)$/;
const G_SITE = /^(?:(?:www|maps|consent)\.)?google\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;
const linkCache = new Map();
/** 긴 주소. 구글 지도 링크가 아니거나 없는 링크면 null, 구글에 연결하지 못하면 오류 */
const expandMapsLink = async (start) => {
  let next = start;
  for (let hop = 0; next && hop < 6; hop++) {
    let u;
    try {
      u = new URL(next);
    } catch {
      return null;
    }
    const short = G_SHORT.test(u.hostname);
    if (u.protocol !== 'https:' || u.port || u.username || !(short || G_SITE.test(u.hostname))) return null;
    if (u.hostname.startsWith('consent.')) {
      next = u.searchParams.get('continue'); // 유럽 쿠키 동의 화면
      continue;
    }
    // 장소가 적힌 긴 주소에 닿으면 더 열지 않는다
    if (!short && (u.hostname.startsWith('maps.') || /^\/(?:maps|search)(?:\/|$)/.test(u.pathname))) return u.href;
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
    await r.body?.cancel();
    const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
    next = to && new URL(to, u).href;
  }
  return null;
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

// 글자로 된 파일은 압축해서 보낸다 (지도 묶음이 1MB라 휴대폰 데이터에서 차이가 크다). 파일마다 한 번만 압축해 기억해 둔다
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.txt']);
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const packed = new Map(); // `${file}|${enc}` → { mtimeMs, size, buf: Promise<Buffer> }
const compressed = (file, st, enc) => {
  const k = `${file}|${enc}`;
  const hit = packed.get(k);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.buf;
  const buf = fsp
    .readFile(file)
    .then((raw) => (enc === 'br' ? brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : gzip(raw, { level: 8 })));
  packed.set(k, { mtimeMs: st.mtimeMs, size: st.size, buf });
  buf.catch(() => packed.delete(k));
  return buf;
};
const pickEncoding = (req) => {
  const ae = String(req.headers['accept-encoding'] || '');
  return /\bbr\b/.test(ae) ? 'br' : /\bgzip\b/.test(ae) ? 'gzip' : '';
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
  const head = {
    'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    'cache-control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  };
  const enc = COMPRESSIBLE.has(path.extname(file)) && st.size > 1024 ? pickEncoding(req) : '';
  if (enc) {
    const buf = await compressed(file, st, enc).catch(() => null);
    if (buf) {
      res.writeHead(200, { ...head, 'content-encoding': enc, 'content-length': buf.length, vary: 'accept-encoding' });
      return res.end(req.method === 'HEAD' ? undefined : buf);
    }
  }
  res.writeHead(200, { ...head, 'content-length': st.size, ...(COMPRESSIBLE.has(path.extname(file)) ? { vary: 'accept-encoding' } : {}) });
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
    return json(res, 200, { shared: true, needCode: !!ACCESS_CODE, ai: !!BAZE_KEY, aiModel: AI_MODEL, google: !!GOOGLE_KEY });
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
      const problem = tripProblem(trip, id);
      if (problem) return json(res, 400, { error: 'bad trip', field: problem });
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

  // 지운 여행 목록 (30일 보관)과 되살리기
  if (p === '/api/deleted' && req.method === 'GET') {
    const cutoff = Date.now() - 30 * 86400e3;
    const list = Object.entries(state.deleted)
      .filter(([, d]) => d.deletedAt >= cutoff && d.trip)
      .map(([id, d]) => ({
        id,
        title: String(d.trip.title || ''),
        emoji: d.trip.emoji,
        startDate: d.trip.startDate,
        endDate: d.trip.endDate,
        places: Array.isArray(d.trip.days) ? d.trip.days.reduce((n, day) => n + (day.places?.length || 0), 0) : 0,
        deletedBy: d.deletedBy || '',
        deletedAt: d.deletedAt,
      }))
      .sort((a, b) => b.deletedAt - a.deletedAt);
    return json(res, 200, { deleted: list });
  }
  const rs = p.match(/^\/api\/deleted\/([^/]+)\/restore$/);
  if (rs && req.method === 'POST') {
    const id = rs[1];
    const d = ID_RE.test(id) ? state.deleted[id] : null;
    if (!d) return json(res, 404, { error: 'not found' });
    if (state.trips[id]) return json(res, 409, { error: 'exists' });
    const by = userOf(req);
    // 지우기 전보다 높은 버전으로 되살려, 예전 내용을 들고 있던 기기도 새로 받게 한다
    const version = (d.version || 0) + 1;
    state.trips[id] = { trip: d.trip, version, by, at: Date.now() };
    delete state.deleted[id];
    save();
    broadcast({ type: 'trip', id, version, trip: d.trip, by, restored: true });
    return json(res, 200, { ok: true, version });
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

  // 구글 지도의 줄인 링크 → 긴 주소
  if (p === '/api/maps-link' && req.method === 'GET') {
    const from = url.searchParams.get('u') || '';
    let to = linkCache.get(from);
    if (!to) {
      try {
        to = from.length <= 2000 ? await expandMapsLink(from) : null;
      } catch (e) {
        console.error('maps-link', e.message);
        return json(res, 502, { error: '구글에 연결하지 못했어요.' });
      }
      if (!to) return json(res, 404, { error: '열 수 없는 링크예요.' });
      if (linkCache.size >= 500) linkCache.delete(linkCache.keys().next().value);
      linkCache.set(from, to);
    }
    return json(res, 200, { url: to });
  }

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
  console.log(`trip-planner server on http://${HOST}:${PORT} (trips: ${Object.keys(state.trips).length}, code: ${ACCESS_CODE ? 'on' : 'off'}, ai: ${BAZE_KEY ? 'on' : 'off'}, google: ${GOOGLE_KEY ? 'on' : 'off'})`);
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
