import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { produce } from 'immer';
import type { Expense, Place, Settings, Trip } from './types';
import { takeShared } from './lib/shareIn';
import { stampAuthors } from './lib/me';
import { undoMerge } from './lib/merge';
import { gCapped, setGoogleActiveCheck, useGServer } from './lib/gquota';

export const DEFAULT_MODELS: Settings['aiModels'] = {
  baze: 'claude-sonnet-5-5',
  anthropic: 'claude-opus-5-5',
  openai: 'gpt-5-mini',
  gemini: 'gemini-2.5-flash',
  custom: '',
};

const DEFAULT_SETTINGS: Settings = {
  mapEngine: 'free',
  mapsKey: '',
  mapId: '',
  theme: 'system',
  homeCurrency: 'KRW',
  defaultMode: 'TRANSIT',
  defaultDuration: 60,
  aiProvider: 'baze',
  aiKeys: { baze: '', anthropic: '', openai: '', gemini: '', custom: '' },
  aiModels: { ...DEFAULT_MODELS },
  customBaseUrl: '',
  claudeEffort: '',
};

/** 브라우저 저장 공간이 가득 차도 앱이 멈추지 않게 한다 (함께 쓰기에서는 서버에 저장되므로 안내만 한다) */
let storageWarned = false;
const safeStorage = {
  getItem: (k: string) => localStorage.getItem(k),
  removeItem: (k: string) => localStorage.removeItem(k),
  setItem: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      if (storageWarned) return;
      storageWarned = true;
      toast('이 브라우저의 저장 공간이 가득 찼어요. AI 대화를 지우거나 안 쓰는 여행을 정리해 주세요.', 'error');
    }
  },
};

interface UndoEntry {
  tripId: string;
  snapshot: Trip;
  /** 내 변경이 끝난 직후의 모습. 실행취소는 snapshot↔after 사이의 차이만 되돌린다 */
  after: Trip;
  at: number;
}

interface AppState {
  trips: Trip[];
  settings: Settings;
  past: UndoEntry[];
  addTrip: (t: Trip) => void;
  updateTrip: (id: string, recipe: (t: Trip) => void, opts?: { undoable?: boolean }) => void;
  deleteTrip: (id: string) => void;
  undo: (tripId: string) => boolean;
  setSettings: (patch: Partial<Settings>) => void;
  replaceAll: (trips: Trip[]) => void;
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      trips: [],
      settings: DEFAULT_SETTINGS,
      past: [],
      addTrip: (t) => set((s) => ({ trips: [produce(t, (d) => stampAuthors(undefined, d)), ...s.trips] })),
      updateTrip: (id, recipe, opts) => {
        const { trips, past } = get();
        const idx = trips.findIndex((t) => t.id === id);
        if (idx < 0) return;
        const prev = trips[idx];
        const next = produce(prev, (d) => {
          recipe(d);
          stampAuthors(prev, d);
        });
        if (next === prev) return;
        const nextTrips = trips.slice();
        nextTrips[idx] = opts?.undoable === false ? next : { ...next, updatedAt: Date.now() };
        let nextPast = past;
        if (opts?.undoable !== false) {
          const last = past[past.length - 1];
          // 연속 타이핑 등은 하나의 실행취소 단위로 묶는다
          if (!last || last.tripId !== id || Date.now() - last.at > 1200) {
            nextPast = [...past.slice(-49), { tripId: id, snapshot: prev, after: next, at: Date.now() }];
          } else {
            nextPast = [...past.slice(0, -1), { ...last, after: next, at: Date.now() }];
          }
        }
        set({ trips: nextTrips, past: nextPast });
      },
      deleteTrip: (id) => set((s) => ({ trips: s.trips.filter((t) => t.id !== id) })),
      undo: (tripId) => {
        const { past, trips } = get();
        for (let i = past.length - 1; i >= 0; i--) {
          if (past[i].tripId === tripId) {
            // 통째로 되살리지 않고, 내가 바꾼 부분만 되돌린다 (그 뒤 다른 사람이 고친 내용은 그대로 둔다)
            const { snapshot, after } = past[i];
            set({
              trips: trips.map((t) => (t.id === tripId ? undoMerge(snapshot, after, t) : t)),
              past: past.filter((_, j) => j !== i),
            });
            return true;
          }
        }
        return false;
      },
      setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      replaceAll: (trips) => set({ trips, past: [] }),
    }),
    {
      name: 'trip-planner-v1',
      storage: createJSONStorage(() => safeStorage),
      partialize: (s) => ({ trips: s.trips, settings: s.settings }),
      merge: (persisted, current) => {
        const p = (persisted || {}) as Partial<AppState>;
        return {
          ...current,
          trips: p.trips ?? current.trips,
          settings: {
            ...DEFAULT_SETTINGS,
            // 예전 버전에서 구글 키를 넣어 둔 사용자는 계속 구글 지도
            ...(p.settings && !p.settings.mapEngine && p.settings.mapsKey ? { mapEngine: 'google' as const } : {}),
            ...(p.settings || {}),
            // AI를 아직 하나도 설정하지 않았다면 기본 제공자(BAZE)로
            ...(p.settings && !Object.values(p.settings.aiKeys || {}).some(Boolean) && !p.settings.customBaseUrl ? { aiProvider: 'baze' as const } : {}),
            aiKeys: { ...DEFAULT_SETTINGS.aiKeys, ...(p.settings?.aiKeys || {}) },
            aiModels: { ...DEFAULT_SETTINGS.aiModels, ...(p.settings?.aiModels || {}) },
          },
        };
      },
    },
  ),
);

export const useTrip = (id?: string) => useApp((s) => s.trips.find((t) => t.id === id));

const envMapsKey = () => (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string) || '';
/** 쓸 구글 지도 키: 각자 넣은 키 → .env 키 → 서버가 나눠 준 함께 쓰는 키 */
export const mapsKeyOf = (s: Settings) => s.mapsKey || envMapsKey() || useGServer.getState().key || '';
/** 서버가 나눠 준 키를 쓰는 중인지 (무료 한도를 세는 대상) */
export const usingServerMaps = (s: Settings) => !s.mapsKey && !envMapsKey() && !!useGServer.getState().key;
/** 화면에 보여줄 지도 선택: 서버 키가 있으면 직접 바꾸기 전까지 구글 */
export const engineOf = (s: Settings): Settings['mapEngine'] => (usingServerMaps(s) && !s.mapEngineSet ? 'google' : s.mapEngine);
/** 구글 지도를 실제로 불러올지 (구글 선택 + 키 있음 + 서버 키라면 이번 달 지도 한도 안) */
export const googleEnabledOf = (s: Settings) => engineOf(s) === 'google' && !!mapsKeyOf(s) && !(usingServerMaps(s) && gCapped('map'));
setGoogleActiveCheck(() => usingServerMaps(useApp.getState().settings) && googleEnabledOf(useApp.getState().settings));
export const mapIdOf = (s: Settings) => s.mapId || (import.meta.env.VITE_GOOGLE_MAP_ID as string) || 'DEMO_MAP_ID';

/* ---------------- 화면 상태 (저장 안 함) ---------------- */

export type MobileTab = 'plan' | 'map' | 'budget' | 'check' | 'more';

interface UIState {
  /** null = 전체 일정 */
  selectedDay: number | null;
  selectedPlaceId: string | null;
  /** 검색/지도 클릭으로 고른, 아직 추가 안 된 장소 */
  preview: Place | null;
  nearby: Place[];
  nearbyLabel: string;
  mobileTab: MobileTab;
  chatOpen: boolean;
  focus: { lat: number; lng: number; zoom?: number; n: number } | null;
  myLocation: { lat: number; lng: number } | null;
  /** 지출 창에 띄운 지출 (id가 비어 있으면 새 지출). 경비 탭·여행 중 화면·교통패스·예약이 같은 창을 쓴다 */
  expense: Expense | null;
  /** 다른 앱에서 '공유'로 보낸 글 (구글 지도 링크). 여행 화면이 열리면 풀고 비운다 */
  incoming: string | null;
  /** 접었다 폈다 한 일차 (day.id → 접힘). 탭을 옮겨도 그대로 둔다 */
  collapsed: Record<string, boolean>;
  /** '전체 보기' 요청 횟수 (지도 엔진이 구독) */
  fitN: number;
  set: (p: Partial<Omit<UIState, 'set' | 'focusOn' | 'requestFit'>>) => void;
  focusOn: (lat: number, lng: number, zoom?: number) => void;
  requestFit: () => void;
}

export const useUI = create<UIState>()((set, get) => ({
  selectedDay: null,
  selectedPlaceId: null,
  preview: null,
  nearby: [],
  nearbyLabel: '',
  mobileTab: 'plan',
  chatOpen: false,
  focus: null,
  myLocation: null,
  expense: null,
  incoming: takeShared(),
  collapsed: {},
  fitN: 0,
  set: (p) => set(p),
  focusOn: (lat, lng, zoom) => set({ focus: { lat, lng, zoom, n: (get().focus?.n ?? 0) + 1 } }),
  requestFit: () => set({ fitN: get().fitN + 1 }),
}));

/** 지출 창을 연다 */
export const openExpense = (expense: Expense) => useUI.getState().set({ expense });

/* ---------------- 토스트 ---------------- */

interface ToastState {
  items: { id: number; text: string; kind: 'info' | 'error' | 'success'; action?: { label: string; run: () => void } }[];
  push: (text: string, kind?: 'info' | 'error' | 'success', action?: { label: string; run: () => void }) => void;
  remove: (id: number) => void;
}

export const useToast = create<ToastState>()((set, get) => ({
  items: [],
  push: (text, kind = 'info', action) => {
    const id = Date.now() + Math.random();
    set({ items: [...get().items.slice(-3), { id, text, kind, action }] });
    setTimeout(() => get().remove(id), action ? 6000 : 3200);
  },
  remove: (id) => set({ items: get().items.filter((i) => i.id !== id) }),
}));

export const toast = (text: string, kind?: 'info' | 'error' | 'success', action?: { label: string; run: () => void }) =>
  useToast.getState().push(text, kind, action);

/* ---------------- 구글 지도 로딩 상태 ---------------- */

interface MapsState {
  status: 'off' | 'loading' | 'ready' | 'error';
  error?: string;
  set: (p: Partial<Omit<MapsState, 'set'>>) => void;
}

export const useMaps = create<MapsState>()((set) => ({
  status: 'off',
  set: (p) => set(p),
}));
