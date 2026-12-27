/** 공유 서버를 실제로 띄워 확인한다: 버전 비교, 저장, 깨진 파일 되살리기, 구글 지도 줄인 링크 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.mjs');
const CODE = '시험코드';
const running = [];
const folders = [];

const freePort = () =>
  new Promise((ok) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });
const folder = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'trip-server-'));
  folders.push(d);
  return d;
};

/** links: 줄인 주소 → 옮겨 가는 주소. 구글로 나가는 요청을 이것으로 대신한다 */
const start = async (dir, links = {}) => {
  const port = await freePort();
  const mock = `const L=${JSON.stringify(links)};globalThis.fetch=async(u)=>{const to=L[String(u)];if(to==='down')throw new TypeError('fetch failed');return to?new Response(null,{status:302,headers:{location:to}}):new Response('',{status:404})};`;
  const p = spawn(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(mock)}`, SERVER], {
    env: { PATH: process.env.PATH, PORT: String(port), DATA_DIR: dir, ACCESS_CODE: encodeURIComponent(CODE), DIST_DIR: dir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.push(p);
  let log = '';
  const exited = new Promise((ok) => p.on('exit', ok));
  const up = new Promise((ok) => {
    const read = (d) => {
      log += d;
      if (log.includes('trip-planner server on')) ok(true);
    };
    p.stdout.on('data', read);
    p.stderr.on('data', read);
  });
  const started = await Promise.race([up, exited.then(() => false)]);
  const call = (url, init = {}) =>
    fetch(`http://127.0.0.1:${port}${url}`, { ...init, headers: { 'content-type': 'application/json', 'x-trip-code': encodeURIComponent(CODE), ...init.headers } }).then(async (r) => ({ status: r.status, body: await r.json() }));
  return {
    started,
    log: () => log,
    exited,
    stop: () => (p.kill('SIGTERM'), exited),
    call,
    put: (t, baseVersion) => call(`/api/trips/${t.id}`, { method: 'PUT', body: JSON.stringify({ trip: t, baseVersion }) }),
    trips: async () => Object.fromEntries((await call('/api/trips')).body.trips.map((x) => [x.trip.id, x])),
    link: (u) => call(`/api/maps-link?u=${encodeURIComponent(u)}`),
  };
};
const trip = (id, title = '오사카') => ({
  id,
  title,
  startDate: '2027-01-28',
  endDate: '2027-01-28',
  destination: { name: '오사카', lat: 34.69, lng: 135.5 },
  travelers: ['민수'],
  days: [{ id: 'd1', startTime: '09:00', places: [] }],
  wishlist: [],
  expenses: [],
  checklist: [],
  reservations: [],
  chat: [],
  legs: {},
  notes: '',
});
const saved = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));

afterEach(async () => {
  for (const p of running.splice(0)) if (p.exitCode === null && p.signalCode === null) await new Promise((ok) => (p.on('exit', ok), p.kill('SIGKILL')));
  for (const d of folders.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('일정 저장', () => {
  it('예전 버전에서 고친 것은 409로 지금 내용을 돌려주고, 깨진 일정은 받지 않는다', async () => {
    const s = await start(folder());
    expect((await s.put(trip('a'), 0)).body).toEqual({ version: 1 });
    const late = await s.put(trip('a', '늦은 수정'), 0);
    expect([late.status, late.body.version, late.body.trip.title]).toEqual([409, 1, '오사카']);
    expect((await s.put({ ...trip('a'), days: null }, 1)).body).toEqual({ error: 'bad trip', field: 'days' });
    expect((await s.call('/api/trips', { headers: { 'x-trip-code': 'wrong' } })).status).toBe(401);
  });

  it('저장을 기다리던 중에 서버를 꺼도 마지막 수정이 남는다', async () => {
    const dir = folder();
    let s = await start(dir);
    await s.put(trip('a'), 0);
    for (let v = 1; v <= 20; v++) await s.put(trip('a', `수정 ${v}`), v);
    await s.stop();
    expect(saved(dir).trips.a).toMatchObject({ version: 21, trip: { title: '수정 20' } });
    s = await start(dir);
    expect((await s.trips()).a.version).toBe(21);
  });
});

describe('일정 파일이 깨졌을 때', () => {
  it('가장 최근의 읽을 수 있는 백업으로 시작하고, 깨진 파일은 남겨 둔다', async () => {
    const dir = folder();
    fs.mkdirSync(path.join(dir, 'backups'));
    const back = (day, body) => fs.writeFileSync(path.join(dir, 'backups', `state-${day}.json`), body);
    back('2027-01-01', JSON.stringify({ trips: { a: { trip: trip('a', '그저께'), version: 3 } } }));
    back('2027-01-02', JSON.stringify({ trips: { a: { trip: trip('a', '어제'), version: 7 } } }));
    back('2027-01-03', '{"trips":');
    fs.writeFileSync(path.join(dir, 'state.json'), '{"trips":{"a":{"tr');
    const s = await start(dir);
    const { a } = await s.trips();
    expect(a.trip.title).toBe('어제');
    // 더 새 내용을 본 기기도 이 내용을 받도록 버전이 커야 한다
    expect(a.version).toBeGreaterThan(1000);
    expect(saved(dir).trips.a.trip.title).toBe('어제');
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('state.json.broken-'));
    expect(kept).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, kept[0]), 'utf8')).toBe('{"trips":{"a":{"tr');
  });

  it('백업도 없으면 빈 일정으로 시작하지 않고 멈춘다', async () => {
    const dir = folder();
    fs.writeFileSync(path.join(dir, 'state.json'), '깨짐');
    const s = await start(dir);
    expect(s.started).toBe(false);
    expect(await s.exited).toBe(1);
    expect(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).toBe('깨짐');
  });
});

describe('구글 지도 줄인 링크', () => {
  const place = 'https://www.google.com/maps/place/Osaka+Castle/data=!4m2!3m1!1s0x1:0x2';
  it('긴 주소에 닿을 때까지 따라간다', async () => {
    const s = await start(folder(), {
      'https://maps.app.goo.gl/a': place,
      'https://goo.gl/maps/b': 'https://maps.app.goo.gl/a',
      'https://maps.app.goo.gl/eu': `https://consent.google.com/ml?continue=${encodeURIComponent(place)}`,
    });
    for (const u of ['https://maps.app.goo.gl/a', 'https://goo.gl/maps/b', 'https://maps.app.goo.gl/eu', place]) expect((await s.link(u)).body).toEqual({ url: place });
  });
  it('구글이 아닌 곳으로는 요청하지도, 따라가지도 않는다', async () => {
    const s = await start(folder(), {
      'https://maps.app.goo.gl/inside': 'http://127.0.0.1:1/secret',
      'https://maps.app.goo.gl/other': 'https://example.com/maps/place/x',
      'https://maps.app.goo.gl/loop': 'https://maps.app.goo.gl/loop',
      'https://example.com/': place,
      'https://maps.app.goo.gl/down': 'down',
    });
    for (const u of ['inside', 'other', 'loop', 'none'].map((x) => `https://maps.app.goo.gl/${x}`)) expect((await s.link(u)).status).toBe(404);
    for (const u of ['https://example.com/', 'http://maps.app.goo.gl/a', 'https://google.com.example.com/maps', 'file:///etc/passwd', '']) expect((await s.link(u)).status).toBe(404);
    expect((await s.link('https://maps.app.goo.gl/down')).status).toBe(502);
  });
  it('입장 코드가 있어야 쓸 수 있다', async () => {
    const s = await start(folder());
    expect((await s.call('/api/maps-link?u=x', { headers: { 'x-trip-code': 'wrong' } })).status).toBe(401);
  });
});
