import { useState } from 'react';
import { Plus, Copy, MapPin, Trash2, Pencil, Plane, Wallet, CheckCircle2 } from 'lucide-react';
import { By } from './SharedUI';
import type { Reservation, ReservationKind, Trip } from '../types';
import { openExpense, toast, useApp } from '../store';
import { expenseForReservation, recordedAs } from '../lib/expense';
import { isChanged, patchChanged } from '../lib/patch';
import { mergeText } from '../lib/text';
import { RESERVATION_META, copyText, fmtMoney, uid, clsx } from '../lib/utils';
import { CommitTextarea, Modal, NumberInput, Empty, ReservationIcon } from './ui';

const fmtDT = (s?: string) => {
  if (!s) return '';
  const [d, t] = s.split('T');
  const [, m, dd] = d.split('-');
  return `${Number(m)}.${Number(dd)}${t ? ` ${t.slice(0, 5)}` : ''}`;
};

/** 제목·메모에서 편명(KE723, 7C1302, LJ 201 …)을 찾는다 */
const flightNo = (r: Reservation) => {
  if (r.kind !== 'flight') return '';
  const m = `${r.title} ${r.memo ?? ''}`.match(/(?:^|[^A-Za-z0-9])([A-Z]{2}|[A-Z]\d|\d[A-Z]) ?(\d{1,4})(?![A-Za-z0-9])/);
  return m ? `${m[1]}${m[2]}` : '';
};

export default function MoreTab({ trip }: { trip: Trip }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const [editing, setEditing] = useState<Reservation | null>(null);

  const sorted = [...trip.reservations].sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));

  return (
    <div className="space-y-3">
      <section className="card overflow-hidden">
        <div className="flex items-center px-4 py-3">
          <p className="display flex-1 text-[17px]">
            예약 · 티켓 <span className="font-sans text-sm font-medium tracking-normal text-slate-400">{trip.reservations.length}</span>
          </p>
          <button
            className="btn-primary py-1.5"
            onClick={() => setEditing({ id: '', kind: 'flight', title: '', start: `${trip.startDate}T09:00`, currency: trip.localCurrency })}
          >
            <Plus size={15} /> 추가
          </button>
        </div>
        {sorted.length === 0 ? (
          <Empty title="항공·숙소·투어 예약을 모아두세요" desc="예약번호를 한 번에 복사하고, 캘린더로 내보낼 수 있어요." />
        ) : (
          <ul>
            {sorted.map((r) => (
              <li key={r.id} className="flex items-start gap-3 border-t border-slate-100 px-4 py-3 first:border-t-0 dark:border-slate-800">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  <ReservationIcon kind={r.kind} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {r.title || RESERVATION_META[r.kind].label} <By name={r.by} className="ml-1" />
                  </p>
                  <p className="text-xs text-slate-500">
                    {fmtDT(r.start)}
                    {r.end ? ` → ${fmtDT(r.end)}` : ''}
                    {r.cost ? ` · ${fmtMoney(r.cost, r.currency || trip.localCurrency)}` : ''}
                  </p>
                  {r.memo && <p className="mt-0.5 text-xs text-slate-400">{r.memo}</p>}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {r.code && (
                      <button
                        className="badge border border-dashed border-slate-400 py-1 font-mono text-slate-800 dark:border-slate-600 dark:text-slate-200"
                        onClick={async () => {
                          await copyText(r.code!);
                          toast('예약번호를 복사했어요', 'success');
                        }}
                      >
                        <Copy size={11} /> {r.code}
                      </button>
                    )}
                    {flightNo(r) && (
                      <a
                        className="badge bg-slate-100 py-1 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        href={`https://www.flightaware.com/live/flight/${flightNo(r)}`}
                        target="_blank"
                        rel="noreferrer"
                        title="출발·도착 시각, 지연 여부"
                      >
                        <Plane size={11} /> {flightNo(r)} 운항 정보
                      </a>
                    )}
                    {r.address && (
                      <a
                        className="badge bg-slate-100 py-1 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.address)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <MapPin size={11} /> 지도
                      </a>
                    )}
                  </div>
                </div>
                <button className="icon-btn h-8 w-8" onClick={() => setEditing(r)} aria-label="수정">
                  <Pencil size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-4">
        <p className="display mb-2 text-[17px]">여행 메모</p>
        <CommitTextarea
          className="min-h-48 text-sm leading-relaxed"
          placeholder="환전 계획, 현지 연락처, 꼭 먹을 음식, 맛집 리스트…"
          value={trip.notes}
          onCommit={(next, base) => updateTrip(trip.id, (t) => void (t.notes = mergeText(base, next, t.notes)))}
        />
        <p className="mt-1 text-right text-[11px] text-slate-400">입력창을 벗어나면 저장돼요. 친구가 같이 써도 둘 다 남아요</p>
      </section>

      {editing && <ReservationDialog key={editing.id} trip={trip} value={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ReservationDialog({ trip, value, onClose }: { trip: Trip; value: Reservation; onClose: () => void }) {
  const updateTrip = useApp((s) => s.updateTrip);
  const [r, setR] = useState(value);
  const isNew = !r.id;
  const recorded = isNew ? undefined : recordedAs(trip, r.id);
  const save = () => {
    if (!r.title.trim() && !r.code && !r.memo) {
      toast('예약 이름을 적어 주세요', 'error');
      return false;
    }
    updateTrip(trip.id, (t) => {
      const cur = isNew ? undefined : t.reservations.find((x) => x.id === r.id);
      if (cur) patchChanged(cur, value, r);
      else t.reservations.push(isNew ? { ...r, id: uid() } : r);
    });
    onClose();
    return true;
  };
  return (
    <Modal
      open
      onClose={onClose}
      confirmClose={isChanged(value, r) && '적던 예약을 저장하지 않고 닫을까요?'}
      title={isNew ? '예약 추가' : '예약 수정'}
      footer={
        <>
          {!isNew && (
            <button
              className="btn-danger mr-auto"
              onClick={() => {
                updateTrip(trip.id, (t) => void (t.reservations = t.reservations.filter((x) => x.id !== r.id)));
                onClose();
                toast('예약을 지웠어요', 'info', { label: '실행취소', run: () => useApp.getState().undo(trip.id) });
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
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(RESERVATION_META) as ReservationKind[]).map((k) => (
            <button key={k} className={clsx('chip', r.kind === k && 'chip-on')} onClick={() => setR({ ...r, kind: k })}>
              <ReservationIcon kind={k} size={14} /> {RESERVATION_META[k].label}
            </button>
          ))}
        </div>
        <input className="input" placeholder="이름 (예: 인천→나리타 KE703, ○○호텔)" value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">시작 (출발·체크인)</label>
            <input type="datetime-local" className="input text-sm" value={r.start ?? ''} onChange={(e) => setR({ ...r, start: e.target.value || undefined })} />
          </div>
          <div>
            <label className="label">종료 (도착·체크아웃)</label>
            <input type="datetime-local" className="input text-sm" value={r.end ?? ''} onChange={(e) => setR({ ...r, end: e.target.value || undefined })} />
          </div>
        </div>
        <input className="input font-mono" placeholder="예약번호" value={r.code ?? ''} onChange={(e) => setR({ ...r, code: e.target.value || undefined })} />
        <input className="input" placeholder="주소 (선택)" value={r.address ?? ''} onChange={(e) => setR({ ...r, address: e.target.value || undefined })} />
        <div className="flex gap-2">
          <NumberInput className="flex-1" placeholder="금액 (선택)" value={r.cost} onChange={(v) => setR({ ...r, cost: v })} />
          <select className="input w-24" value={r.currency ?? trip.localCurrency} onChange={(e) => setR({ ...r, currency: e.target.value })}>
            {[...new Set([trip.localCurrency, trip.homeCurrency])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <textarea className="input min-h-16 text-sm" placeholder="메모 (좌석, 포함 사항 등)" value={r.memo ?? ''} onChange={(e) => setR({ ...r, memo: e.target.value || undefined })} />
        {recorded ? (
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <CheckCircle2 size={14} className="shrink-0 text-emerald-600" /> 경비에 {fmtMoney(recorded.amount, recorded.currency)} 적어 뒀어요{recorded.paidBy ? ` (${recorded.paidBy} 결제)` : ''}
          </p>
        ) : (
          !isNew &&
          !!r.cost && (
            <button
              className="btn-outline w-full"
              onClick={() => {
                if (save()) openExpense(expenseForReservation(trip, r));
              }}
            >
              <Wallet size={15} /> 이 금액을 경비에도 적기 ({fmtMoney(r.cost, r.currency || trip.localCurrency)})
            </button>
          )
        )}
      </div>
    </Modal>
  );
}
