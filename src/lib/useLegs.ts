import { useEffect, useRef } from 'react';
import type { Trip, TravelMode } from '../types';
import { useApp } from '../store';
import { legKey, type LatLng } from './geo';
import { computeLeg } from './google';
import { modeOf } from './schedule';

interface Job {
  key: string;
  a: LatLng;
  b: LatLng;
  mode: TravelMode;
}

/**
 * 일정에 있는 모든 구간의 실제 이동시간을 백그라운드에서 계산해 캐시에 저장.
 * google=false(무료 지도)면 도보·자전거·자동차만 OSRM으로 계산하고, 대중교통은 추정/AI 안내를 쓴다.
 */
export const useLegComputer = (trip: Trip | undefined, google: boolean, enabled = true) => {
  const updateTrip = useApp((s) => s.updateTrip);
  const inflight = useRef(new Set<string>());

  useEffect(() => {
    if (!trip || !enabled) return;
    const jobs: Job[] = [];
    const used = new Set<string>();
    for (const d of trip.days) {
      d.places.forEach((p, i) => {
        const n = d.places[i + 1];
        if (!n) return;
        const mode = modeOf(trip, p);
        const key = legKey(p, n, mode);
        used.add(key);
        if (!google && mode === 'TRANSIT') return;
        if (!trip.legs[key] && !inflight.current.has(key)) jobs.push({ key, a: p, b: n, mode });
      });
    }
    // 캐시가 너무 커지면 안 쓰는 구간 정리
    const keys = Object.keys(trip.legs);
    if (keys.length > 300) {
      updateTrip(
        trip.id,
        (t) => {
          for (const k of keys) if (!used.has(k)) delete t.legs[k];
        },
        { undoable: false },
      );
    }
    if (!jobs.length) return;
    jobs.forEach((j) => inflight.current.add(j.key));
    const queue = [...jobs];
    const tripId = trip.id;
    const worker = async () => {
      while (queue.length) {
        const job = queue.shift()!;
        try {
          const leg = await computeLeg(job.a, job.b, job.mode);
          updateTrip(
            tripId,
            (t) => {
              t.legs[job.key] = leg;
            },
            { undoable: false },
          );
        } finally {
          inflight.current.delete(job.key);
        }
      }
    };
    void Promise.all(google ? [worker(), worker(), worker()] : [worker(), worker()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.days, trip?.defaultMode, trip?.legs, google, enabled]);
};
