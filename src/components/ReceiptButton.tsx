import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import type { Trip } from '../types';
import { toast, useApp } from '../store';
import { AIError, aiConfigured } from '../lib/ai';
import { readReceipt, type ReceiptDraft } from '../lib/receipt';
import { Spinner } from './ui';

/** 영수증 사진을 찍거나 골라 AI로 읽는다. 읽은 값은 onRead로 넘겨 지출 입력 창에서 확인하게 한다 */
export default function ReceiptButton({ trip, onRead, className = 'btn-soft py-1.5' }: { trip: Trip; onRead: (d: ReceiptDraft) => void; className?: string }) {
  const settings = useApp((s) => s.settings);
  const input = useRef<HTMLInputElement>(null);
  const ctl = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => ctl.current?.abort(), []);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    try {
      const d = await readReceipt(settings, trip, file, c.signal);
      if (c.signal.aborted) return;
      toast('영수증을 읽었어요. 금액을 확인하고 저장해 주세요.', 'success');
      onRead(d);
    } catch (e) {
      if (c.signal.aborted) return;
      toast(e instanceof AIError ? e.message : '영수증을 읽지 못했어요. 다시 시도해 주세요.', 'error');
    } finally {
      if (ctl.current === c) {
        ctl.current = null;
        setBusy(false);
      }
    }
  };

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
          void pick(f);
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
