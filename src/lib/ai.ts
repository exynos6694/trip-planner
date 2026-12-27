import type AnthropicT from '@anthropic-ai/sdk';

// 번들 크기를 줄이기 위해 Claude SDK는 필요할 때만 불러온다
let sdkPromise: Promise<typeof AnthropicT> | null = null;
const loadSDK = () => (sdkPromise ??= import('@anthropic-ai/sdk').then((m) => m.default));
import type { AIProvider, Settings } from '../types';

export interface AIImage {
  /** 예: image/jpeg */
  mime: string;
  /** base64 (data: 머리말 없이) */
  data: string;
}

export interface AIMessage {
  role: 'user' | 'assistant';
  content: string;
  /** 함께 보낼 사진 (영수증 읽기 등). 사진을 볼 수 있는 모델이어야 한다 */
  images?: AIImage[];
}

export interface AIRequest {
  system: string;
  messages: AIMessage[];
  /** JSON 응답을 원할 때 */
  json?: boolean;
  onText?: (delta: string, full: string) => void;
  signal?: AbortSignal;
}

/** BAZE API 게이트웨이: Claude는 Anthropic 방식(/claude), 나머지는 OpenAI 호환 방식으로 부른다 */
export const BAZE_BASE = 'https://factchat-cloud.mindlogic.ai/v1/gateway';
const isClaude = (model: string) => /^claude/i.test(model);

/** 공유 서버가 BAZE 요청을 대신 보내 줄 때 (키는 서버에만). 개인 키를 넣으면 그 키를 우선 쓴다 */
let aiProxy: { base: string; headers: () => Record<string, string> } | null = null;
export const setAIProxy = (p: typeof aiProxy) => {
  aiProxy = p;
};
export const usingServerAI = (s: Settings) => s.aiProvider === 'baze' && !s.aiKeys.baze && !!aiProxy;
const bazeRoute = (s: Settings) =>
  usingServerAI(s) ? { base: aiProxy!.base, key: 'server', headers: aiProxy!.headers() } : { base: BAZE_BASE, key: s.aiKeys.baze, headers: undefined };

export const PROVIDER_META: Record<AIProvider, { label: string; keyUrl: string; placeholder: string; models: string[] }> = {
  baze: {
    label: 'BAZE (게이트웨이)',
    keyUrl: '',
    placeholder: 'baze_...',
    models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'gpt-6.1-terra', 'gemini-3.8-flash'],
  },
  anthropic: {
    label: 'Claude (Anthropic)',
    keyUrl: 'https://platform.claude.com/settings/keys',
    placeholder: 'sk-ant-...',
    models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'],
  },
  openai: {
    label: 'OpenAI (GPT)',
    keyUrl: 'https://platform.openai.com/api-keys',
    placeholder: 'sk-...',
    // 추천 목록일 뿐이다. 실제로 쓸 수 있는 모델은 설정의 '목록' 버튼으로 불러온다
    models: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-5', 'gpt-5-mini'],
  },
  gemini: {
    label: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    placeholder: 'AIza...',
    models: ['gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-pro', 'gemini-2.5-flash'],
  },
  custom: {
    label: 'OpenAI 호환 (기타)',
    keyUrl: '',
    placeholder: 'API 키',
    models: [],
  },
};

export const CUSTOM_PRESETS = [
  { label: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'xAI Grok', url: 'https://api.x.ai/v1', model: 'grok-4' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { label: 'Mistral', url: 'https://api.mistral.ai/v1', model: 'mistral-large-latest' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5-mini' },
  { label: 'Perplexity', url: 'https://api.perplexity.ai', model: 'sonar' },
  { label: 'Ollama (로컬)', url: 'http://localhost:11434/v1', model: 'llama3.1' },
];

export const aiConfigured = (s: Settings) => {
  const p = s.aiProvider;
  if (p === 'custom') return !!s.customBaseUrl && !!s.aiModels.custom;
  if (p === 'baze') return !!s.aiKeys.baze || !!aiProxy;
  return !!s.aiKeys[p];
};

export class AIError extends Error {}

/** 공통 진입점: 스트리밍으로 받고 전체 텍스트를 반환 */
export const runAI = async (s: Settings, req: AIRequest): Promise<string> => {
  const p = s.aiProvider;
  if (!aiConfigured(s)) throw new AIError('설정에서 AI API 키를 먼저 입력해 주세요.');
  const model = s.aiModels[p];
  if (!model) throw new AIError('설정에서 사용할 모델을 선택해 주세요.');
  switch (p) {
    case 'baze': {
      const r = bazeRoute(s);
      return isClaude(model)
        ? runAnthropic(r.key, model, s.claudeEffort, req, 64000, `${r.base}/claude`, r.headers)
        : runOpenAICompat(r.base, r.key, model, req, false, 'BAZE', r.headers);
    }
    case 'anthropic':
      return runAnthropic(s.aiKeys.anthropic, model, s.claudeEffort, req);
    case 'openai':
      return runOpenAICompat('https://api.openai.com/v1', s.aiKeys.openai, model, req, true);
    case 'gemini':
      return runGemini(s.aiKeys.gemini, model, req);
    case 'custom':
      return runOpenAICompat(s.customBaseUrl.replace(/\/+$/, ''), s.aiKeys.custom, model, req, false);
  }
};

/* ---------------- Claude ---------------- */

// 거절(refusal) 시 서버에서 자동으로 다른 모델로 이어가는 기능을 지원하는 모델
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

const runAnthropic = async (
  apiKey: string,
  model: string,
  effort: Settings['claudeEffort'],
  req: AIRequest,
  maxTokens = 64000,
  /** 게이트웨이(BAZE 등)를 거칠 때의 주소 */
  baseURL?: string,
  extraHeaders?: Record<string, string>,
): Promise<string> => {
  const Anthropic = await loadSDK();
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, ...(baseURL ? { baseURL } : {}), ...(extraHeaders ? { defaultHeaders: extraHeaders } : {}) });
  const who = baseURL ? 'BAZE' : 'Claude';
  const system = req.json ? `${req.system}\n\n반드시 유효한 JSON 객체 하나만 출력하세요. 설명이나 코드펜스 없이.` : req.system;
  const base = {
    model,
    max_tokens: maxTokens,
    system,
    messages: req.messages.map((m) => ({
      role: m.role,
      content: m.images?.length
        ? [
            ...m.images.map((im) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: im.mime as 'image/jpeg', data: im.data } })),
            { type: 'text' as const, text: m.content },
          ]
        : m.content,
    })),
    ...(effort ? { output_config: { effort } } : {}),
  };
  let full = '';
  try {
    const onText = (delta: string) => {
      full += delta;
      req.onText?.(delta, full);
    };
    let stopReason: string | null;
    // 서버 측 폴백(베타)은 Anthropic에 직접 연결할 때만
    if (!baseURL && FALLBACK_MODELS.has(model)) {
      const stream = client.beta.messages.stream(
        { ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' },
        { signal: req.signal },
      );
      stream.on('text', onText);
      stopReason = (await stream.finalMessage()).stop_reason;
    } else {
      const stream = client.messages.stream(base, { signal: req.signal });
      stream.on('text', onText);
      stopReason = (await stream.finalMessage()).stop_reason;
    }
    const msg = { stop_reason: stopReason };
    if (msg.stop_reason === 'refusal') {
      throw new AIError('모델이 이 요청에 답하지 않았어요. 질문을 바꿔서 다시 시도해 주세요.');
    }
    return full;
  } catch (e) {
    if (e instanceof AIError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AIError(`${who} API 키가 올바르지 않아요.`);
    if (e instanceof Anthropic.PermissionDeniedError) throw new AIError(`${who}: 이 키로는 '${model}' 모델을 쓸 권한이 없어요.`);
    if (e instanceof Anthropic.RateLimitError) throw new AIError('요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
    if (e instanceof Anthropic.NotFoundError) throw new AIError(`'${model}' 모델을 찾을 수 없어요. 설정에서 모델을 다시 골라 주세요.`);
    if (e instanceof Anthropic.BadRequestError) {
      // 구형 모델은 출력 토큰 한도가 작다
      if (/max_tokens/i.test(e.message) && maxTokens > 8192 && !full) {
        return runAnthropic(apiKey, model, effort, req, 8192, baseURL, extraHeaders);
      }
      throw new AIError(`${who} 요청 오류: ${e.message}`);
    }
    if (e instanceof Anthropic.APIUserAbortError) throw e;
    if (e instanceof Anthropic.APIError) throw new AIError(`${who} 오류 (${e.status ?? '네트워크'}): ${e.message}`);
    throw e;
  }
};

/* ---------------- OpenAI / 호환 API ---------------- */

const readSSE = async (res: Response, onData: (data: string) => void) => {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line.startsWith('data:')) onData(line.slice(5).trim());
    }
  }
  const rest = buf.trim();
  if (rest.startsWith('data:')) onData(rest.slice(5).trim());
};

const httpError = async (res: Response, who: string) => {
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.message || j?.detail?.message || (typeof j?.detail === 'string' && j.detail) || JSON.stringify(j).slice(0, 200);
  } catch {
    detail = res.statusText;
  }
  if (res.status === 401 || res.status === 403) return new AIError(`${who} API 키가 올바르지 않거나 권한이 없어요. (${detail})`);
  if (res.status === 404) return new AIError(`${who}: 모델이나 주소를 찾을 수 없어요. 설정을 확인해 주세요. (${detail})`);
  if (res.status === 429) return new AIError(`${who}: 요청 한도를 초과했어요. 잠시 후 다시 시도해 주세요.`);
  return new AIError(`${who} 오류 ${res.status}: ${detail}`);
};

const runOpenAICompat = async (
  baseUrl: string,
  apiKey: string,
  model: string,
  req: AIRequest,
  isOpenAI: boolean,
  label?: string,
  extraHeaders?: Record<string, string>,
): Promise<string> => {
  const who = label || (isOpenAI ? 'OpenAI' : 'AI 서버');
  const system = req.json ? `${req.system}\n\n반드시 유효한 JSON 객체 하나만 출력하세요.` : req.system;
  const body: Record<string, unknown> = {
    model,
    stream: true,
    messages: [
      { role: 'system', content: system },
      ...req.messages.map((m) => ({
        role: m.role,
        content: m.images?.length
          ? [{ type: 'text', text: m.content }, ...m.images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.data}` } }))]
          : m.content,
      })),
    ],
  };
  if (req.json && isOpenAI) body.response_format = { type: 'json_object' };
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...extraHeaders };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: req.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new AIError(`${who}에 연결할 수 없어요. 주소와 네트워크(CORS)를 확인해 주세요.`);
  }
  if (!res.ok) throw await httpError(res, who);
  let full = '';
  await readSSE(res, (data) => {
    if (data === '[DONE]') return;
    try {
      const j = JSON.parse(data);
      const delta: string = j.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        full += delta;
        req.onText?.(delta, full);
      }
    } catch {
      /* keep-alive 등 */
    }
  });
  return full;
};

/* ---------------- Gemini ---------------- */

const runGemini = async (apiKey: string, model: string, req: AIRequest): Promise<string> => {
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: req.messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [...(m.images ?? []).map((im) => ({ inlineData: { mimeType: im.mime, data: im.data } })), { text: m.content }] })),
  };
  if (req.json) body.generationConfig = { responseMimeType: 'application/json' };
  const name = model.startsWith('models/') ? model : `models/${model}`;
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${name}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: req.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new AIError('Gemini에 연결할 수 없어요.');
  }
  if (!res.ok) throw await httpError(res, 'Gemini');
  let full = '';
  let blocked = '';
  await readSSE(res, (data) => {
    try {
      const j = JSON.parse(data);
      const parts = j.candidates?.[0]?.content?.parts ?? [];
      const delta = parts
        .filter((p: { thought?: boolean }) => !p.thought)
        .map((p: { text?: string }) => p.text ?? '')
        .join('');
      if (delta) {
        full += delta;
        req.onText?.(delta, full);
      }
      if (j.promptFeedback?.blockReason) blocked = j.promptFeedback.blockReason;
    } catch {
      /* 무시 */
    }
  });
  if (!full && blocked) throw new AIError(`Gemini가 응답을 차단했어요 (${blocked}).`);
  return full;
};

/* ---------------- 모델 목록 ---------------- */

export const listModels = async (s: Settings, p: AIProvider): Promise<string[]> => {
  const key = s.aiKeys[p];
  if (p === 'baze') {
    const route = bazeRoute(s);
    const r = await fetch(`${route.base}/models/`, { headers: { Authorization: `Bearer ${route.key}`, ...route.headers } });
    if (!r.ok) throw await httpError(r, 'BAZE');
    const j = await r.json();
    const ids: string[] = (j.data || []).map((m: { id?: string }) => m.id || '');
    // 글을 쓰는 모델만 (이미지·영상·음성·임베딩 등 제외), Claude → GPT → Gemini → 나머지 순
    const skip = /\/|image|video|audio|tts|stt|realtime|live|voice|embedding|rerank|music|sfx|lyria|elevenlabs|seedance|seedream|kling|banana|t2v|decisions|^jev-/i;
    const rank = (id: string) => ['claude', 'gpt', 'gemini'].findIndex((f) => id.startsWith(f)) + 1 || 9;
    return ids.filter((id) => id && !skip.test(id)).sort((a, b) => rank(a) - rank(b));
  }
  if (p === 'anthropic') {
    const Anthropic = await loadSDK();
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
    const ids: string[] = [];
    for await (const m of client.models.list({ limit: 100 })) ids.push(m.id);
    return ids;
  }
  if (p === 'gemini') {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': key },
    });
    if (!r.ok) throw await httpError(r, 'Gemini');
    const j = await r.json();
    return (j.models || [])
      .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m: { name: string }) => m.name.replace(/^models\//, ''))
      .filter((n: string) => /gemini/i.test(n))
      .sort()
      .reverse();
  }
  const base = p === 'openai' ? 'https://api.openai.com/v1' : s.customBaseUrl.replace(/\/+$/, '');
  const headers: Record<string, string> = {};
  if (key) headers.Authorization = `Bearer ${key}`;
  const r = await fetch(`${base}/models`, { headers });
  if (!r.ok) throw await httpError(r, p === 'openai' ? 'OpenAI' : 'AI 서버');
  const j = await r.json();
  let ids: string[] = (j.data || j.models || []).map((m: { id?: string; name?: string }) => m.id || m.name || '');
  if (p === 'openai') ids = ids.filter((id) => /^(gpt|o\d|chatgpt)/.test(id) && !/(audio|realtime|transcribe|tts|image|search|embedding)/.test(id));
  return ids.filter(Boolean).sort().reverse();
};

/* ---------------- JSON 파싱 ---------------- */

export const extractJSON = <T = unknown>(text: string): T => {
  const t = text.trim();
  try {
    return JSON.parse(t) as T;
  } catch {
    /* 아래에서 재시도 */
  }
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    try {
      return JSON.parse(fence[1]) as T;
    } catch {
      /* 계속 */
    }
  }
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s >= 0 && e > s) return JSON.parse(t.slice(s, e + 1)) as T;
  throw new AIError('AI 응답을 해석하지 못했어요. 다시 시도해 주세요.');
};
