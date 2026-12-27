import { useMemo } from 'react';
import { ArrowRight, Check, Copy, TriangleAlert, Undo2 } from 'lucide-react';
import type { Trip } from '../types';
import { toast, useApp } from '../store';
import { getMe } from '../lib/me';
import { dropFromSplits, renamePeople } from '../lib/people';
import { markPaid, settle, settleText, unmarkPaid } from '../lib/settle';
import { useSync } from '../lib/sync';
import { clsx, copyText, fmtMoney, josa, uid } from '../lib/utils';

/** 정산: 보낼 돈, 송금 완료 체크, 정산 문구 복사 */
export default function SettleSection({ trip }: { trip: Trip }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const { bal, people, transfers, done, strangers, skipped } = useMemo(() => settle(trip), [trip]);
  const me = useSync((s) => s.mode === 'shared') ? getMe().name : '';
  const H = (n: number) => fmtMoney(n, trip.homeCurrency);
  if (!trip.expenses.length || people.length < 2) return null;

  const copy = async () => {
    if (await copyText(settleText(trip))) toast('정산 문구를 복사했어요. 카톡에 붙여 넣으세요.', 'success');
    else toast('복사하지 못했어요', 'error');
  };

  const fix = (msg: string, recipe: (t: Trip) => void) => {
    updateTrip(trip.id, recipe);
    toast(msg, 'success', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
  };

  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center gap-2">
        <p className="display flex-1 text-[17px]">정산</p>
        <button className="btn-soft py-1.5 text-xs" onClick={copy}>
          <Copy size={13} /> 정산 문구 복사
        </button>
      </div>

      {strangers.map((x) => (
        <div key={x.name} className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="flex items-start gap-1.5">
            <TriangleAlert size={13} className="mt-0.5 shrink-0" />
            <span>
              일행 목록에 없는 <b>{x.name}</b>{josa(x.name, '이/가')} 지출 {x.count}건에 있어요. 누구인지 골라 주세요.
            </span>
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {trip.travelers.map((n) => (
              <button key={n} className="chip px-2 py-0.5 text-xs" onClick={() => fix(`지출의 '${x.name}'${josa(x.name, '을/를')} '${n}'${josa(n, '으로/로')} 바꿨어요`, (t) => renamePeople(t, { [x.name]: n }))}>
                {n}
              </button>
            ))}
            <button className="chip px-2 py-0.5 text-xs" onClick={() => fix(`일행에 '${x.name}'${josa(x.name, '을/를')} 넣었어요`, (t) => void t.travelers.push(x.name))}>
              일행에 추가
            </button>
            {!trip.expenses.some((e) => e.paidBy === x.name) && (
              <button className="chip px-2 py-0.5 text-xs" onClick={() => fix(`'${x.name}' 몫을 나머지 사람이 나눠 내요`, (t) => dropFromSplits(t, x.name))}>
                빼고 나누기
              </button>
            )}
          </div>
        </div>
      ))}
      {skipped.length > 0 && (
        <p className="mb-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <TriangleAlert size={13} className="mt-0.5 shrink-0" />
          <span>
            정산에서 빠진 지출이 {skipped.length}건 있어요 ({skipped.map((e) => e.title || H(e.amount)).slice(0, 3).join(', ')}
            {skipped.length > 3 ? ' 등' : ''}). 아래 지출 내역에서 결제한 사람과 나눠 낼 사람을 골라 주세요.
          </span>
        </p>
      )}

      <div className="mb-2 flex flex-wrap gap-1.5 text-xs">
        {Object.entries(bal).map(([n, v]) => (
          <span key={n} className={clsx('badge', v >= 0 ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300')}>
            {n} {v > 0 ? '+' : ''}
            {H(v)}
          </span>
        ))}
      </div>
      {transfers.length === 0 ? (
        <p className="text-sm text-slate-500">{done.length ? '모두 송금을 마쳤어요.' : '정산할 금액이 없어요.'}</p>
      ) : (
        <ul className="space-y-1.5">
          {transfers.map((t) => {
            const mine = me !== '' && (t.from === me || t.to === me);
            return (
              <li key={`${t.from}>${t.to}`} className={clsx('flex items-center gap-2 text-sm', mine && '-mx-2 rounded-lg bg-slate-100 px-2 py-1 dark:bg-slate-800/70')}>
                <b className="truncate">{t.from}</b> <ArrowRight size={14} className="shrink-0 text-slate-400" /> <b className="truncate">{t.to}</b>
                {mine && <span className="shrink-0 text-[11px] font-medium text-slate-500 dark:text-slate-400">{t.from === me ? '내가 보낼 돈' : '내가 받을 돈'}</span>}
                <span className="ml-auto shrink-0 font-semibold">{H(t.amount)}</span>
                <button
                  className="btn-soft shrink-0 py-1 text-xs"
                  onClick={() => updateTrip(trip.id, (x) => markPaid(x, t, { id: uid(), by: getMe().name || undefined }))}
                >
                  <Check size={13} /> 송금 완료
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {done.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 dark:border-slate-800">
          {done.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-sm text-slate-400">
              <Check size={14} className="shrink-0 text-emerald-600" />
              <span className="truncate line-through">
                {s.from} → {s.to}
              </span>
              <span className="ml-auto shrink-0 line-through">{H(s.amount)}</span>
              <button className="icon-btn h-7 w-7 shrink-0" title="송금 완료 취소" aria-label={`${s.from}님이 ${s.to}님에게 보낸 송금 완료 취소`} onClick={() => updateTrip(trip.id, (x) => unmarkPaid(x, s.id))}>
                <Undo2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
