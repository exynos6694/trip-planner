# ✈️ 여행 플래너

지도와 AI로 여행 일정을 짜는 웹앱입니다. 컴퓨터와 휴대폰 둘 다 쓸 수 있고, 휴대폰에서는 홈 화면에 앱처럼 설치(PWA)할 수 있습니다.
혼자 쓸 때는 데이터가 **이 브라우저 안(localStorage)** 에만 저장됩니다. 함께 쓰는 서버(`server/`)에 올리면 접속한 모두가 **같은 일정을 실시간으로 보고 고칠 수 있습니다**(아래 "👥 함께 쓰기").

**지도는 기본으로 무료 지도(OpenStreetMap)를 씁니다.** 키, 가입, 결제 등록이 필요 없고 과금도 없습니다.
구글 지도는 설정에서 고를 수 있는 선택 사항입니다.

> **Built with Grok (xAI)** — a shared trip planner that friends use together for one trip (live itinerary, maps, budget, per-person packing lists). Grok adds what a static map can't: **what's happening right now** at each stop.
>
> - **Grok Live Check** (per day): Grok uses the Responses API with `x_search` (last 30 days of X posts, in Japanese, Korean and English) and `web_search` to scan every stop of that day for temporary closures, holiday hours, renovations, queues, events, strikes and weather alerts. It returns a per-place status (ok / info / warn) with source links, and the result is saved into the shared trip so every traveler sees it.
> - **Grok live search in the trip assistant**: one toggle in the chat; answers come back with X posts and web pages cited inline.
> - **Key and budget stay on the server**: the xAI key never reaches the browser. The server fixes the model, tools and `max_turns`, estimates each call's cost (tokens + X posts fetched + web searches) and stops at a monthly USD cap (`GROK_MONTHLY_USD`).
>
> Code: [`server/index.mjs`](server/index.mjs) (`handleGrok`), [`src/lib/grok.ts`](src/lib/grok.ts), [`src/components/GrokCheck.tsx`](src/components/GrokCheck.tsx). Setup: put `XAI_API_KEY` in `server/.env`.

## 빠르게 시작하기

```bash
npm install
npm run dev
```

브라우저에서 http://localhost:5173 을 엽니다. 키가 없어도 지도, 장소 검색, 일정 기능을 바로 쓸 수 있고, **샘플 여행(오사카 2박 3일)** 으로 둘러볼 수 있습니다.
AI 기능(일정 생성, 이동 안내, 여행 비서)은 설정 → AI 모델에서 **BAZE 키**를 넣으면 켜집니다(기본 모델: Claude Sonnet 5.5). Claude·OpenAI·Gemini 키를 직접 넣어도 됩니다.

### 휴대폰에서 보기 (같은 Wi‑Fi)

```bash
npm run dev:mobile
```

터미널에 나오는 `Network: http://192.168.x.x:5173` 주소를 휴대폰 브라우저로 엽니다.

> 참고: 휴대폰의 "내 위치" 기능과 PWA 설치는 **HTTPS**에서만 동작합니다. 제대로 쓰려면 아래처럼 배포하세요.

### 배포 (추천: Vercel 또는 Netlify, 무료)

```bash
npm run build      # dist/ 폴더 생성
```

- **Vercel**: 저장소를 연결하면 Vite를 자동 인식합니다. 빌드 명령 `npm run build`, 출력 폴더 `dist`.
- **Netlify**: `dist` 폴더를 드래그 앤 드롭해도 됩니다.
- 해시 라우팅(`#/trip/...`)이라 별도 리다이렉트 설정은 필요 없습니다.

## 👥 함께 쓰기 (공유 서버)

`server/index.mjs`는 의존성 없는 Node 서버입니다. `dist/`를 서빙하면서 일정을 서버에 저장하고, 접속한 모두에게 실시간(SSE)으로 나눠 줍니다.

- **처음 접속할 때 이름을 정합니다.** 새로 추가한 장소·경비·준비물·예약에는 그 이름이 `👤 이름`으로 붙습니다.
- **누구나 고칠 수 있습니다.** 고친 내용은 0.6초 뒤 서버에 저장되고 다른 사람 화면에 바로 반영되며 "○○님이 일정을 고쳤어요" 알림이 뜹니다.
- 두 사람이 동시에 고치면 항목별로 합칩니다(추가는 모두 살리고, 같은 칸을 동시에 고친 경우만 나중 저장이 이김). 인터넷이 끊겨도 계속 고칠 수 있고 다시 연결되면 맞춰집니다.
- **입장 코드**: 초대 링크(`https://주소/#/join/코드`)로 들어오면 자동으로 채워집니다. 설정 → 함께 쓰기 → "친구 초대 링크 · QR"에서 꺼낼 수 있습니다. 코드가 틀리면 IP당 시간당 20번까지만 시도할 수 있습니다.
- **AI**: 서버에 BAZE 키를 넣어 두면 모두 키 없이 AI를 씁니다(키는 서버에만 있고 브라우저로 내려가지 않습니다). 요금은 그 BAZE 계정으로 청구됩니다.
- **백업**: 서버가 매일 첫 변경 전에 `server/data/backups/state-날짜.json`을 남기고 30일 보관합니다. 삭제한 여행도 30일간 `state.json`의 `deleted`에 남습니다. 공유 모드에서는 실수 방지를 위해 설정의 "전체 삭제"가 숨겨집니다.

### 서버 실행

```bash
npm run build
cp server/.env.example server/.env   # 값 채우기 (chmod 600 권장)
npm run server                       # http://127.0.0.1:8790
```

`server/.env` 항목: `PORT`(8790), `HOST`(127.0.0.1), `ACCESS_CODE`(입장 코드, 비우면 누구나 입장), `BAZE_API_KEY`, `AI_MODEL`(claude-sonnet-5-5), `GOOGLE_MAPS_KEY`, `GOOGLE_CAPS`, `DATA_DIR`(server/data), `DIST_DIR`(../dist).

#### 함께 쓰는 구글 지도 키와 무료 한도 지키기

`GOOGLE_MAPS_KEY`를 넣으면 입장한 사람 모두 따로 키 없이 구글 지도·검색을 씁니다(설정에서 무료 지도를 직접 고르면 그 사람만 무료 지도).
과금을 막기 위해 앱이 구글을 부르기 전에 서버에 한 건씩 기록하고(`data/google-usage.json`), 기능마다 **구글 무료 사용량의 80%** 에 닿으면 그 기능만 그달 끝까지 무료 지도·검색으로 바꿉니다.

| 기능 | 한도(월) | 구글 무료 사용량 |
|---|---|---|
| 지도 열기 · 검색 자동완성 | 8,000 | 10,000 (Essentials) |
| 이동 경로 · 이동 경로(예비) | 4,000 | 5,000 이상 (Pro 기준으로 계산) |
| 장소 검색 · 장소 상세 · 주변 찾기 | 800 | 1,000 (Enterprise) |

- 달은 구글 결제 기준(미국 태평양 시간)으로 바뀌고, 사용량은 설정 → 지도에서 볼 수 있습니다.
- 구글 장소 사진은 볼 때마다 과금되어 함께 쓰는 키에서는 쓰지 않습니다(사진·리뷰는 '구글 지도에서 보기').
- 한도를 더 낮추려면 `GOOGLE_CAPS=text=500,details=500` 처럼 넣고 서버를 재시작합니다.
- 이 키는 브라우저에서 쓰는 지도용이라 입장한 사람에게는 보입니다. 구글 콘솔에서 **HTTP 리퍼러를 배포 주소로 제한**하고, API도 Maps JavaScript API·Places API (New)·Routes API만 허용해 두세요.
개발 중에는 `npm run server`를 켜 두고 `npm run dev`를 쓰면 `/api`가 서버로 연결됩니다. 서버가 없으면 앱은 예전처럼 혼자 쓰는 모드로 동작합니다.

### 서버에 배포하기 (예: 리눅스 서버 + Caddy)

- 서버에 `dist/`와 `server/`를 올리고 `server/.env`에 입장 코드·키를 넣습니다 (`chmod 600`).
- systemd 서비스로 `node server/index.mjs`를 띄우고, Caddy에서 도메인을 `127.0.0.1:8790`으로 넘기면 HTTPS 인증서는 자동으로 붙습니다.

```caddy
trip.example.com {
	reverse_proxy 127.0.0.1:8790
}
```

- 화면만 다시 올리기:

```bash
npm run build && COPYFILE_DISABLE=1 tar czf - dist | ssh -i ~/.ssh/<키> <사용자>@<서버> 'cd ~/trip-planner && rm -rf dist.new && mkdir dist.new && tar xzf - -C dist.new --strip-components=1 && rm -rf dist.old && mv dist dist.old && mv dist.new dist && rm -rf dist.old'
```

서버 코드(`server/index.mjs`)를 바꿨다면 같은 방식으로 올린 뒤 서비스를 재시작하세요. `npm run build`가 만드는 `server/ics.mjs`(캘린더 구독용, 앱의 시간표 계산을 묶은 파일)도 함께 올립니다.

## ⚡ Grok (xAI) 연동

서버 `.env`에 `XAI_API_KEY`를 넣으면 켜집니다. 키는 서버에만 있고, 서버가 모델·검색 도구·검색 횟수를 정해서 xAI Responses API로 보냅니다.

- **Grok 현장 체크**: 일차마다 버튼 하나로, Grok이 X 게시물(최근 30일, 일본어·한국어·영어)과 웹을 찾아 그 날 장소들의 임시휴업·정기휴일·공사·연말 영업시간·대기줄·행사·파업·날씨 경보를 확인합니다. 장소마다 문제 없음 / 알아둘 것 / 주의로 표시하고 근거 링크를 붙이며, 결과는 일정에 저장돼 함께 가는 사람 모두 봅니다. 같은 날은 10분에 한 번만 다시 확인할 수 있어요.
- **여행 비서 Grok 실시간 검색**: 채팅에서 켜면 X와 웹을 찾아보고 출처를 붙여 답합니다 (AI 키가 따로 없어도 됨).
- **비용 한도**: 요청마다 토큰과 검색 비용(X 게시물 $5/1000개, 웹 검색 $5/1000회)을 계산해 이번 달 합계가 `GROK_MONTHLY_USD`(기본 $5)에 닿으면 다음 달까지 멈춥니다. 마지막 한 번은 한도를 조금 넘을 수 있어요. 사용량은 설정 → Grok에서 볼 수 있습니다.
- 모델은 `GROK_MODEL`(기본 `grok-4.7`)로 바꿀 수 있습니다.

## 🗺️ 지도: 무료 지도 vs 구글 지도

| | 무료 지도 (기본) | 구글 지도 (선택) |
| --- | --- | --- |
| 준비 | 없음 | API 키 + 결제 계정 등록 |
| 비용 | 없음 | 월 무료 한도 안에서는 0원 |
| 지도·장소 검색·주변 검색 | ✅ | ✅ |
| 도보·자전거·차 경로와 시간 | ✅ 실제 길 기준 | ✅ |
| 대중교통 시간 | AI 이동 안내로 보완 | ✅ 실제 시간 |
| 평점·리뷰 | ❌ | ✅ |
| 영업시간·전화·웹사이트 | 등록된 곳만 | ✅ |
| 사진 | 명소만 (위키백과) | ✅ |

무료 지도에 쓰는 공개 서비스는 다음과 같습니다. 모두 키가 필요 없습니다.
- 지도 타일: [OpenFreeMap](https://openfreemap.org)
- 장소 검색: Photon(일본어·영어 이름), Nominatim(한국어 이름, 영업시간)
- 경로: OSRM (FOSSGIS 공개 서버)
- 명소 사진·설명: 위키데이터/위키백과

공개 서비스라 사용량이 많으면 느려질 수 있지만, 지인 몇 명이 쓰는 정도는 문제없습니다.

### 무료 지도에서 검색 요령
- 일본어(`一蘭`)나 영어(`Ichiran`)로 치면 입력하는 동안 바로 후보가 뜹니다.
- 한국어(`오사카성`)는 **엔터**를 눌러 검색합니다. 지도에 한국어 이름이 없으면, AI 키가 있을 때 AI가 현지어로 바꿔서 다시 찾습니다.
- 지도 위 가게·명소 이름을 누르면 바로 장소 카드가 뜹니다. 빈 곳을 우클릭하거나 길게 누르면 그 위치를 장소로 추가합니다.

### 🚇 AI 이동 안내 (무료 지도의 대중교통 보완)
- 일차 제목 아래 **"AI 이동 안내"** 버튼이나 일차 메뉴의 **"AI 이동 안내 (노선·환승)"** 를 누르면, AI가 장소 사이마다 이동 방법을 알려줍니다.
  - 예: `🚇 미도스지선 난바→우메다 (4정거장, 240엔)`
  - 가까운 곳은 도보로 바꿔 줍니다.
- AI가 알려 준 소요시간은 일정 시각 계산에 쓰이고, 시간 옆에 `(AI)`로 표시됩니다.
- AI로 일정을 만들면 이동 안내가 처음부터 함께 들어갑니다.
- 실제로 이동할 때는 각 구간의 **"길찾기"** 를 누르세요. 구글 지도 앱이 열리며, 이 기능은 키 없이 무료입니다.

## 🔑 키 설정

모든 키는 앱의 **설정** 화면에서 입력하며, 이 브라우저에만 저장됩니다. 서버로 보내지 않습니다.
다른 기기로 옮길 때는 설정의 **"설정 옮기기" 링크/QR** 을 쓰면 키를 다시 입력하지 않아도 됩니다.

### AI 키 (하나만 있어도 됩니다)

| 제공자 | 기본 모델 | 비고 |
| --- | --- | --- |
| **BAZE (게이트웨이, 기본)** | `claude-sonnet-5-5` | 키 하나로 Claude·GPT·Gemini 등 사용. 키는 BAZE 화면 왼쪽 아래 **API Gateway**에서 발급, 요금은 BAZE 계정으로 청구 |
| Anthropic (Claude) | `claude-opus-5-5` | 추론 강도(effort) 조절 가능 |
| OpenAI | `gpt-5-mini` | |
| Google Gemini | `gemini-2.5-flash` | |
| OpenAI 호환 (기타) | 직접 입력 | DeepSeek, Grok, Groq, Mistral, OpenRouter, Perplexity, Ollama(로컬) 프리셋 |

설정에서 **모델 목록 불러오기**로 계정에서 쓸 수 있는 모델을 고르고, **연결 테스트**로 확인할 수 있습니다.

BAZE를 고르면 Claude 모델은 BAZE의 Anthropic 호환 주소(`…/v1/gateway/claude`)로, 그 밖의 모델(GPT, Gemini 등)은 OpenAI 호환 주소(`…/v1/gateway`)로 자동으로 연결됩니다. Claude 모델에서는 생각 깊이(effort)도 고를 수 있습니다.
친구들 기기에는 설정의 **"설정 옮기기" 링크/QR**로 키를 넘겨줄 수 있습니다. 이 경우 친구들이 쓰는 요금도 같은 BAZE 계정으로 청구됩니다.

> ⚠️ AI 키는 브라우저에서 각 회사 API로 직접 호출됩니다. 본인만 쓰는 기기에서 사용하고, 공용 PC에서는 사용 후 설정에서 키를 지우세요. 가능하면 사용 한도(spending limit)를 걸어둔 키를 쓰세요.

### (선택) 구글 지도 API 키

설정 → 지도에서 **구글 지도**를 고른 경우에만 필요합니다.

1. [Google Cloud 콘솔](https://console.cloud.google.com/)에서 프로젝트를 만들고 결제 계정을 연결합니다. 매달 무료 사용량이 있습니다.
2. **API 및 서비스 → 라이브러리**에서 **Maps JavaScript API**, **Places API (New)**, **Routes API** 를 사용 설정합니다.
3. **사용자 인증 정보 → API 키 만들기**를 실행합니다.
4. 키 제한을 걸어 둡니다.
   - **HTTP 리퍼러**: `http://localhost:5173/*`, 배포 주소
   - **API 제한**: 위 세 API만 허용
5. 과금 방지: **Google Maps Platform → 할당량**에서 API별 하루 요청 수 상한을 낮게 잡아 둡니다.
6. 앱 설정에 키를 붙여넣고 새로고침합니다. 또는 `.env.example`을 `.env`로 복사해 `VITE_GOOGLE_MAPS_API_KEY`에 넣어도 됩니다.

구글 지도 키가 인증에 실패하면 앱이 자동으로 무료 지도로 바꿔 보여줍니다.

## 주요 기능

**일정**
- 여행 만들기: 도시를 검색하면 국가와 통화가 자동으로 설정되고, 날짜를 바꾸면 일차가 자동으로 맞춰집니다.
- 일차별 일정: 드래그로 순서를 바꾸고 다른 날이나 위시리스트로 옮길 수 있습니다.
- 도착과 출발 시각 자동 계산: 머무는 시간, 이동 시간, 고정 시간(예약)을 반영합니다.
- 경고 표시: 영업시간 외 방문, 고정 시간 지각, 너무 늦은 일정.
- 동선 최적화: 최근접 이웃 + 2‑opt 방식이며, 첫/마지막 장소 고정 옵션이 있습니다.
- 구간별 이동수단(도보, 대중교통, 차, 자전거)을 고를 수 있고, 구글 지도 길찾기와 하루 전체 경로를 바로 열 수 있습니다.
- 날씨: 16일 이내는 예보를, 그 이후는 작년 같은 날짜 기록을 보여줍니다(Open‑Meteo, 키 필요 없음).
- 여행 당일에는 **오늘 일정 카드**가 뜹니다(지금 / 다음 장소).
- 실행 취소: Ctrl/⌘ + Z 또는 토스트 메시지의 "되돌리기".

**지도**
- 일차별 색상 번호 핀과 경로 선(실제 길은 실선, 추정·AI 안내는 점선).
- 장소 검색, 지도에서 장소를 눌러 바로 추가, 빈 곳 우클릭(휴대폰은 길게 누르기)으로 위치 추가.
- 주변 검색: 맛집, 카페, 관광지, 편의점, 약국, 지하철역, ATM 등.
- 장소 카드: 영업시간, 전화, 웹사이트, 사진, 구글 지도 앱으로 열기.
- 일본 식당·카페는 **타베로그** 버튼으로 별점·리뷰를 바로 확인 (일본어 상호를 OpenStreetMap → 구글 → AI 순으로 찾아 저장해 두고 그 이름으로 검색).
- 모든 장소에 **블로그 후기** 버튼 (네이버 블로그 검색. 한글 이름이 아니면 '일본'을 붙여 검색).
- 항공 예약 제목·메모에 편명(예: KE723)이 있으면 **운항 정보**(FlightAware) 링크가 생겨요.
- 일본 여행이면 준비물 탭에 **Visit Japan Web**(입국심사·세관 QR) 등록 안내.
- 내 위치 표시, 한국어 지명 우선 표시.

**AI**
- **AI 일정 생성**: 목적지, 날짜, 취향, 속도, 예산을 넣으면 일차별 일정과 장소 사이 이동 안내가 만들어지고, 실제 지도 위 장소와 연결됩니다.
- **AI 이동 안내**: 장소 사이 노선, 환승, 요금, 소요시간.
- **하루 채우기**: 비어 있는 날만 채우거나, 기존 일정을 갈아엎기.
- **여행 채팅**: 지금 일정을 알고 대답하며, 추천 장소를 버튼 한 번으로 일정에 추가할 수 있습니다.
- **준비물 추천**: 목적지, 계절, 날씨를 반영합니다.

**경비**
- 현지 통화로 기록하면 원화로 자동 환산됩니다(실시간 환율, 키 필요 없음).
- 예산 진행 바, 카테고리별 합계, 환율 계산기.
- 정산: 누가 누구에게 얼마를 보내면 되는지 송금 목록으로 정리합니다.

**준비물 / 예약 / 메모**
- 기본 체크리스트 + AI 추천, 진행률 표시.
- 항공, 숙소, 투어 등 예약 정보(확인번호, 시간)와 자유 메모.

**공유와 백업**
- 함께 쓰기(공유 서버): 모두가 같은 일정을 실시간으로 보고 고치며, 추가한 사람 이름이 붙습니다. (위 "👥 함께 쓰기")
- 공유 링크와 QR: 받는 사람이 링크를 열면 자기 앱에 복사본으로 추가됩니다. 서버 없이 링크 자체에 데이터를 담습니다(실시간 동기화 아님).
- 텍스트 복사(카톡 공유용), 캘린더(.ics), JSON 백업과 복원, 인쇄/PDF.
- 함께 쓰기에서는 공유 버튼이 **친구 초대 링크·QR**을 주고, **캘린더 구독**(아이폰 webcal / 구글 캘린더)으로 일정이 바뀌면 각자 휴대폰 캘린더도 따라 바뀌어요. 구독 주소는 일정마다 다른 읽기 전용 토큰을 쓰고(입장 코드를 바꾸면 끊김), 예약번호는 넣지 않아요.
- 다크 모드, PWA 설치(오프라인에서도 일정 보기 가능, 지도는 인터넷 필요).

## 기술 스택

React 19 · TypeScript · Vite · Tailwind CSS v4 · zustand · MapLibre GL · @vis.gl/react-google-maps · dnd-kit · vite-plugin-pwa

글꼴: **원티드 산스(Wanted Sans)** 하나로 본문과 제목을 모두 씁니다(제목은 굵기로 구분). npm 패키지 `wanted-sans`의 가변 글꼴을 앱과 함께 배포합니다(CDN 없음, 쓰는 글자 묶음만 내려받음).
디자인: 종이색 바탕 + 먹색 글자 + 주색(朱色) 강조 하나. 색은 `src/index.css`의 `@theme`에서 한 번에 바꿀 수 있고, 날짜별 색은 `src/lib/utils.ts`의 `DAY_COLORS`입니다.

```
src/
  pages/        Home, TripPage, SettingsPage
  components/   일정(Itinerary), 지도(MapView → FreeMap / TripMap, MapChrome), 경비, 준비물, 채팅, AI 플래너 등
  lib/          osm.ts(무료 지도: 검색·상세·경로), google.ts(구글 지도), places.ts(둘 중 골라 쓰는 창구),
                moves.ts(AI 이동 안내), ai.ts(AI 제공자), schedule.ts(시간 계산),
                geo.ts(거리·최적화), external.ts(날씨·환율·도시검색), exporters.ts(공유·내보내기)
                sync.ts(공유 서버 동기화), merge.ts(동시 수정 합치기), me.ts(내 이름·작성자 표시)
  store.ts      전역 상태 + localStorage 저장 + 실행 취소
server/
  index.mjs     공유 서버 (일정 저장·실시간 전송·AI 중계·정적 파일)
  ics.mjs       자동 생성 (src/lib/ics.ts를 묶은 것, 캘린더 구독용)
```
