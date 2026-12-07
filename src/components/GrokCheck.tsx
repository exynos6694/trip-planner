import { useState } from 'react';
import { Radar, RefreshCw, AlertTriangle, Info, Check } from 'lucide-react';
import type { LiveCheck, Trip } from '../types';
import { toast, useApp } from '../store';
import { liveCheckDay } from '../lib/grok';
import { useSync } from '../lib/sync';
import { getMe } from '../lib/me';
import { addDays, clsx } from '../lib/utils';
import { Spinner } from './ui';

const COOLDOWN = 10 * 60e3;

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60e3);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
  const d = new Date(at);
  return `${d.getMonth() + 1}.${d.getDate()}`;
};

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').replace(/^(x|twitter)\.com$/, 'X');
  } catch {
    return '링크';
  }
};

/**
 * 하루 일정 위에 붙는 'Grok 현장 체크'.
 * Grok이 X 게시물과 웹을 실시간으로 찾아 장소마다 휴무·공사·혼잡·행사 소식을 남기고, 결과는 일정에 저장돼 같이 가는 사람 모두 본다.
 */
export default function GrokCheck({ trip, index }: { trip: Trip; index: number }) {
  const on = useSync((s) => s.grok);
  const updateTrip = useApp((s) => s.updateTrip);
  const [busy, setBusy] = useState(false);
  const day = trip.days[index];
  if (!on || !day || day.places.length === 0) return null;

  const check: LiveCheck | undefined = trip.liveChecks?.[day.id];
  const date = addDays(trip.startDate, index);
  const ids = new Set(day.places.map((p) => p.id));
  const stale = !!check && (check.date !== date || day.places.some((p) => !check.items.some((i) => i.placeId === p.id)));
  const cooling = !!check && !stale && Date.now() - check.at < COOLDOWN;

  const run = async () => {
    setBusy(true);
    try {
      const fresh = useApp.getState().trips.find((t) => t.id === trip.id) ?? trip;
      const res = await liveCheckDay(fresh, index);
      const by = getMe().name || undefined;
      updateTrip(
        trip.id,
        (t) => {
          const d = t.days[index];
          if (d) (t.liveChecks ??= {})[d.id] = { ...res, by };
        },
        { undoable: false },
      );
      const warn = res.items.filter((i) => i.level === 'warn').length;
      toast(warn ? `Grok: 주의할 곳 ${warn}곳을 찾았어요` : 'Grok: 이 날 일정에 큰 문제는 없어 보여요', warn ? 'info' : 'success');
    } catch (e) {
      toast(`Grok 현장 체크 실패: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const button = (
    <button
      className="flex shrink-0 items-center gap-1 rounded-full border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-slate-500 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200"
      onClick={run}
      disabled={busy || cooling}
      title={cooling ? '10분 뒤에 다시 확인할 수 있어요' : 'Grok이 X 게시물과 웹에서 이 날 장소들의 최근 소식을 찾아요'}
    >
      {busy ? <Spinner size={11} /> : check ? <RefreshCw size={12} /> : <Radar size={12} />}
      {busy ? 'X·웹 찾는 중…' : check ? '다시 확인' : '확인하기'}
    </button>
  );

  if (!check) {
    return (
      <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 pl-16 text-xs text-slate-500 dark:border-slate-800">
        <Radar size={14} className="shrink-0 text-slate-700 dark:text-slate-300" />
        <p className="min-w-0 flex-1">
          <b className="text-slate-700 dark:text-slate-200">Grok 현장 체크</b> · X와 웹에서 이 날 장소들의 최근 소식(휴무·공사·혼잡·행사)을 찾아요
        </p>
        {button}
      </div>
    );
  }

  const items = check.items.filter((i) => ids.has(i.placeId));
  const flagged = items.filter((i) => i.level !== 'ok').sort((a, b) => (a.level === b.level ? 0 : a.level === 'warn' ? -1 : 1));
  const fine = items.filter((i) => i.level === 'ok');

  return (
    <div className="border-b border-slate-100 px-3 py-2.5 pl-16 text-xs dark:border-slate-800">
      <div className="flex items-start gap-2">
        <Radar size={14} className="mt-px shrink-0 text-slate-700 dark:text-slate-300" />
        <div className="min-w-0 flex-1">
          <p className="text-slate-500">
            <b className="text-slate-700 dark:text-slate-200">Grok 현장 체크</b> · {ago(check.at)}
            {check.by ? ` · ${check.by}` : ''}
            {check.posts ? ` · X 게시물 ${check.posts}개 확인` : ''}
          </p>
          {check.summary && <p className="mt-0.5 text-[13px] text-slate-800 dark:text-slate-100">{check.summary}</p>}
          {stale && <p className="mt-0.5 text-amber-700 dark:text-amber-400">일정이 바뀌었어요. 다시 확인해 보세요.</p>}
        </div>
        {button}
      </div>

      {flagged.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {flagged.map((i) => (
            <li
              key={i.placeId}
              className={clsx(
                'flex gap-2 rounded-xl px-2.5 py-2',
                i.level === 'warn' ? 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200' : 'bg-sky-50 text-sky-900 dark:bg-sky-950/40 dark:text-sky-200',
              )}
            >
              {i.level === 'warn' ? <AlertTriangle size={13} className="mt-0.5 shrink-0" /> : <Info size={13} className="mt-0.5 shrink-0" />}
              <div className="min-w-0">
                <p>
                  <b>{i.name}</b> {i.note}
                </p>
                {!!i.sources?.length && (
                  <p className="mt-0.5 flex flex-wrap gap-x-2 opacity-80">
                    {i.sources.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                        {host(u)}
                      </a>
                    ))}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {fine.length > 0 && (
        <p className="mt-1.5 flex items-start gap-1 text-slate-500">
          <Check size={12} className="mt-0.5 shrink-0 text-emerald-600" /> 특별한 소식 없음: {fine.map((i) => i.name).join(' · ')}
        </p>
      )}
      {check.sources.length > 0 && (
        <details className="mt-1 text-slate-400">
          <summary className="cursor-pointer select-none">참고한 글 {check.sources.length}개</summary>
          <ul className="mt-1 space-y-0.5">
            {check.sources.map((u) => (
              <li key={u} className="truncate">
                <a href={u} target="_blank" rel="noreferrer" className="hover:underline">
                  {u.replace(/^https?:\/\/(www\.)?/, '')}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
