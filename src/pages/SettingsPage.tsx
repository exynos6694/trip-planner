import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { ArrowLeft, Eye, EyeOff, ExternalLink, RefreshCw, Download, Upload, Smartphone, Trash2, CheckCircle2, XCircle, Zap } from 'lucide-react';
import type { AIProvider, Settings, TravelMode } from '../types';
import { DEFAULT_MODELS, engineOf, mapsKeyOf, toast, useApp, useMaps, usingServerMaps } from '../store';
import { G_SKU_LABEL, loadGoogleServer, useGServer, type GSku } from '../lib/gquota';
import { nav } from '../hooks/useHash';
import { CUSTOM_PRESETS, listModels, PROVIDER_META, runAI, usingServerAI } from '../lib/ai';
import { inviteLink, rename, serverFetch, useSync } from '../lib/sync';
import { getMe } from '../lib/me';
import { exportTripsJSON, parseImportFile, settingsLink } from '../lib/exporters';
import { CURRENCIES, MODE_META, copyText, clsx } from '../lib/utils';
import { Spinner, Modal } from '../components/ui';

function SecretInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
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
function GoogleUsage({ status }: { status: string | null }) {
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

/** 서버의 Grok(xAI) 연결 상태와 이번 달 쓴 금액 */
function GrokUsage() {
  const [u, setU] = useState<{ model: string; usd: number; cap: number; calls: number } | null>(null);
  useEffect(() => {
    serverFetch('/api/grok/usage')
      .then((r) => (r.ok ? r.json() : null))
      .then(setU)
      .catch(() => setU(null));
  }, []);
  const pct = u && u.cap ? Math.min(100, (u.usd / u.cap) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold">Grok (xAI) 실시간 검색</p>
        <span className="flex items-center gap-1 text-xs text-emerald-600">
          <CheckCircle2 size={13} /> 서버에 연결됨{u ? ` · ${u.model}` : ''}
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        일정의 'Grok 현장 체크'와 여행 비서의 'Grok 실시간 검색'에 쓰여요. X 게시물과 웹을 찾아보고 출처를 붙여 답해요.
      </p>
      {u && (
        <div className="mt-2">
          <div className="flex justify-between text-xs text-slate-500">
            <span>이번 달 {u.calls}회 사용</span>
            <span className="tabular-nums">
              ${u.usd.toFixed(2)} / ${u.cap}
            </span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className={clsx('h-full rounded-full', pct >= 90 ? 'bg-rose-500' : 'bg-slate-900 dark:bg-slate-100')} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-slate-400">한도에 닿으면 다음 달까지 Grok 기능이 멈춰요 (서버 설정 GROK_MONTHLY_USD).</p>
        </div>
      )}
    </div>
  );
}

function Section({ title, desc, children }: { title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="display text-lg">{title}</h2>
      {desc && <div className="mt-0.5 text-sm text-slate-500">{desc}</div>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

interface BIPEvent extends Event {
  prompt: () => Promise<void>;
}

export default function SettingsPage() {
  const settings = useApp((s) => s.settings);
  const setSettings = useApp((s) => s.setSettings);
  const trips = useApp((s) => s.trips);
  const replaceAll = useApp((s) => s.replaceAll);
  const mapsStatus = useMaps((s) => s.status);
  const mapsError = useMaps((s) => s.error);
  const [loadedMap] = useState(() => {
    const st = useApp.getState().settings;
    return `${engineOf(st)}|${mapsKeyOf(st)}`;
  });
  const engine = engineOf(settings);
  const serverMaps = usingServerMaps(settings);
  const mapChanged = `${engine}|${mapsKeyOf(settings)}` !== loadedMap;
  const fileRef = useRef<HTMLInputElement>(null);
  const [models, setModels] = useState<Partial<Record<AIProvider, string[]>>>({});
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState<null | 'run' | { ok: boolean; text: string }>(null);
  const [transfer, setTransfer] = useState<{ link: string; qr: string | null } | null>(null);
  const [invite, setInvite] = useState<{ link: string; qr: string | null } | null>(null);
  const sync = useSync();
  const shared = sync.mode === 'shared';
  const grokOn = sync.grok;
  const [myName, setMyName] = useState(getMe().name);
  const serverAI = usingServerAI(settings);
  const [installEvt, setInstallEvt] = useState<BIPEvent | null>(null);

  useEffect(() => {
    const h = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as BIPEvent);
    };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  const p = settings.aiProvider;
  const meta = PROVIDER_META[p];
  const setKey = (v: string) => setSettings({ aiKeys: { ...settings.aiKeys, [p]: v } });
  const setModel = (v: string) => setSettings({ aiModels: { ...settings.aiModels, [p]: v } });

  const fetchModels = async () => {
    setLoadingModels(true);
    try {
      const list = await listModels(settings, p);
      setModels((m) => ({ ...m, [p]: list }));
      toast(`모델 ${list.length}개를 불러왔어요`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoadingModels(false);
    }
  };

  const test = async () => {
    setTesting('run');
    try {
      const text = await runAI(settings, {
        system: '짧게 답하세요.',
        messages: [{ role: 'user', content: '연결 테스트입니다. "연결 성공!"이라고 한 문장으로 답해 주세요.' }],
      });
      setTesting({ ok: true, text: text.trim().slice(0, 200) });
    } catch (e) {
      setTesting({ ok: false, text: (e as Error).message });
    }
  };

  const modelOptions = [...new Set([...(models[p] ?? []), ...meta.models])];

  return (
    <div className="min-h-full">
      <header className="safe-top sticky top-0 z-20 border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-3 py-3">
          <button className="icon-btn" onClick={() => (history.length > 1 ? history.back() : nav('/'))} aria-label="뒤로">
            <ArrowLeft size={20} />
          </button>
          <h1 className="display text-[19px]">설정</h1>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-24 pt-4">
        {shared ? (
          <p className="border-l-2 border-slate-900 py-0.5 pl-3 text-xs leading-relaxed text-slate-600 dark:border-slate-300 dark:text-slate-300">
            <b>함께 쓰는 모드</b>예요. 여행 일정은 서버에 저장되어 접속한 모두가 같은 내용을 보고 고칠 수 있어요. 직접 넣은 API 키와 화면 설정은 이 기기에만 저장돼요.
          </p>
        ) : (
          <p className="border-l-2 border-slate-900 py-0.5 pl-3 text-xs leading-relaxed text-slate-600 dark:border-slate-300 dark:text-slate-300">
            모든 API 키와 여행 데이터는 <b>이 기기의 브라우저에만</b> 저장돼요. 서버로 보내지 않고, 각 회사 API로 직접 요청합니다.
          </p>
        )}

        {shared && (
          <Section title="함께 쓰기" desc="새로 추가한 장소·경비·준비물·예약에 내 이름이 붙어요.">
            <div>
              <label className="label">내 이름</label>
              <div className="flex gap-2">
                <input className="input" maxLength={20} value={myName} onChange={(e) => setMyName(e.target.value)} />
                <button
                  className="btn-outline shrink-0"
                  disabled={!myName.trim() || myName.trim() === getMe().name}
                  onClick={() => {
                    rename(myName);
                    setMyName(getMe().name);
                    toast('이름을 바꿨어요. 앞으로 추가하는 항목에 새 이름이 붙어요.', 'success');
                  }}
                >
                  저장
                </button>
              </div>
            </div>
            <button
              className="btn-soft"
              onClick={async () => {
                const link = inviteLink();
                const qr = await QRCode.toDataURL(link, { margin: 1, width: 360, errorCorrectionLevel: 'M' }).catch(() => null);
                setInvite({ link, qr });
              }}
            >
              친구 초대 링크 · QR
            </button>
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className={clsx('h-1.5 w-1.5 rounded-full', sync.online ? 'bg-emerald-500' : 'bg-amber-500')} />
              {sync.online ? '서버에 연결됨' : '서버에 연결되지 않음 (고친 내용은 연결되면 저장돼요)'}
              {sync.pending > 0 && ` · 저장 대기 ${sync.pending}건`}
            </p>
          </Section>
        )}

        <Section
          title="지도"
          desc={
            serverMaps
              ? '함께 쓰는 구글 지도 키가 있어서 기본은 구글 지도예요. 무료 사용량 안에서만 써요.'
              : '무료 지도로 바로 쓸 수 있어요. 구글 지도는 키와 결제 계정이 있을 때만 고르세요.'
          }
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ['free', '무료 지도', 'OpenStreetMap · 키·결제 없음', '지도, 장소 검색, 도보·자전거·차 경로가 무료예요. 대중교통은 AI 이동 안내로 보완해요.'],
                [
                  'google',
                  '구글 지도',
                  serverMaps ? '함께 쓰는 키 · 무료 사용량 안에서만' : 'API 키 필요 · 월 무료 한도',
                  serverMaps ? '평점·리뷰 수·영업시간·대중교통 실제 시간까지 나와요.' : '평점·사진·대중교통 실제 시간까지 나와요. 결제 계정 등록이 필요해요.',
                ],
              ] as const
            ).map(([k, title, sub, desc]) => (
              <button
                key={k}
                className={clsx(
                  'rounded-xl border p-3 text-left transition',
                  engine === k ? 'border-slate-900 bg-slate-50 dark:border-slate-200 dark:bg-slate-800/60' : 'border-slate-200 hover:border-slate-400 dark:border-slate-700',
                )}
                onClick={() => setSettings({ mapEngine: k, mapEngineSet: true })}
              >
                <p className="font-semibold">
                  {engine === k ? '● ' : '○ '}
                  {title}
                </p>
                <p className="text-xs text-slate-500">{sub}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{desc}</p>
              </button>
            ))}
          </div>
          {mapChanged && (
            <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              바뀐 지도 설정은 새로고침하면 적용돼요.
              <button className="btn-primary ml-auto py-1 text-xs" onClick={() => location.reload()}>
                <RefreshCw size={13} /> 적용 (새로고침)
              </button>
            </div>
          )}

          {engine === 'free' && (
            <p className="text-xs leading-relaxed text-slate-500">
              지도 © OpenStreetMap 기여자 · 타일 OpenFreeMap · 검색 Photon·Nominatim · 경로 OSRM(FOSSGIS). 모두 무료 공개 서비스라 과금이 없어요.
              한국어 이름이 지도에 없는 가게는 현지어·영어로 검색하거나, AI 키가 있으면 자동으로 바꿔서 찾아요.
            </p>
          )}

          {engine === 'google' && serverMaps && <GoogleUsage status={mapChanged ? null : mapsStatus} />}

          {engine === 'google' && !serverMaps && (
            <>
              <div>
                <label className="label">구글 지도 API 키</label>
                <SecretInput value={settings.mapsKey} onChange={(v) => setSettings({ mapsKey: v })} placeholder={import.meta.env.VITE_GOOGLE_MAPS_API_KEY ? '.env 키 사용 중' : 'AIza...'} />
                <div className="mt-1.5 flex items-center gap-2 text-xs">
                  {!mapChanged && mapsStatus === 'ready' && <span className="flex items-center gap-1 text-emerald-600"><CheckCircle2 size={13} /> 연결됨</span>}
                  {!mapChanged && mapsStatus === 'loading' && <span className="flex items-center gap-1 text-slate-500"><Spinner size={12} /> 불러오는 중</span>}
                  {!mapChanged && mapsStatus === 'error' && <span className="flex items-center gap-1 text-rose-600"><XCircle size={13} /> {mapsError}</span>}
                  {!mapsKeyOf(settings) && <span className="text-slate-400">키가 없으면 무료 지도를 써요</span>}
                </div>
              </div>
              <div>
                <label className="label">Map ID (선택)</label>
                <input className="input font-mono text-sm" placeholder="비워두면 DEMO_MAP_ID" value={settings.mapId} onChange={(e) => setSettings({ mapId: e.target.value.trim() })} />
              </div>
              <details className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
                <summary className="cursor-pointer font-semibold">키 발급 방법 (5분)</summary>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-600 dark:text-slate-300">
                  <li>
                    <a className="text-slate-900 underline underline-offset-2 dark:text-slate-100" href="https://console.cloud.google.com/google/maps-apis/credentials" target="_blank" rel="noreferrer">
                      Google Cloud 콘솔 <ExternalLink size={11} className="inline" />
                    </a>
                    에서 프로젝트를 만들고 결제 계정을 연결해요 (매달 무료 사용량 있음).
                  </li>
                  <li>
                    <b>API 및 서비스 → 라이브러리</b>에서 아래 3개를 <b>사용 설정</b>:
                    <ul className="mt-1 list-disc pl-5">
                      <li>Maps JavaScript API</li>
                      <li>Places API (New)</li>
                      <li>Routes API</li>
                    </ul>
                  </li>
                  <li><b>사용자 인증 정보 → API 키 만들기</b> 후 여기에 붙여넣기.</li>
                  <li>
                    보안: 키 설정에서 <b>HTTP 리퍼러 제한</b>에 이 앱 주소(예: <code>http://localhost:5173/*</code>, 배포 주소)를 추가하세요.
                  </li>
                  <li>
                    과금 방지: <b>Google Maps Platform → 할당량</b>에서 API별 하루 요청 수 상한을 낮게 잡아 두세요.
                  </li>
                </ol>
                <p className="mt-2 text-xs text-slate-500">한국 안에서는 구글이 도보·자동차 경로를 주지 않아, 그 구간은 무료 경로(OSRM)로 계산해요.</p>
              </details>
            </>
          )}
        </Section>

        <Section title="AI 모델" desc="가지고 있는 API 키를 넣고 사용할 모델을 고르세요. 일정 생성, 여행 비서, 준비물 추천에 쓰여요.">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {(Object.keys(PROVIDER_META) as AIProvider[]).map((k) => (
              <button
                key={k}
                className={clsx(
                  'relative rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition',
                  p === k ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border-slate-200 hover:border-slate-400 dark:border-slate-700',
                )}
                onClick={() => {
                  setSettings({ aiProvider: k });
                  setTesting(null);
                }}
              >
                {PROVIDER_META[k].label}
                {(k === 'custom' ? settings.customBaseUrl : settings.aiKeys[k]) && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-emerald-500" />}
              </button>
            ))}
          </div>

          {serverAI && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              서버에 연결된 BAZE AI를 쓰고 있어요. <b>키를 넣지 않아도</b> 바로 쓸 수 있어요. (내 키를 넣으면 그 키를 대신 써요)
            </p>
          )}

          {p === 'baze' && !serverAI && (
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
              BAZE 키 하나로 Claude, GPT, Gemini 등을 골라 쓸 수 있어요. 키는 BAZE 화면 왼쪽 아래 <b>API Gateway</b>에서 만들고, 만들 때 한 번만 보여요.
              사용 요금은 키를 만든 BAZE 계정으로 청구돼요.
            </p>
          )}

          {p === 'custom' && (
            <div>
              <label className="label">API 주소 (OpenAI 호환 /v1)</label>
              <input className="input font-mono text-sm" placeholder="https://api.example.com/v1" value={settings.customBaseUrl} onChange={(e) => setSettings({ customBaseUrl: e.target.value.trim() })} />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {CUSTOM_PRESETS.map((c) => (
                  <button
                    key={c.label}
                    className="chip px-2 py-0.5 text-xs"
                    onClick={() => setSettings({ customBaseUrl: c.url, aiModels: { ...settings.aiModels, custom: c.model } })}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="label flex items-center justify-between">
              <span>API 키</span>
              {meta.keyUrl && (
                <a className="font-normal text-slate-900 underline underline-offset-2 dark:text-slate-100" href={meta.keyUrl} target="_blank" rel="noreferrer">
                  키 발급 페이지
                </a>
              )}
            </label>
            <SecretInput value={settings.aiKeys[p]} onChange={setKey} placeholder={meta.placeholder} />
          </div>

          <div>
            <label className="label">모델</label>
            <div className="flex gap-2">
              <input className="input font-mono text-sm" list={`models-${p}`} value={settings.aiModels[p]} onChange={(e) => setModel(e.target.value.trim())} placeholder={DEFAULT_MODELS[p] || 'model-name'} />
              <datalist id={`models-${p}`}>
                {modelOptions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <button className="btn-outline shrink-0" onClick={fetchModels} disabled={loadingModels || (!settings.aiKeys[p] && p !== 'custom' && !serverAI)}>
                {loadingModels ? <Spinner /> : <RefreshCw size={15} />} 목록
              </button>
            </div>
            {modelOptions.length > 0 && (
              <div className="mt-1.5 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                {modelOptions.slice(0, 30).map((m) => (
                  <button key={m} className={clsx('chip px-2 py-0.5 font-mono text-[11px]', settings.aiModels[p] === m && 'chip-on')} onClick={() => setModel(m)}>
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>

          {(p === 'anthropic' || (p === 'baze' && /^claude/i.test(settings.aiModels.baze || ''))) && (
            <div>
              <label className="label">생각 깊이 (effort)</label>
              <select className="input text-sm" value={settings.claudeEffort} onChange={(e) => setSettings({ claudeEffort: e.target.value as Settings['claudeEffort'] })}>
                <option value="">모델 기본값</option>
                <option value="low">low · 빠르고 저렴</option>
                <option value="medium">medium</option>
                <option value="high">high · 꼼꼼하게</option>
                <option value="xhigh">xhigh</option>
                <option value="max">max · 최고 품질</option>
              </select>
              {p === 'anthropic' && (
                <p className="mt-1 text-xs text-slate-500">
                  지원 모델(Opus 5.5 등)에서는 거절 시 자동으로 다른 Claude 모델로 이어서 답하는 서버 측 폴백이 켜져 있어요.
                </p>
              )}
            </div>
          )}

          <div className="flex items-start gap-2">
            <button className="btn-soft" onClick={test} disabled={testing === 'run'}>
              {testing === 'run' ? <Spinner /> : <Zap size={15} />} 연결 테스트
            </button>
            {testing && testing !== 'run' && (
              <p className={clsx('flex-1 text-sm', testing.ok ? 'text-emerald-600' : 'text-rose-600')}>
                {testing.text}
              </p>
            )}
          </div>
        </Section>

        {grokOn && (
          <Section title="Grok">
            <GrokUsage />
          </Section>
        )}

        <Section title="기본값">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">화면 모드</label>
              <div className="flex gap-1.5">
                {(['system', 'light', 'dark'] as const).map((t) => (
                  <button key={t} className={clsx('chip', settings.theme === t && 'chip-on')} onClick={() => setSettings({ theme: t })}>
                    {t === 'system' ? '자동' : t === 'light' ? '라이트' : '다크'}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">내 통화 (경비 합계 기준)</label>
              <select className="input" value={settings.homeCurrency} onChange={(e) => setSettings({ homeCurrency: e.target.value })}>
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">새 여행 기본 이동수단</label>
              <select className="input" value={settings.defaultMode} onChange={(e) => setSettings({ defaultMode: e.target.value as TravelMode })}>
                {(Object.keys(MODE_META) as TravelMode[]).map((m) => (
                  <option key={m} value={m}>
                    {MODE_META[m].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">기본 체류 시간</label>
              <select className="input" value={settings.defaultDuration} onChange={(e) => setSettings({ defaultDuration: Number(e.target.value) })}>
                {[30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m}분
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Section>

        <Section title="휴대폰에서 쓰기">
          <div className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <p>
              <b>앱처럼 설치:</b> 아이폰은 Safari <b>공유 → 홈 화면에 추가</b>, 안드로이드는 Chrome <b>메뉴 → 앱 설치</b>.
            </p>
            {installEvt && (
              <button className="btn-primary" onClick={() => installEvt.prompt()}>
                <Download size={15} /> 이 기기에 앱 설치
              </button>
            )}
            <p>
              <b>설정 옮기기:</b> 아래 버튼으로 만든 QR을 휴대폰으로 찍으면 API 키 설정이 그대로 옮겨져요. 여행 일정은 각 여행의 <b>공유</b> 버튼으로 옮기세요.
            </p>
          </div>
          <button
            className="btn-outline"
            onClick={async () => {
              const link = settingsLink(settings);
              const qr = await QRCode.toDataURL(link, { margin: 1, width: 360, errorCorrectionLevel: 'L' }).catch(() => null);
              setTransfer({ link, qr });
            }}
          >
            <Smartphone size={15} /> 다른 기기로 설정 보내기
          </button>
        </Section>

        <Section title="데이터" desc={shared ? `여행 ${trips.length}개가 서버에 함께 저장돼요. (서버가 매일 자동 백업해요)` : `여행 ${trips.length}개가 이 브라우저에 저장되어 있어요.`}>
          <div className="flex flex-wrap gap-2">
            <button className="btn-outline" onClick={() => exportTripsJSON(trips, 'trip-planner-backup')} disabled={!trips.length}>
              <Download size={15} /> 전체 백업
            </button>
            <button className="btn-outline" onClick={() => fileRef.current?.click()}>
              <Upload size={15} /> 백업 불러오기
            </button>
            {/* 함께 쓰는 중에는 모두의 일정이 지워지므로 숨긴다 */}
            {!shared && (
              <button
                className="btn-danger"
                onClick={() => {
                  if (!confirm('모든 여행을 삭제할까요? 되돌릴 수 없어요. (먼저 백업을 권장해요)')) return;
                  replaceAll([]);
                  toast('모든 여행을 삭제했어요');
                }}
                disabled={!trips.length}
              >
                <Trash2 size={15} /> 전체 삭제
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                try {
                  const list = await parseImportFile(f);
                  const ids = new Set(trips.map((t) => t.id));
                  const fresh = list.filter((t) => !ids.has(t.id));
                  replaceAll([...fresh, ...trips.map((t) => list.find((x) => x.id === t.id) ?? t)]);
                  toast(`${list.length}개 여행을 불러왔어요`, 'success');
                } catch {
                  toast('파일을 읽을 수 없어요', 'error');
                }
              }}
            />
          </div>
        </Section>
      </main>

      <Modal open={!!invite} onClose={() => setInvite(null)} title="친구 초대">
        {invite && (
          <div className="space-y-3 text-sm">
            <p>이 링크(또는 QR)로 들어오면 이름만 정하고 바로 같은 일정을 볼 수 있어요.</p>
            {invite.qr && <img src={invite.qr} alt="초대 QR" className="mx-auto h-56 w-56 rounded-xl bg-white p-2" />}
            <button
              className="btn-outline w-full"
              onClick={async () => {
                await copyText(invite.link);
                toast('초대 링크를 복사했어요', 'success');
              }}
            >
              링크 복사
            </button>
            <p className="text-xs text-slate-500">링크에 입장 코드가 들어 있어요. 함께 여행하는 사람에게만 보내 주세요.</p>
          </div>
        )}
      </Modal>

      <Modal open={!!transfer} onClose={() => setTransfer(null)} title="다른 기기로 설정 보내기">
        {transfer && (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              이 QR/링크에는 API 키가 들어 있어요. 본인 기기에서만 열고, 다른 사람에게 보내지 마세요.
            </p>
            {transfer.qr && <img src={transfer.qr} alt="설정 QR" className="mx-auto h-56 w-56 rounded-xl bg-white p-2" />}
            <button
              className="btn-outline w-full"
              onClick={async () => {
                await copyText(transfer.link);
                toast('링크를 복사했어요', 'success');
              }}
            >
              링크 복사
            </button>
            <p className="text-xs text-slate-500">휴대폰이 이 앱과 같은 주소로 접속할 수 있어야 해요 (배포 주소 또는 같은 와이파이의 PC 주소).</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
