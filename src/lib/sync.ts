/**
 * 공유 모드: 같은 서버에 접속한 모두가 같은 여행을 보고 고친다.
 * - 서버(/api)가 없으면(그냥 npm run dev 등) 예전처럼 이 기기에만 저장하는 모드로 동작한다.
 * - 고친 여행은 잠깐 모았다가 서버로 보낸다. 그사이 다른 사람이 고쳤으면(409) 합친 뒤 다시 보낸다.
 * - 다른 사람이 고친 내용은 실시간(SSE)으로 받아 화면에 바로 반영한다.
 */
import { create } from 'zustand';
import { toast, useApp } from '../store';
import type { Trip } from '../types';
import { setAIProxy } from './ai';
import { loadGoogleServer } from './gquota';
import { merge3 } from './merge';
import { getMe, setMe } from './me';
import { nav } from '../hooks/useHash';

type Mode = 'checking' | 'local' | 'shared';

interface SyncState {
  mode: Mode;
  /** 서버가 입장 코드를 요구하는지 */
  needCode: boolean;
  /** 서버에서 일정을 받아왔는지 (이름·코드 확인 완료) */
  joined: boolean;
  /** 이름/코드 입력이 필요한 이유 (틀린 코드 등) */
  joinError: string;
  online: boolean;
  /** 아직 서버에 저장되지 않은 여행 수 */
  pending: number;
  ai: boolean;
  aiModel: string;
  /** 서버에 Grok(xAI) 키가 있어 X·웹 실시간 검색을 쓸 수 있는지 */
  grok: boolean;
  grokModel: string;
  set: (p: Partial<SyncState>) => void;
}

export const useSync = create<SyncState>((set) => ({
  mode: 'checking',
  needCode: false,
  joined: false,
  joinError: '',
  online: true,
  pending: 0,
  ai: false,
  aiModel: '',
  grok: false,
  grokModel: '',
  set: (p) => set(p),
}));

const S = () => useSync.getState();
const cid = crypto.randomUUID().slice(0, 8);

/* ---------------- 서버에 있는 마지막 상태 (병합 기준) ---------------- */

const BASE_KEY = 'trip-planner-sync';
/** 여행별로 마지막으로 서버와 맞춘 내용과 버전 */
const server = new Map<string, { trip: Trip; version: number }>();
try {
  const saved = JSON.parse(localStorage.getItem(BASE_KEY) || '{}') as Record<string, { trip: Trip; version: number }>;
  for (const [id, v] of Object.entries(saved)) server.set(id, v);
} catch {
  /* 무시 */
}
let baseTimer = 0;
const persistBase = () => {
  clearTimeout(baseTimer);
  baseTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(BASE_KEY, JSON.stringify(Object.fromEntries(server)));
    } catch {
      /* 용량 초과 등: 다음 접속 때 서버 내용을 기준으로 맞춘다 */
    }
  }, 1000);
};
const setServer = (id: string, trip: Trip, version: number) => {
  const cur = server.get(id);
  if (cur && cur.version > version) return;
  server.set(id, { trip, version });
  persistBase();
};

/* ---------------- 요청 ---------------- */

const headers = () => ({
  'content-type': 'application/json',
  'x-trip-code': getMe().code,
  'x-client-id': cid,
  'x-user-name': encodeURIComponent(getMe().name),
});

class Unauthorized extends Error {}

const api = async (path: string, init?: RequestInit) => {
  const r = await fetch(path, { ...init, headers: headers(), cache: 'no-store' });
  if (r.status === 401) throw new Unauthorized();
  return r;
};

/* ---------------- 로컬 스토어 반영 ---------------- */

let applying = false;
const applyRemote = (fn: (trips: Trip[]) => Trip[]) => {
  applying = true;
  try {
    useApp.setState((s) => ({ trips: fn(s.trips) }));
  } finally {
    applying = false;
  }
};
const localTrip = (id: string) => useApp.getState().trips.find((t) => t.id === id);

/* ---------------- 보내기 ---------------- */

const timers = new Map<string, number>();
const inflight = new Set<string>();
const retryDelay = new Map<string, number>();

const updatePending = () => {
  const ids = new Set([...timers.keys(), ...inflight]);
  S().set({ pending: ids.size });
};

const schedule = (id: string, delay = 600) => {
  clearTimeout(timers.get(id));
  timers.set(
    id,
    window.setTimeout(() => {
      timers.delete(id);
      void push(id);
    }, delay),
  );
  updatePending();
};

const push = async (id: string): Promise<void> => {
  if (inflight.has(id)) return schedule(id);
  const local = localTrip(id);
  if (!local) return updatePending();
  const base = server.get(id);
  if (base && base.trip === local) return updatePending();
  inflight.add(id);
  updatePending();
  let again = false;
  try {
    const r = await api(`/api/trips/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ trip: local, baseVersion: base?.version ?? 0 }),
    });
    if (r.status === 409) {
      const j = (await r.json()) as { trip: Trip | null; version: number };
      if (!j.trip) {
        // 다른 사람이 지운 여행
        server.delete(id);
        persistBase();
        applyRemote((ts) => ts.filter((t) => t.id !== id));
        toast('다른 사람이 이 여행을 삭제했어요', 'info');
        if (location.hash.includes(id)) nav('/');
        return;
      }
      const cur = localTrip(id) ?? local;
      const merged = merge3(base?.trip ?? j.trip, cur, j.trip);
      setServer(id, j.trip, j.version);
      applyRemote((ts) => ts.map((t) => (t.id === id ? merged : t)));
      again = true;
    } else if (r.ok) {
      const j = (await r.json()) as { version: number };
      setServer(id, local, j.version);
      retryDelay.delete(id);
      if (localTrip(id) !== local) again = true; // 보내는 사이 또 고침
      S().set({ online: true });
    } else {
      throw new Error(`HTTP ${r.status}`);
    }
  } catch (e) {
    if (e instanceof Unauthorized) return onUnauthorized();
    // 오프라인 등: 조금씩 늦춰 가며 다시 시도
    const d = Math.min((retryDelay.get(id) ?? 1500) * 2, 30000);
    retryDelay.set(id, d);
    S().set({ online: false });
    inflight.delete(id);
    schedule(id, d);
    return;
  } finally {
    inflight.delete(id);
    updatePending();
  }
  if (again) schedule(id, 0);
};

const pushDelete = async (id: string) => {
  try {
    await api(`/api/trips/${encodeURIComponent(id)}`, { method: 'DELETE' });
    server.delete(id);
    persistBase();
  } catch (e) {
    if (e instanceof Unauthorized) return onUnauthorized();
    window.setTimeout(() => void pushDelete(id), 5000);
  }
};

/* ---------------- 받기 ---------------- */

// 장소·일정 등 사람이 고친 내용이 바뀌었는지 (경로 계산 캐시 같은 건 알리지 않음)
const meaningful = (t?: Trip) => (t ? JSON.stringify([t.title, t.days, t.wishlist, t.expenses, t.checklist, t.reservations, t.notes, t.startDate, t.endDate]) : '');
const lastNotice = new Map<string, number>();
const notify = (by: string, text: string) => {
  if (!by || by === getMe().name) return;
  const k = by + text;
  if (Date.now() - (lastNotice.get(k) ?? 0) < 20000) return;
  lastNotice.set(k, Date.now());
  toast(`${by}님이 ${text}`, 'info');
};

const onRemoteTrip = (id: string, version: number, trip: Trip, by: string) => {
  const base = server.get(id);
  if (base && base.version >= version) return;
  const local = localTrip(id);
  const changed = meaningful(base?.trip ?? local) !== meaningful(trip);
  setServer(id, trip, version);
  if (!local) {
    applyRemote((ts) => [trip, ...ts]);
    notify(by, `'${trip.title}' 여행을 만들었어요`);
    return;
  }
  const clean = base && local === base.trip && !inflight.has(id) && !timers.has(id);
  if (clean) {
    applyRemote((ts) => ts.map((t) => (t.id === id ? trip : t)));
  } else {
    const merged = merge3(base?.trip ?? trip, local, trip);
    applyRemote((ts) => ts.map((t) => (t.id === id ? merged : t)));
    schedule(id);
  }
  if (changed) notify(by, `'${trip.title}' 일정을 고쳤어요`);
};

const onRemoteDelete = (id: string, by: string) => {
  const t = localTrip(id);
  server.delete(id);
  persistBase();
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (!t) return;
  applyRemote((ts) => ts.filter((x) => x.id !== id));
  notify(by, `'${t.title}' 여행을 삭제했어요`);
  if (location.hash.includes(id)) nav('/');
};

/** 서버의 전체 여행을 받아 로컬과 맞춘다 (처음 접속, 다시 연결될 때) */
const loadAll = async () => {
  const r = await api('/api/trips');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()) as { trips: { trip: Trip; version: number }[] };
  const remote = new Map(j.trips.map((x) => [x.trip.id, x]));
  const toPush: string[] = [];
  applyRemote((local) => {
    const out: Trip[] = [];
    const localMap = new Map(local.map((t) => [t.id, t]));
    for (const { trip, version } of j.trips) {
      const l = localMap.get(trip.id);
      const base = server.get(trip.id);
      if (l && base && JSON.stringify(l) !== JSON.stringify(base.trip)) {
        // 오프라인에서 고친 내용이 있다
        out.push(base.version === version ? l : merge3(base.trip, l, trip));
        toPush.push(trip.id);
      } else out.push(trip);
      server.set(trip.id, { trip, version });
    }
    for (const l of local) {
      if (remote.has(l.id)) continue;
      if (server.has(l.id)) {
        server.delete(l.id); // 서버에서 지워진 여행
        continue;
      }
      out.push(l); // 이 기기에서만 만든 여행 → 올린다
      toPush.push(l.id);
    }
    // 서버 순서(최근 수정순)에 맞춰 정렬
    return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  });
  for (const id of [...server.keys()]) if (!remote.has(id) && !localTrip(id)) server.delete(id);
  persistBase();
  toPush.forEach((id) => schedule(id, 100));
  S().set({ online: true });
};

/* ---------------- 연결 ---------------- */

let es: EventSource | null = null;
let wasDown = false;

const connectEvents = () => {
  es?.close();
  es = new EventSource(`/api/events?cid=${cid}&code=${encodeURIComponent(getMe().code)}`);
  es.onmessage = (e) => {
    try {
      const ev = JSON.parse(e.data);
      if (ev.type === 'trip') onRemoteTrip(ev.id, ev.version, ev.trip, ev.by);
      else if (ev.type === 'delete') onRemoteDelete(ev.id, ev.by);
    } catch {
      /* 무시 */
    }
  };
  es.onopen = () => {
    S().set({ online: true });
    if (wasDown) {
      wasDown = false;
      loadAll().catch(() => {});
    }
  };
  es.onerror = () => {
    wasDown = true;
    S().set({ online: false });
  };
};

let watching = false;
const watchLocal = () => {
  if (watching) return;
  watching = true;
  useApp.subscribe((st, prev) => {
    if (applying || st.trips === prev.trips || !S().joined) return;
    const before = new Map(prev.trips.map((t) => [t.id, t]));
    for (const t of st.trips) if (before.get(t.id) !== t) schedule(t.id);
    const now = new Set(st.trips.map((t) => t.id));
    for (const t of prev.trips) {
      if (now.has(t.id)) continue;
      clearTimeout(timers.get(t.id));
      timers.delete(t.id);
      if (server.has(t.id)) void pushDelete(t.id);
    }
    updatePending();
  });
  // 휴대폰에서 앱을 다시 열면 바로 맞춘다
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !S().joined) return;
    if (!es || es.readyState === EventSource.CLOSED) connectEvents();
    loadAll().catch(() => {});
  });
  window.addEventListener('online', () => S().joined && loadAll().catch(() => {}));
};

const onUnauthorized = () => {
  es?.close();
  S().set({ joined: false, joinError: '입장 코드가 맞지 않아요. 초대 링크를 다시 확인해 주세요.' });
};

let firstJoin = true;
/** 서버에 함께 쓰는 구글 지도 키가 있는지 (입장한 뒤 한 번 받아 온다) */
let googleOffered = false;
const start = async () => {
  const me = getMe();
  if (!me.name || (S().needCode && !me.code)) return; // 이름/코드 입력을 기다린다
  try {
    await loadAll();
  } catch (e) {
    if (e instanceof Unauthorized) return onUnauthorized();
    // 서버에 잠시 못 붙음: 저장된 내용으로 보여주고 다시 시도
    S().set({ online: false, joined: true });
    watchLocal();
    window.setTimeout(() => void start(), 5000);
    return;
  }
  S().set({ joined: true, joinError: '' });
  watchLocal();
  connectEvents();
  if (googleOffered) {
    googleOffered = false;
    // 함께 쓰는 구글 지도 키 받기 → 지도 설정을 쓰는 화면들을 다시 그린다
    void loadGoogleServer(() => ({ 'x-trip-code': getMe().code })).then((ok) => ok && useApp.setState((s) => ({ settings: { ...s.settings } })));
  }
  // 여행이 하나뿐이면 처음 열 때 바로 그 일정을 보여준다
  if (firstJoin) {
    firstJoin = false;
    const trips = useApp.getState().trips;
    if (trips.length === 1 && (location.hash === '' || location.hash === '#/' || location.hash === '#')) nav(`/trip/${trips[0].id}`);
  }
};

/** 처음 이름(과 입장 코드)을 정할 때 */
export const join = async (name: string, code?: string) => {
  setMe({ name: name.trim().slice(0, 20), ...(code !== undefined ? { code: code.trim() } : {}) });
  S().set({ joinError: '' });
  await start();
  return S().joined;
};

/** 이름만 바꾸기 (이미 참여한 뒤) */
export const rename = (name: string) => setMe({ name: name.trim().slice(0, 20) });

export const inviteLink = () => `${location.origin}${location.pathname}#/join/${encodeURIComponent(getMe().code)}`;

/** 입장 코드·이름을 붙여 공유 서버 API를 부른다 (Grok 등) */
export const serverFetch = (path: string, init?: RequestInit) => api(path, init);

/** 휴대폰 캘린더 구독 주소 (서버가 일정을 .ics로 내보낸다. 일정이 바뀌면 캘린더도 따라 바뀐다) */
export const calendarFeed = async (tripId: string) => {
  const r = await api(`/api/cal-link?trip=${encodeURIComponent(tripId)}`);
  if (!r.ok) throw new Error(r.status === 404 ? '일정이 아직 서버에 올라가지 않았어요. 잠시 뒤 다시 열어 주세요.' : '캘린더 주소를 만들지 못했어요.');
  const { path } = (await r.json()) as { path: string };
  const https = `${location.origin}${path}`;
  const webcal = https.replace(/^https?:/, 'webcal:');
  return { https, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` };
};

/** 앱 시작 시 한 번 */
let initOnce: Promise<void> | null = null;
export const initSync = () => (initOnce ??= initSyncImpl());
const initSyncImpl = async () => {
  // 초대 링크(#/join/코드)로 들어온 경우 코드를 저장하고 주소를 정리
  const m = location.hash.match(/^#\/join\/([^/?#]+)/);
  if (m) {
    setMe({ code: decodeURIComponent(m[1]) });
    history.replaceState(null, '', `${location.pathname}#/`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  let cfg: { shared?: boolean; needCode?: boolean; ai?: boolean; aiModel?: string; google?: boolean; grok?: boolean; grokModel?: string } | null = null;
  try {
    const r = await fetch('/api/config', { cache: 'no-store' });
    if (r.ok && (r.headers.get('content-type') || '').includes('json')) cfg = await r.json();
  } catch {
    /* 서버 없음 */
  }
  if (!cfg?.shared) {
    S().set({ mode: 'local' });
    return;
  }
  S().set({ mode: 'shared', needCode: !!cfg.needCode, ai: !!cfg.ai, aiModel: cfg.aiModel || '', grok: !!cfg.grok, grokModel: cfg.grokModel || '' });
  googleOffered = !!cfg.google;
  if (cfg.ai) {
    setAIProxy({ base: `${location.origin}/api/ai`, headers: () => ({ 'x-trip-code': getMe().code }) });
    // AI 사용 가능 여부가 바뀌었으니 설정을 쓰는 화면들을 다시 그리게 한다
    useApp.setState((s) => ({ settings: { ...s.settings } }));
  }
  await start();
};
