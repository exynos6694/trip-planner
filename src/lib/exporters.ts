import LZString from 'lz-string';
import type { Settings, Trip } from '../types';
import { computeDay } from './schedule';
import { buildICS } from './ics';
import { addDays, download } from './utils';
import { normalizeTrip } from './trip';

/* ---------- 공유 링크 ---------- */

/** 링크용으로 가볍게: 사진·경로·채팅 제거 */
export const slimTrip = (t: Trip): Partial<Trip> => {
  const strip = (p: Trip['wishlist'][number]) => {
    const { photoUrl: _a, periods: _b, ...rest } = p;
    void _a;
    void _b;
    return rest;
  };
  return {
    ...t,
    legs: {},
    chat: [],
    coverUrl: undefined,
    days: t.days.map((d) => ({ ...d, places: d.places.map(strip) })),
    wishlist: t.wishlist.map(strip),
  };
};

const base = () => `${location.origin}${location.pathname}`;

export const shareLink = (t: Trip) =>
  `${base()}#/import/${LZString.compressToEncodedURIComponent(JSON.stringify(slimTrip(t)))}`;

export const decodeShared = (data: string): Trip | null => {
  try {
    const json = LZString.decompressFromEncodedURIComponent(data);
    if (!json) return null;
    return normalizeTrip(JSON.parse(json));
  } catch {
    return null;
  }
};

/** 다른 기기로 설정(키 포함) 옮기기 */
export const settingsLink = (s: Settings) =>
  `${base()}#/setup/${LZString.compressToEncodedURIComponent(JSON.stringify(s))}`;

export const decodeSettings = (data: string): Partial<Settings> | null => {
  try {
    const json = LZString.decompressFromEncodedURIComponent(data);
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
};

/* ---------- 파일 ---------- */

export const exportTripsJSON = (trips: Trip[], filename = 'trips') => {
  download(
    `${filename}-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ app: 'trip-planner', version: 1, trips }, null, 2),
  );
};

export const parseImportFile = async (file: File): Promise<Trip[]> => {
  const text = await file.text();
  const j = JSON.parse(text);
  const arr: Partial<Trip>[] = Array.isArray(j) ? j : Array.isArray(j.trips) ? j.trips : [j];
  return arr.map(normalizeTrip);
};

/* ---------- 캘린더 (.ics) ---------- */

export const exportICS = (t: Trip) => download(`${t.title}.ics`, buildICS(t, { codes: true }), 'text/calendar');

/* ---------- 텍스트 ---------- */

export const tripAsText = (t: Trip) => {
  const out: string[] = [`✈️ ${t.title}`, `${t.startDate} ~ ${t.endDate} · ${t.destination.name}`, ''];
  t.days.forEach((d, i) => {
    const sch = computeDay(t, d, i);
    out.push(`📅 ${i + 1}일차 (${addDays(t.startDate, i)})${d.title ? ` ${d.title}` : ''}`);
    sch.stops.forEach((s) => {
      const h = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
      out.push(`  ${h(s.arrive)} ${s.place.name}${s.place.memo ? ` - ${s.place.memo}` : ''}`);
    });
    if (!sch.stops.length) out.push('  (미정)');
    out.push('');
  });
  return out.join('\n');
};
