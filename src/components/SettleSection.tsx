import { useMemo } from 'react';
import { ArrowRight, Check, Copy, Undo2 } from 'lucide-react';
import type { Trip } from '../types';
import { toast, useApp } from '../store';
import { getMe } from '../lib/me';
import { markPaid, settle, settleText, unmarkPaid } from '../lib/settle';
import { clsx, copyText, fmtMoney, uid } from '../lib/utils';

/** 정산: 보낼 돈, 송금 완료 체크, 정산 문구 복사 */
export default function SettleSection({ trip }: { trip: Trip }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const { bal, transfers, done } = useMemo(() => settle(trip), [trip]);
  const H = (n: number) => fmtMoney(n, trip.homeCurrency);

  const copy = async () => {
    if (await copyText(settleText(trip))) toast('정산 문구를 복사했어요. 카톡에 붙여 넣으세요.', 'success');
    else toast('복사하지 못했어요', 'error');
  };

  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center gap-2">
        <p className="display flex-1 text-[17px]">정산</p>
        <button className="btn-soft py-1.5 text-xs" onClick={copy}>
          <Copy size={13} /> 정산 문구 복사
        </button>
      </div>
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
          {transfers.map((t) => (
            <li key={`${t.from}>${t.to}`} className="flex items-center gap-2 text-sm">
              <b className="truncate">{t.from}</b> <ArrowRight size={14} className="shrink-0 text-slate-400" /> <b className="truncate">{t.to}</b>
              <span className="ml-auto shrink-0 font-semibold">{H(t.amount)}</span>
              <button
                className="btn-soft shrink-0 py-1 text-xs"
                onClick={() => updateTrip(trip.id, (x) => markPaid(x, t, { id: uid(), by: getMe().name || undefined }))}
              >
                <Check size={13} /> 송금 완료
              </button>
            </li>
          ))}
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
