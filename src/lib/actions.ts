import { toast, useApp, useUI } from '../store';
import type { Place, Trip } from '../types';
import { enrichPlace } from './osm';
import { findPlace } from './trip';
import { absorbMoves } from './moves';
import { dDay, diffDays, today, uid } from './utils';

const store = () => useApp.getState();

export const addPlace = (tripId: string, place: Place, dayIndex: number, opts?: { silent?: boolean; index?: number }) => {
  const p: Place & { _wikidata?: string } = { ...place, id: uid() };
  delete p._wikidata; // 검색 결과에만 붙는 임시 값
  store().updateTrip(tripId, (t) => {
    const list = dayIndex >= 0 ? t.days[dayIndex]?.places : t.wishlist;
    if (!list) return;
    if (opts?.index != null) list.splice(opts.index, 0, p);
    else list.push(p);
    absorbMoves(t);
  });
  if (!opts?.silent) {
    toast(`${dayIndex >= 0 ? `${dayIndex + 1}일차` : '가고 싶은 곳'}에 추가했어요`, 'success', {
      label: '실행취소',
      run: () => store().undo(tripId),
    });
  }
  return p;
};

const DETAIL_KEYS = ['address', 'hours', 'periods', 'website', 'phone', 'photoUrl', 'summary'] as const;
/** 상세를 다 불러오기 전에 넣은 장소: 영업시간·연락처·사진이 도착하면 비어 있는 칸만 채운다 */
export const fillDetails = (tripId: string, p: Place) => {
  if (!p.osmId) return;
  void enrichPlace(p).then((full) => {
    const now = store().trips.find((t) => t.id === tripId);
    const cur = now && findPlace(now, p.id)?.place;
    const missing = cur ? DETAIL_KEYS.filter((k) => cur[k] == null && full[k] != null) : [];
    if (!missing.length) return;
    store().updateTrip(
      tripId,
      (t) => {
        const f = findPlace(t, p.id);
        if (f) for (const k of missing) Object.assign(f.place, { [k]: full[k] });
      },
      { undoable: false },
    );
  });
};

export const removePlace = (tripId: string, placeId: string) => {
  let name = '';
  store().updateTrip(tripId, (t) => {
    const f = findPlace(t, placeId);
    if (!f) return;
    name = f.place.name;
    f.container.splice(f.index, 1);
  });
  const ui = useUI.getState();
  if (ui.selectedPlaceId === placeId) ui.set({ selectedPlaceId: null });
  toast(`'${name}' 삭제됨`, 'info', { label: '실행취소', run: () => store().undo(tripId) });
};

/** dayIndex -1 = 위시리스트 */
export const movePlace = (tripId: string, placeId: string, toDay: number, toIndex?: number) => {
  store().updateTrip(tripId, (t) => {
    const f = findPlace(t, placeId);
    if (!f) return;
    const [p] = f.container.splice(f.index, 1);
    const target = toDay >= 0 ? t.days[toDay].places : t.wishlist;
    if (toIndex == null || toIndex > target.length) target.push(p);
    else target.splice(toIndex, 0, p);
  });
};

export const updatePlace = (tripId: string, placeId: string, patch: Partial<Place>) => {
  store().updateTrip(tripId, (t) => {
    const f = findPlace(t, placeId);
    if (f) Object.assign(f.place, patch);
  });
};

/** 새 장소를 넣을 기본 일차: 선택된 날 → 여행 중이면 오늘 → 1일차 */
export const defaultDayIndex = (t: Trip) => {
  const sel = useUI.getState().selectedDay;
  if (sel != null && sel < t.days.length) return sel;
  if (dDay(t.startDate, t.endDate).state === 'ongoing') return Math.min(t.days.length - 1, diffDays(t.startDate, today()));
  return 0;
};
