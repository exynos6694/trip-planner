import type { Trip } from '../types';
import { computeDay } from './schedule';
import { addDays } from './utils';

/**
 * 일정 → 캘린더(.ics) 글.
 * 앱의 '캘린더(.ics)' 내보내기와, 서버의 캘린더 구독 주소(server/ics.mjs로 묶임)가 함께 쓴다.
 * 시간은 시간대 없이(현지 시각 그대로) 적는다. 한국·일본은 시차가 없어 그대로 맞는다.
 */
export interface ICSOptions {
  /** 예약번호를 넣을지 (구독 주소에는 넣지 않는다) */
  codes?: boolean;
  /** 구독용: 캘린더 앱이 다시 받아 갈 간격 등을 적는다 */
  feed?: boolean;
  /** 일정 페이지 주소 (설명에 붙인다) */
  appUrl?: string;
}

const icsDate = (date: string, minutes: number) => {
  const d = addDays(date, Math.floor(minutes / 1440)).replace(/-/g, '');
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${d}T${String(Math.floor(m / 60)).padStart(2, '0')}${String(Math.round(m % 60)).padStart(2, '0')}00`;
};

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

const enc = new TextEncoder();
/** 한 줄 75바이트 규칙: 글자 중간에서 자르지 않고 이어 쓴다 */
const fold = (line: string) => {
  if (enc.encode(line).length <= 74) return line;
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > (out.length ? 73 : 74)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
};

const dt = (s: string) => s.replace(/[-:]/g, '') + (s.length === 16 ? '00' : '');

export const buildICS = (t: Trip, opts: ICSOptions = {}) => {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TripPlanner//KO', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(t.title)}`];
  if (opts.feed) {
    lines.push('METHOD:PUBLISH', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H');
    lines.push(`X-WR-CALDESC:${esc(`${t.title} 일정 (여행 플래너에서 고치면 자동으로 바뀌어요)`)}`);
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const withLink = (text: string) => [text, opts.appUrl ? `일정 보기: ${opts.appUrl}` : ''].filter(Boolean).join('\n\n');

  t.days.forEach((d, i) => {
    const date = addDays(t.startDate, i);
    computeDay(t, d, i).stops.forEach((s) => {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${s.place.id}@trip-planner`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsDate(date, s.arrive)}`,
        `DTEND:${icsDate(date, s.depart)}`,
        `SUMMARY:${esc(s.place.name)}`,
        `LOCATION:${esc(s.place.address || `${s.place.lat},${s.place.lng}`)}`,
        `GEO:${s.place.lat};${s.place.lng}`,
        `DESCRIPTION:${esc(withLink([s.place.memo, s.place.mapsUrl].filter(Boolean).join('\n')))}`,
        'END:VEVENT',
      );
    });
  });

  t.reservations.forEach((r) => {
    if (!r.start) return;
    const desc = withLink([opts.codes && r.code ? `예약번호: ${r.code}` : '', r.memo || ''].filter(Boolean).join('\n'));
    lines.push(
      'BEGIN:VEVENT',
      `UID:${r.id}@trip-planner`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${dt(r.start)}`,
      `DTEND:${dt(r.end || r.start)}`,
      `SUMMARY:${esc(r.title)}`,
      r.address ? `LOCATION:${esc(r.address)}` : '',
      desc ? `DESCRIPTION:${esc(desc)}` : '',
      'END:VEVENT',
    );
  });

  lines.push('END:VCALENDAR');
  return lines.filter(Boolean).map(fold).join('\r\n') + '\r\n';
};
