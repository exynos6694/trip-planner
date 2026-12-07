import { useMemo, useState } from 'react';
import { Plus, Trash2, Check, RotateCcw, ExternalLink } from 'lucide-react';
import { By } from './SharedUI';
import type { ChecklistItem, Trip } from '../types';
import { toast, useApp } from '../store';
import { aiConfigured, extractJSON, runAI } from '../lib/ai';
import { packingPrompt } from '../lib/prompts';
import { fetchWeather, weatherInfo } from '../lib/external';
import { checkedNames, isChecked, itemsFor, membersOf, progressOf, setChecked } from '../lib/checklist';
import { useSync } from '../lib/sync';
import { getMe } from '../lib/me';
import { uid, clsx, isJapan } from '../lib/utils';
import { Spinner } from './ui';
import { nav } from '../hooks/useHash';

const GROUPS = ['필수 서류', '전자기기', '의류', '세면용품', '상비약', '기타'];

export default function ChecklistTab({ trip }: { trip: Trip }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const settings = useApp((s) => s.settings);
  const shared = useSync((s) => s.mode === 'shared');
  // 함께 쓰기: 각자 자기 이름으로 체크한다 ('' = 혼자 쓰는 모드)
  const me = shared ? getMe().name : '';
  const members = useMemo(() => (me ? membersOf(trip, me) : []), [trip, me]);
  const [viewing, setViewing] = useState(me);
  const who = me ? (members.includes(viewing) ? viewing : me) : '';
  const mine = who === me;

  const [text, setText] = useState('');
  const [group, setGroup] = useState('기타');
  const [onlyMe, setOnlyMe] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const list = useMemo(() => itemsFor(trip, who), [trip, who]);
  const groups = useMemo(() => {
    const g: Record<string, ChecklistItem[]> = {};
    for (const c of list) (g[c.group] ??= []).push(c);
    const order = [...GROUPS, ...Object.keys(g).filter((k) => !GROUPS.includes(k))];
    return order.filter((k) => g[k]?.length).map((k) => [k, g[k]] as const);
  }, [list]);

  const { done, total } = progressOf(trip, who);

  const add = () => {
    const t = text.trim();
    if (!t) return;
    updateTrip(trip.id, (x) => void x.checklist.push({ id: uid(), text: t, done: false, group, ...(me && onlyMe ? { owner: me } : {}) }));
    setText('');
  };

  const toggle = (c: ChecklistItem) =>
    updateTrip(trip.id, (x) => {
      const it = x.checklist.find((i) => i.id === c.id);
      if (it) setChecked(it, me, !isChecked(it, me));
    });

  const aiSuggest = async () => {
    if (!aiConfigured(settings)) {
      toast('설정에서 AI API 키를 먼저 입력해 주세요', 'error');
      return nav('/settings');
    }
    setAiBusy(true);
    try {
      const w = await fetchWeather(trip.destination.lat, trip.destination.lng, trip.startDate, trip.endDate);
      const ws = w.map((d) => `${d.date} ${weatherInfo(d.code)[1]} ${Math.round(d.tmin)}~${Math.round(d.tmax)}°C`).join(', ');
      const { system, user } = packingPrompt(trip, ws);
      const res = await runAI(settings, { system, messages: [{ role: 'user', content: user }], json: true });
      const j = extractJSON<{ items: { group: string; text: string }[] }>(res);
      const have = new Set(trip.checklist.map((c) => c.text));
      const items = (j.items || []).filter((i) => i.text && !have.has(i.text));
      updateTrip(trip.id, (x) => {
        items.forEach((i) => x.checklist.push({ id: uid(), text: i.text, done: false, group: GROUPS.includes(i.group) ? i.group : '기타' }));
      });
      toast(`${items.length}개 항목을 추천받았어요`, 'success', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <section className="card p-4">
        <div className="flex items-center gap-3">
          <div className="relative h-14 w-14 shrink-0">
            <svg viewBox="0 0 36 36" className="h-14 w-14 -rotate-90">
              <circle cx="18" cy="18" r="15.5" fill="none" strokeWidth="4" className="stroke-slate-100 dark:stroke-slate-800" />
              <circle
                cx="18"
                cy="18"
                r="15.5"
                fill="none"
                strokeWidth="4"
                strokeLinecap="round"
                className="stroke-slate-900 transition-all dark:stroke-slate-100"
                strokeDasharray={`${(done / Math.max(1, total)) * 97.4} 97.4`}
              />
            </svg>
            <span className="absolute inset-0 grid place-items-center text-xs font-bold">{total ? Math.round((done / total) * 100) : 0}%</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="display truncate text-lg">{!me ? '준비물' : mine ? '내 준비물' : `${who}님 준비물`}</p>
            <p className="text-sm text-slate-500">
              {done} / {total} 챙김
            </p>
          </div>
          {mine && (
            <button className="btn-outline py-1.5" onClick={aiSuggest} disabled={aiBusy}>
              {aiBusy ? <Spinner /> : null} AI 추천
            </button>
          )}
        </div>

        {me && (
          <div className="mt-4">
            <p className="eyebrow">함께 가는 사람</p>
            <div className="no-scrollbar -mx-1 mt-1.5 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
              {members.map((n) => {
                const p = progressOf(trip, n);
                const on = who === n;
                return (
                  <button
                    key={n}
                    onClick={() => setViewing(n)}
                    className={clsx(
                      'flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors',
                      on
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                        : 'border-slate-300 text-slate-700 hover:border-slate-500 dark:border-slate-600 dark:text-slate-300',
                    )}
                  >
                    <span className="font-medium">{n === me ? `${n} (나)` : n}</span>
                    <span className={clsx('tabular-nums text-xs', on ? 'opacity-70' : 'text-slate-400')}>
                      {p.done}/{p.total}
                    </span>
                  </button>
                );
              })}
            </div>
            {!mine && <p className="mt-2 text-xs text-slate-500">{who}님의 체크 현황이에요. 체크는 각자 자기 것만 할 수 있어요.</p>}
          </div>
        )}

        {mine && (
          <>
            <div className="mt-3 flex gap-1.5">
              <select className="input w-28 shrink-0 px-2 py-1.5 text-sm" value={group} onChange={(e) => setGroup(e.target.value)}>
                {GROUPS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <input
                className="input py-1.5"
                placeholder={me && onlyMe ? '나만 챙길 항목' : '항목 추가'}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && add()}
              />
              <button className="btn-primary px-3 py-1.5" onClick={add} aria-label="추가">
                <Plus size={16} />
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
              {me && (
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={onlyMe} onChange={(e) => setOnlyMe(e.target.checked)} /> 나만 챙길 항목으로 추가
                </label>
              )}
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} /> 챙긴 항목 숨기기
              </label>
              {done > 0 && (
                <button
                  className="flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200"
                  onClick={() => updateTrip(trip.id, (x) => x.checklist.forEach((c) => setChecked(c, me, false)))}
                >
                  <RotateCcw size={12} /> {me ? '내 체크 모두 해제' : '전체 해제'}
                </button>
              )}
            </div>
          </>
        )}
      </section>

      {isJapan(trip.destination.countryCode, trip.destination.address) && (
        <section className="card flex items-center gap-3 p-4">
          <span className="text-2xl" aria-hidden>
            🇯🇵
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">입국 준비 · Visit Japan Web</p>
            <p className="text-xs text-slate-500">미리 등록해 두면 공항에서 입국심사·세관 신고를 QR 코드로 빨리 끝낼 수 있어요. 여권 정보가 필요해요.</p>
          </div>
          <a className="btn-outline shrink-0 py-1.5 text-xs" href="https://services.digital.go.jp/visit-japan-web/" target="_blank" rel="noreferrer">
            <ExternalLink size={14} /> 등록
          </a>
        </section>
      )}

      {groups.map(([g, items]) => {
        const visible = hideDone && mine ? items.filter((c) => !isChecked(c, who)) : items;
        if (!visible.length) return null;
        return (
          <section key={g} className="card overflow-hidden">
            <p className="flex items-center px-4 pb-1 pt-3 text-xs font-bold text-slate-500">
              <span className="flex-1">{g}</span>
              <span className="tabular-nums">
                {items.filter((c) => isChecked(c, who)).length}/{items.length}
              </span>
            </p>
            <ul className="pb-1.5">
              {visible.map((c) => {
                const checked = isChecked(c, who);
                // 함께 쓰기: 이 항목을 챙긴 다른 사람들
                const others = me && !c.owner ? checkedNames(c).filter((n) => n !== who) : [];
                return (
                  <li key={c.id} className="group flex items-start gap-3 px-4 py-1.5">
                    <button
                      className={clsx(
                        'mt-px grid h-5 w-5 shrink-0 place-items-center rounded-md border-2 transition',
                        checked ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border-slate-300 dark:border-slate-600',
                        !mine && 'cursor-default opacity-60',
                      )}
                      disabled={!mine}
                      onClick={() => toggle(c)}
                      aria-label={checked ? '챙김 취소' : '챙김'}
                    >
                      {checked && <Check size={13} strokeWidth={3} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">
                        <span className={clsx(checked && 'text-slate-400 line-through')}>{c.text}</span>
                        {c.owner && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {c.owner === me ? '나만' : `${c.owner}님만`}
                          </span>
                        )}
                      </p>
                      {others.length > 0 && (
                        <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                          <Check size={11} strokeWidth={3} /> {others.join(' · ')}
                        </p>
                      )}
                    </div>
                    {!c.owner && <By name={c.by} className="mt-0.5" />}
                    {mine && (
                      <button
                        className="icon-btn -my-1 h-7 w-7 opacity-60 sm:opacity-0 sm:group-hover:opacity-100"
                        onClick={() => updateTrip(trip.id, (x) => void (x.checklist = x.checklist.filter((i) => i.id !== c.id)))}
                        aria-label="삭제"
                        title={c.owner ? '삭제' : '모두의 목록에서 삭제'}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
