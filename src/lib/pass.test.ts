import { describe, expect, it } from 'vitest';
import type { TransitPass, Trip } from '../types';
import { cloneTrip, createTrip, makePlace } from './trip';
import { parseFare, passResult } from './pass';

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
  t.rate = 9;
  t.days[0].places = [makePlace({ name: '오사카성', lat: 34.6873, lng: 135.5262 }, 60), makePlace({ name: '도톤보리', lat: 34.6687, lng: 135.5013 }, 90)];
  return t;
};

describe('교통패스 손익', () => {
  const withTransit = () => {
    const t = trip();
    t.defaultMode = 'TRANSIT';
    t.days[0].places.push(makePlace({ name: '우메다', lat: 34.7025, lng: 135.4959 }, 60));
    const [a, b, c] = t.days[0].places;
    t.legNotes = {
      [`${a.id}>${b.id}`]: { text: '🚇 다니마치선 → 미도스지선 (약 20분, 240엔)', mode: 'TRANSIT', min: 20, at: 1 },
      [`${b.id}>${c.id}`]: { text: '🚇 미도스지선 난바→우메다', mode: 'TRANSIT', min: 10, at: 1 },
    };
    return t;
  };
  const pass = (over: Partial<TransitPass> = {}): TransitPass => ({ id: 'p1', name: '1일권', price: 820, currency: 'JPY', startDay: 0, days: 1, rides: [], ...over });

  it('안내 글에서 요금을 읽는다', () => {
    expect(parseFare('🚇 미도스지선 난바→우메다 (4정거장, 240엔)')).toBe(240);
    expect(parseFare('공항 리무진 ¥1,600')).toBe(1600);
    expect(parseFare('지하철 1,450원으로 이동')).toBeUndefined();
    expect(parseFare('2호선 1,450원')).toBe(1450);
    expect(parseFare('🚶 도보 8분 (2동안 직진)')).toBeUndefined();
    expect(parseFare(undefined)).toBeUndefined();
  });

  it('요금을 아는 구간만 더하고 모르는 구간은 센다', () => {
    const t = withTransit();
    const r = passResult(t, pass());
    expect(r.fares).toBe(240);
    expect(r.unknown).toBe(1);
    expect(r.gain).toBe(240 - 820);
    expect(r.ridesToEven).toBe(3);
  });

  it('직접 적은 요금이 먼저고, 일정에 없는 탑승과 제외 구간을 반영한다', () => {
    const t = withTransit();
    const [a, b, c] = t.days[0].places;
    t.fares = { [`${a.id}>${b.id}`]: 290, [`${b.id}>${c.id}`]: 240 };
    expect(passResult(t, pass()).fares).toBe(530);
    const r = passResult(t, pass({ rides: [{ id: 'r', title: '숙소 왕복', fare: 240, count: 2 }], skip: { [`${a.id}>${b.id}`]: true } }));
    expect(r.fares).toBe(240 + 480);
    expect(r.rides).toBe(3);
    expect(r.gain).toBe(720 - 820);
    expect(passResult(t, pass({ price: 500, rides: [{ id: 'r', title: '', fare: 240, count: 2 }] })).gain).toBe(1010 - 500);
  });

  it('원화로 산 패스는 환율로 바꿔 견주고, 다른 날 구간은 세지 않는다', () => {
    const t = withTransit();
    const [a, b] = t.days[0].places;
    t.fares = { [`${a.id}>${b.id}`]: 1000 };
    expect(passResult(t, pass({ price: 7200, currency: 'KRW' })).price).toBe(800);
    t.rate = undefined;
    expect(passResult(t, pass({ price: 7200, currency: 'KRW' })).gain).toBeUndefined();
    expect(passResult(t, pass({ startDay: 1 })).legs).toHaveLength(0);
  });

  it('복제해도 구간 요금과 제외 구간이 이어진다', () => {
    const t = withTransit();
    const [a, b] = t.days[0].places;
    t.fares = { [`${a.id}>${b.id}`]: 290 };
    t.passes = [pass({ skip: { [`${a.id}>${b.id}`]: true } })];
    const c = cloneTrip(t);
    const r = passResult(c, c.passes![0]);
    expect(r.legs[0].fare).toBe(290);
    expect(r.legs[0].skipped).toBe(true);
    expect(r.legs[1].note).toContain('미도스지선');
  });
});
