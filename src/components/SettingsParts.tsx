import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, XCircle } from 'lucide-react';
import { G_SKU_LABEL, loadGoogleServer, useGServer, type GSku } from '../lib/gquota';
import { clsx } from '../lib/utils';

export function SecretInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        className="input pr-10 font-mono text-sm"
        type={show ? 'text' : 'password'}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value.trim())}
      />
      <button type="button" className="icon-btn absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2" onClick={() => setShow((s) => !s)} aria-label="보기">
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

/** 함께 쓰는 구글 키의 이번 달 사용량 */
export function GoogleUsage({ status }: { status: string | null }) {
  const g = useGServer();
  useEffect(() => {
    void loadGoogleServer(); // 최신 숫자로
  }, []);
  const skus = (Object.keys(G_SKU_LABEL) as GSku[]).filter((k) => g.caps[k] != null);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold">이번 달 구글 사용량</p>
        {status === 'ready' && (
          <span className="flex items-center gap-1 text-xs text-emerald-600">
            <CheckCircle2 size={13} /> 연결됨
          </span>
        )}
        {status === 'error' && (
          <span className="flex items-center gap-1 text-xs text-rose-600">
            <XCircle size={13} /> 키 확인 필요
          </span>
        )}
      </div>
      <dl className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {skus.map((k) => {
          const used = g.used[k] ?? 0;
          const cap = g.caps[k] ?? 0;
          const pct = cap ? Math.min(100, (used / cap) * 100) : 100;
          return (
            <div key={k} className="py-2">
              <div className="flex justify-between text-sm">
                <dt>{G_SKU_LABEL[k]}</dt>
                <dd className="tabular-nums text-slate-500">
                  {used.toLocaleString()} / {cap.toLocaleString()}
                </dd>
              </div>
              <div className="mt-1 h-1 rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={clsx('h-1 rounded-full', pct >= 100 ? 'bg-rose-500' : pct >= 75 ? 'bg-amber-500' : 'bg-slate-700 dark:bg-slate-300')}
                  style={{ width: `${Math.max(pct, used ? 2 : 0)}%` }}
                />
              </div>
            </div>
          );
        })}
      </dl>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">
        {g.month && `${g.month} 기준(미국 태평양 시간). `}
        한도는 기능마다 구글 무료 사용량의 80%로 잡았어요. 한도에 닿은 기능만 그달 끝까지 무료 지도·검색으로 바뀌고, 다음 달에 다시 구글로 돌아와요.
        구글 사진은 볼 때마다 요금이 붙어서 쓰지 않아요 — 사진과 리뷰는 장소의 '구글 지도에서 보기'로 확인하세요.
      </p>
    </div>
  );
}

export function Section({ title, desc, children }: { title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="display text-lg">{title}</h2>
      {desc && <div className="mt-0.5 text-sm text-slate-500">{desc}</div>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}
