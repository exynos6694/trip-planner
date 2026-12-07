import type { Leg, Place, TravelMode } from '../types';

export interface LatLng {
  lat: number;
  lng: number;
}

export const haversine = (a: LatLng, b: LatLng) => {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

const SPEED_KMH: Record<TravelMode, number> = { WALK: 4.5, BICYCLE: 14, DRIVE: 30, TRANSIT: 20 };

/** 구글 경로를 못 받았을 때 직선거리 기반 추정 */
export const estimateLeg = (a: LatLng, b: LatLng, mode: TravelMode): Leg => {
  const straight = haversine(a, b);
  const dist = straight * (mode === 'WALK' ? 1.25 : 1.35);
  const km = dist / 1000;
  // 먼 거리일수록 급행·고속도로를 쓰므로 평균 속도를 높인다
  let speed = SPEED_KMH[mode];
  if (mode === 'TRANSIT') speed = km < 5 ? 15 : km < 20 ? 25 : 45;
  if (mode === 'DRIVE') speed = km < 10 ? 25 : km < 50 ? 45 : 70;
  let sec = (km / speed) * 3600;
  if (mode === 'TRANSIT') sec += 6 * 60; // 대기·환승
  if (mode === 'DRIVE') sec += 3 * 60; // 주차 등
  return { durationSec: Math.round(sec), distanceM: Math.round(dist), source: 'estimate', at: Date.now() };
};

export const legKey = (a: LatLng, b: LatLng, mode: TravelMode) =>
  `${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}|${mode}`;

/* ------------- Google encoded polyline ------------- */

export const encodePolyline = (pts: LatLng[]) => {
  let out = '';
  let pLat = 0;
  let pLng = 0;
  const enc = (v: number) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return s + String.fromCharCode(v + 63);
  };
  for (const p of pts) {
    const lat = Math.round(p.lat * 1e5);
    const lng = Math.round(p.lng * 1e5);
    out += enc(lat - pLat) + enc(lng - pLng);
    pLat = lat;
    pLng = lng;
  }
  return out;
};

export const decodePolyline = (str: string): LatLng[] => {
  const pts: LatLng[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let shift = 0;
      let result = 0;
      let b: number;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (which === 0) lat += d;
      else lng += d;
    }
    pts.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return pts;
};

/** 경로가 너무 길면 점을 솎아낸다 (저장 용량 절약) */
export const simplify = (pts: LatLng[], max = 400) => {
  if (pts.length <= max) return pts;
  const step = pts.length / max;
  const out: LatLng[] = [];
  for (let i = 0; i < max; i++) out.push(pts[Math.floor(i * step)]);
  out.push(pts[pts.length - 1]);
  return out;
};

/* ------------- 동선 최적화 (최근접 이웃 + 2-opt) ------------- */

export const optimizeOrder = (places: Place[], opts: { keepFirst: boolean; keepLast: boolean }) => {
  const n = places.length;
  if (n <= 3) return places;
  const dist = (i: number, j: number) => haversine(places[i], places[j]);
  const start = opts.keepFirst ? 0 : findWestmost(places);
  const endFixed = opts.keepLast ? n - 1 : -1;

  // 최근접 이웃
  const visited = new Set([start]);
  if (endFixed >= 0) visited.add(endFixed);
  const route = [start];
  while (visited.size < n) {
    const last = route[route.length - 1];
    let best = -1;
    let bestD = Infinity;
    for (let j = 0; j < n; j++) {
      if (visited.has(j)) continue;
      const d = dist(last, j);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    route.push(best);
    visited.add(best);
  }
  if (endFixed >= 0) route.push(endFixed);

  // 2-opt
  const lo = 1;
  const hi = endFixed >= 0 ? route.length - 2 : route.length - 1;
  const total = (r: number[]) => r.slice(1).reduce((s, v, i) => s + dist(r[i], v), 0);
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = lo; i < hi; i++) {
      for (let k = i + 1; k <= hi; k++) {
        const next = [...route.slice(0, i), ...route.slice(i, k + 1).reverse(), ...route.slice(k + 1)];
        if (total(next) + 1 < total(route)) {
          route.splice(0, route.length, ...next);
          improved = true;
        }
      }
    }
  }
  return route.map((i) => places[i]);
};

const findWestmost = (places: Place[]) => {
  let idx = 0;
  places.forEach((p, i) => {
    if (p.lng < places[idx].lng) idx = i;
  });
  return idx;
};

export const totalDistance = (places: LatLng[]) =>
  places.slice(1).reduce((s, p, i) => s + haversine(places[i], p), 0);

export const centerOf = (pts: LatLng[]): LatLng | null => {
  if (!pts.length) return null;
  return {
    lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length,
    lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length,
  };
};
