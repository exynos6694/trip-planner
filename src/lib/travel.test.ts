import { describe, expect, it } from 'vitest';
import type { Trip } from '../types';
import { createTrip, makePlace } from './trip';
import { computeDay } from './schedule';
import { nowStatus, todayReservations } from './today';
import { cacheKeyOf, offlineTransform, planTiles, tileOf, tilesSignature, tripTiles } from './offlineMap';

const trip = (): Trip => {
  const t = createTrip({
    title: '오사카',
    destination: { name: '오사카', lat: 34.69, lng: 135.5 },
    startDate: '2027-01-28',
    endDate: '2027-01-31',
    travelers: ['민수', '지영'],
    localCurrency: 'JPY',
    homeCurrency: 'KRW',
    defaultMode: 'WALK',
  });
  t.days[0].startTime = '10:00';
  t.days[0].places = [makePlace({ name: '오사카성', lat: 34.6873, lng: 135.5262 }, 60), makePlace({ name: '도톤보리', lat: 34.6687, lng: 135.5013 }, 90)];
  return t;
};

describe('nowStatus', () => {
  it('도착 전·머무는 중·지남을 가른다', () => {
    const t = trip();
    const sch = computeDay(t, t.days[0], 0);
    expect(nowStatus(sch, 9 * 60 + 30)).toMatchObject({ kind: 'before', index: 0, minutes: 30 });
    expect(nowStatus(sch, 10 * 60 + 20)).toMatchObject({ kind: 'at', index: 0, minutes: 40 });
    expect(nowStatus(sch, 11 * 60 + 15)).toMatchObject({ kind: 'late', index: 0, minutes: 15 });
  });

  it('다녀온 곳은 건너뛰고, 다 다녀오면 끝', () => {
    const t = trip();
    t.days[0].places[0].visited = true;
    const s = nowStatus(computeDay(t, t.days[0], 0), 10 * 60);
    expect(s.kind !== 'empty' && s.kind !== 'done' && s.stop.place.name).toBe('도톤보리');
    t.days[0].places[1].visited = true;
    expect(nowStatus(computeDay(t, t.days[0], 0), 10 * 60).kind).toBe('done');
    expect(nowStatus(computeDay(t, t.days[1], 1), 10 * 60).kind).toBe('empty');
  });
});

describe('todayReservations', () => {
  it('그날 걸리는 예약만 시각 순으로, 숙소는 체크인·숙박 중·체크아웃', () => {
    const t = trip();
    t.reservations = [
      { id: 'h', kind: 'hotel', title: '호텔', start: '2027-01-28T15:00', end: '2027-01-30T11:00' },
      { id: 'f', kind: 'flight', title: 'KE723', start: '2027-01-28T09:10', end: '2027-01-28T11:00' },
      { id: 'x', kind: 'tour', title: '유니버설', start: '2027-01-29T08:30' },
      { id: 'n', kind: 'etc', title: '날짜 없음' },
    ];
    expect(todayReservations(t, '2027-01-28').map((x) => [x.r.id, x.when])).toEqual([
      ['f', '09:10'],
      ['h', '체크인 15:00'],
    ]);
    expect(todayReservations(t, '2027-01-29').map((x) => [x.r.id, x.when])).toEqual([
      ['x', '08:30'],
      ['h', '숙박 중'],
    ]);
    expect(todayReservations(t, '2027-01-30').map((x) => x.when)).toEqual(['체크아웃 11:00']);
    expect(todayReservations(t, '2027-01-31')).toEqual([]);
  });
});

describe('오프라인 지도', () => {
  it('좌표를 타일 번호로 바꾼다', () => {
    expect(tileOf({ lat: 0, lng: 0 }, 1)).toEqual({ z: 1, x: 1, y: 1 });
    // 오사카성 (z14)
    expect(tileOf({ lat: 34.6873, lng: 135.5262 }, 14)).toEqual({ z: 14, x: 14359, y: 6507 });
  });

  it('장소 둘레와 장소 사이 길을 담고, 겹치는 칸은 한 번만', () => {
    const t = trip();
    const tiles = tripTiles(t);
    const keys = tiles.map((x) => `${x.z}/${x.x}/${x.y}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('0/0/0');
    expect(keys).toContain('14/14359/6507');
    // 두 장소가 가까워 수백 장 안쪽
    expect(tiles.length).toBeGreaterThan(40);
    expect(tiles.length).toBeLessThan(400);
    // 장소가 없으면 목적지 둘레
    const empty = trip();
    empty.days[0].places = [];
    expect(tripTiles(empty).some((x) => x.z === 14)).toBe(true);
  });

  it('먼 구간(도시 이동)은 길을 따라 받지 않는다', () => {
    const t = trip();
    t.days[0].places.push(makePlace({ name: '도쿄역', lat: 35.6812, lng: 139.7671 }));
    const withLegs = tripTiles(t).length;
    const noLegs = tripTiles(t, { legs: false }).length;
    expect(withLegs - noLegs).toBeLessThan(60);
    expect(planTiles(t).length).toBe(withLegs);
  });

  it('장소가 늘면 표식이 달라진다', () => {
    const t = trip();
    const a = tilesSignature(planTiles(t));
    expect(tilesSignature(planTiles(t))).toBe(a);
    t.wishlist.push(makePlace({ name: '교토역', lat: 34.9858, lng: 135.7588 }));
    expect(tilesSignature(planTiles(t))).not.toBe(a);
  });

  it('타일 주소의 판 번호를 빼고 찾는다', () => {
    expect(cacheKeyOf('https://tiles.openfreemap.org/planet/20261210_001001_pt/14/14359/6507.pbf')).toBe('https://tiles.openfreemap.org/planet/_/14/14359/6507.pbf');
    expect(cacheKeyOf('https://tiles.openfreemap.org/fonts/Noto Sans Regular/0-255.pbf')).toBe('https://tiles.openfreemap.org/fonts/Noto Sans Regular/0-255.pbf');
    expect(cacheKeyOf('https://tiles.openfreemap.org/natural_earth/ne2sr/3/1/2.png')).toBe('https://tiles.openfreemap.org/natural_earth/ne2sr/3/1/2.png');
    expect(offlineTransform('https://tiles.openfreemap.org/styles/liberty')).toEqual({ url: 'ofm://tiles.openfreemap.org/styles/liberty' });
    expect(offlineTransform('https://example.com/a.png')).toBeUndefined();
  });
});
