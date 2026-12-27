import { useRef } from 'react';
import { create } from 'zustand';
import { Camera } from 'lucide-react';
import type { Trip } from '../types';
import { openExpense, toast, useApp } from '../store';
import { AIError, aiConfigured } from '../lib/ai';
import { newExpense } from '../lib/expense';
import { readReceipt } from '../lib/receipt';
import { Spinner } from './ui';

/** 읽는 중인지. 버튼이 여러 화면에 있고, 읽는 동안 탭을 옮겨도 계속 읽는다 */
const useReading = create<{ busy: boolean }>()(() => ({ busy: false }));

const read = async (trip: Trip, file: File) => {
  useReading.setState({ busy: true });
  try {
    const draft = await readReceipt(useApp.getState().settings, trip, file);
    if (!location.hash.includes(trip.id)) return toast('여행 화면을 벗어나서 읽은 영수증을 넣지 못했어요. 다시 찍어 주세요.', 'error');
    toast('영수증을 읽었어요. 금액을 확인하고 저장해 주세요.', 'success');
    openExpense(newExpense(trip, { ...draft }));
  } catch (e) {
    toast(e instanceof AIError ? e.message : '영수증을 읽지 못했어요. 다시 시도해 주세요.', 'error');
  } finally {
    useReading.setState({ busy: false });
  }
};

/** 영수증 사진을 찍거나 골라 AI로 읽는다. 읽은 값은 지출 입력 창에 채워서 확인하게 한다 */
export default function ReceiptButton({ trip, className = 'btn-soft py-1.5' }: { trip: Trip; className?: string }) {
  const settings = useApp((s) => s.settings);
  const busy = useReading((s) => s.busy);
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void read(trip, f);
        }}
      />
      <button
        className={className}
        disabled={busy}
        title="영수증 사진을 찍으면 AI가 가게, 금액, 분류를 채워요"
        onClick={() => {
          if (!navigator.onLine) return toast('영수증 읽기는 인터넷이 연결되어 있어야 해요.', 'error');
          if (!aiConfigured(settings)) return toast('설정에서 AI를 먼저 연결해 주세요.', 'error');
          input.current?.click();
        }}
      >
        {busy ? <Spinner /> : <Camera size={15} />} {busy ? '읽는 중' : '영수증'}
      </button>
    </>
  );
}
