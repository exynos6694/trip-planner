import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { Expense, ExpenseCategory, Trip } from '../types';
import { toast, useApp } from '../store';
import { fromPlace, placesOn } from '../lib/expense';
import { rateOf, stampRate } from '../lib/money';
import { isChanged, patchChanged } from '../lib/patch';
import { EXPENSE_META, fmtMoney, uid, clsx } from '../lib/utils';
import { CategoryIcon, Modal, NumberInput } from './ui';

/** 지출 입력·수정 창. value의 id가 비어 있으면 새 지출이다 (초안은 lib/expense.ts의 newExpense로 만든다) */
export default function ExpenseDialog({ trip, value, onClose }: { trip: Trip; value: Expense | null; onClose: () => void }) {
  return value ? <ExpenseForm key={value.id || value.createdAt} trip={trip} value={value} onClose={onClose} /> : null;
}

function ExpenseForm({ trip, value, onClose }: { trip: Trip; value: Expense; onClose: () => void }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const [e, setE] = useState(value);
  const set = (patch: Partial<Expense>) => setE((x) => ({ ...x, ...patch }));
  const isNew = !value.id;
  const shared = trip.travelers.length > 1;
  // 일행에서 빠진 사람이 적혀 있던 지출이면 그 이름도 보여 준다 (고르지 않은 채 조용히 바뀌지 않게)
  const people = [...new Set([...trip.travelers, ...(value.paidBy ? [value.paidBy] : []), ...value.split])];
  const label = (n: string) => (trip.travelers.includes(n) ? n : `${n} (일행 아님)`);
  const everyone = trip.travelers.every((n) => e.split.includes(n));
  // 고칠 때는 처음 적은 때의 환율을 지킨다 (통화를 바꾸면 지금 환율)
  const rate = value.currency === e.currency ? rateOf(trip, e) : rateOf(trip, { currency: e.currency });
  // 내용이 비어 있으면 그날 일정에 있는 장소를 눌러서 채울 수 있게
  const spots = isNew && !e.title.trim() ? placesOn(trip, e.date) : [];
  const inHome = e.currency !== trip.homeCurrency && rate ? rate : undefined;

  const save = () => {
    if (!e.amount) return toast('금액을 입력해 주세요', 'error');
    if (shared && !e.split.length) return toast('나눠 낼 사람을 한 명 이상 골라 주세요', 'error');
    updateTrip(trip.id, (t) => {
      const i = isNew ? -1 : t.expenses.findIndex((x) => x.id === value.id);
      if (i >= 0) {
        const cur = t.expenses[i];
        const next = { ...cur, split: [...cur.split] };
        patchChanged(next, value, e);
        t.expenses[i] = stampRate(t, next, cur);
      } else t.expenses.push(stampRate(t, isNew ? { ...e, id: uid(), createdAt: Date.now() } : e, isNew ? undefined : value));
    });
    onClose();
    if (isNew) toast(`${fmtMoney(e.amount, e.currency)} 지출을 적었어요`, 'success');
  };

  return (
    <Modal
      open
      onClose={onClose}
      confirmClose={(isChanged(value, e) || (isNew && value.amount > 0)) && '적던 지출을 저장하지 않고 닫을까요?'}
      title={
        isNew ? (
          '지출 추가'
        ) : (
          <span className="flex items-center gap-1.5">
            <Pencil size={16} /> 지출 수정
          </span>
        )
      }
      footer={
        <>
          {!isNew && (
            <button
              className="btn-danger mr-auto"
              onClick={() => {
                updateTrip(trip.id, (t) => void (t.expenses = t.expenses.filter((x) => x.id !== value.id)));
                onClose();
                toast('지출을 지웠어요', 'info', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
              }}
            >
              <Trash2 size={15} /> 삭제
            </button>
          )}
          <button className="btn-ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn-primary" onClick={save}>
            저장
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          <NumberInput className="flex-1 text-lg font-bold" value={e.amount || undefined} onChange={(v) => set({ amount: v ?? 0 })} placeholder="금액" />
          {trip.localCurrency !== trip.homeCurrency && (
            <div className="flex overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
              {[trip.localCurrency, trip.homeCurrency].map((c) => (
                <button key={c} className={clsx('px-3 text-sm font-semibold', e.currency === c ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500')} onClick={() => set({ currency: c })}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </div>
        {inHome ? (
          <p className="-mt-1 text-xs text-slate-500">
            ≈ {fmtMoney(e.amount * inHome, trip.homeCurrency)} · 환율 {inHome} {isNew ? '' : '(적은 때 기준)'}
          </p>
        ) : null}
        <div>
          <input className="input" placeholder="내용 (예: 이치란 라멘)" value={e.title} onChange={(x) => set({ title: x.target.value })} />
          {spots.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {spots.map((p) => (
                <button key={p.id} className="chip max-w-40 px-2 py-0.5 text-xs" onClick={() => set(fromPlace(p))}>
                  <CategoryIcon category={p.category} size={12} className="shrink-0 text-slate-400" /> <span className="truncate">{p.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(EXPENSE_META) as ExpenseCategory[]).map((c) => (
            <button key={c} className={e.category === c ? 'chip chip-on' : 'chip'} onClick={() => set({ category: c })}>
              <span className="h-2 w-2 rounded-full" style={{ background: EXPENSE_META[c].color }} /> {EXPENSE_META[c].label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">날짜</label>
            <input type="date" className="input" value={e.date} onChange={(x) => x.target.value && set({ date: x.target.value })} />
          </div>
          {people.length > 1 && (
            <div>
              <label className="label">결제한 사람</label>
              <select className="input" value={e.paidBy ?? ''} onChange={(x) => set({ paidBy: x.target.value || undefined })}>
                {!e.paidBy && <option value="">골라 주세요</option>}
                {people.map((n) => (
                  <option key={n} value={n}>
                    {label(n)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {people.length > 1 && (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-slate-500 dark:text-slate-400">
                나눠 낼 사람
                {e.amount > 0 && e.split.length > 0 && (
                  <span className="ml-1.5 text-slate-900 dark:text-slate-100">
                    · 1인당 {fmtMoney(e.amount / e.split.length, e.currency)}
                    {inHome ? ` (≈ ${fmtMoney((e.amount * inHome) / e.split.length, trip.homeCurrency)})` : ''}
                  </span>
                )}
              </span>
              {!everyone && (
                <button className="font-semibold text-slate-700 underline underline-offset-2 dark:text-slate-200" onClick={() => set({ split: [...trip.travelers] })}>
                  모두
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {people.map((n) => (
                <button key={n} className={e.split.includes(n) ? 'chip chip-on' : 'chip'} onClick={() => set({ split: e.split.includes(n) ? e.split.filter((x) => x !== n) : [...e.split, n] })}>
                  {label(n)}
                </button>
              ))}
            </div>
          </div>
        )}
        <textarea className="input min-h-14 text-sm" placeholder="메모 (선택)" value={e.memo ?? ''} onChange={(x) => set({ memo: x.target.value || undefined })} />
      </div>
    </Modal>
  );
}
