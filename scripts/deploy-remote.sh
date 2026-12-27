#!/usr/bin/env bash
# 서버에서 도는 교체 작업. scripts/deploy.sh가 새 버전과 함께 올려 실행한다: deploy-remote.sh <시각> <새 index-*.js> <사이트 주소>
# 순서: 일정 사본으로 새 서버를 시험 실행 → 지금 버전과 일정 백업 → 교체·재시작 → 확인, 이상하면 예전 버전으로 되돌림.
# 마지막 줄: RESULT=OK / SAME(이미 같은 버전) / ABORTED(운영은 그대로) / ROLLED_BACK(되돌림)
set -u
trap '' HUP PIPE
NEXT=$(cd "$(dirname "$0")" && pwd)
STAMP=$1; JS=$2; SITE=${3%/}
APP=$HOME/trip-planner
NODE=${NODE:-/usr/bin/node}
SVC=trip-planner
DATA=$APP/server/data/state.json
SMOKE_PID=
say() { echo "[$(date +%H:%M:%S)] $*"; }
finish() { [ -n "$SMOKE_PID" ] && kill "$SMOKE_PID" 2>/dev/null; echo "RESULT=$1"; exit "$2"; }
abort() { say "멈춤: $* (운영은 그대로)"; finish ABORTED 1; }

# 여행 수와 버전만 센다 (내용은 찍지 않는다). 인자가 없으면 표준 입력
count() {
  "$NODE" -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1] || 0, "utf8"));
    const t = Array.isArray(s.trips) ? s.trips : Object.values(s.trips);
    console.log(`${t.length} v${t.map((x) => x.version).sort((a, b) => a - b).join(",")}`);' ${1:+"$1"}
}
# 사이트를 부른다. 서버가 자기 공인 주소로 못 나갈 수 있어 먼저 안쪽(127.0.0.1)의 Caddy로 간다
VIA=(--resolve "${SITE#*://}:443:127.0.0.1")
curl -s -m 10 "${VIA[@]}" -o /dev/null "$SITE/api/config" || VIA=()
site() { local p=$1; shift; curl -s -m 10 ${VIA[@]+"${VIA[@]}"} "$@" "$SITE$p"; }
code() { "$@" -o /dev/null -w '%{http_code}'; }

exec 9> "$HOME/.trip-planner-deploy.lock"
flock -n 9 || abort "다른 배포가 진행 중"
say "새 버전 확인: $NEXT"
(cd "$NEXT" && sha256sum -c --quiet SHA256SUMS) || abort "올린 파일이 온전하지 않음"
for f in dist/index.html "dist/assets/$JS" dist/manifest.webmanifest server/index.mjs server/ics.mjs; do
  [ -s "$NEXT/$f" ] || abort "새 버전에 $f 없음"
done
grep -q "$JS" "$NEXT/dist/index.html" || abort "새 화면 파일 이름이 다름"
"$NODE" --check "$NEXT/server/index.mjs" && "$NODE" --check "$NEXT/server/ics.mjs" || abort "새 서버 코드에 문법 오류"
[ -d "$APP/dist" ] && [ -s "$APP/server/index.mjs" ] && [ -s "$APP/server/ics.mjs" ] && [ -s "$DATA" ] || abort "운영 폴더 모양이 예상과 다름"
[ "$(systemctl is-active $SVC)" = active ] || abort "운영 서비스가 이미 멈춰 있음"
sudo -n true || abort "sudo를 쓸 수 없음"
[ ! -e "$APP/dist.prev-$STAMP" ] || abort "이 시각으로 이미 바꿈"
if cmp -s "$NEXT/dist/index.html" "$APP/dist/index.html" && cmp -s "$NEXT/server/index.mjs" "$APP/server/index.mjs" && cmp -s "$NEXT/server/ics.mjs" "$APP/server/ics.mjs"; then
  say "이미 같은 버전: 여행 $(count "$DATA")"
  finish SAME 0
fi
BEFORE=$(count "$DATA") || abort "운영 일정 파일을 읽지 못함"
CONFIG=$(site /api/config)
[ -n "$CONFIG" ] || abort "운영 사이트가 응답하지 않음"
say "배포 전: 여행 $BEFORE / 설정 $CONFIG"

say "일정 사본으로 시험 실행"
PORT=
for p in 18790 18791 18792 18793 18794; do ss -ltn | grep -q ":$p " || { PORT=$p; break; }; done
[ -n "$PORT" ] || abort "빈 포트가 없음"
mkdir -p "$NEXT/server/data" && cp "$DATA" "$NEXT/server/data/state.json" || abort "사본을 만들지 못함"
SAMPLE=$(count "$NEXT/server/data/state.json")
(cd "$NEXT/server" && ACCESS_CODE=smoketest BAZE_API_KEY= GOOGLE_MAPS_KEY= HOST=127.0.0.1 PORT=$PORT exec "$NODE" index.mjs) > "$NEXT/smoke.log" 2>&1 9>&- &
SMOKE_PID=$!
S=http://127.0.0.1:$PORT
for _ in $(seq 20); do curl -s -m 2 -o /dev/null "$S/api/config" && break; sleep 0.5; done
GOT=$(curl -s -m 10 -H 'x-trip-code: smoketest' "$S/api/trips" | count) || GOT=실패
OPEN=$(code curl -s -m 10 "$S/api/trips")
HTML=$(curl -s -m 10 "$S/" | grep -c "$JS")
say "시험 서버: 여행 $GOT (사본 $SAMPLE), 코드 없이 $OPEN, 새 화면 $HTML"
LINK=$(curl -s -m 20 -w ' (%{http_code})' -H 'x-trip-code: smoketest' "$S/api/maps-link?u=https%3A%2F%2Fmaps.app.goo.gl%2FTvPZdQo9HRmnfb4d8")
say "실제 구글 링크: $LINK"
kill "$SMOKE_PID" 2>/dev/null; wait "$SMOKE_PID" 2>/dev/null; SMOKE_PID=
rm -rf "$NEXT/server/data"
[ "$GOT" = "$SAMPLE" ] && [ "$OPEN" = 401 ] && [ "$HTML" -ge 1 ] || { sed 's/^/  smoke: /' "$NEXT/smoke.log" | tail -20; abort "시험 실행이 예상과 다름"; }

say "운영 백업 ($STAMP)"
cp -p "$APP/server/index.mjs" "$APP/server/index.mjs.bak-$STAMP" &&
cp -p "$APP/server/ics.mjs" "$APP/server/ics.mjs.bak-$STAMP" &&
cp -p "$DATA" "$APP/server/data/state.before-deploy-$STAMP.json" &&
count "$APP/server/data/state.before-deploy-$STAMP.json" >/dev/null &&
rm -rf "$APP/dist.next-$STAMP" && cp -a "$NEXT/dist" "$APP/dist.next-$STAMP" &&
cp "$NEXT/server/index.mjs" "$APP/server/index.next.mjs" &&
cp "$NEXT/server/ics.mjs" "$APP/server/ics.next.mjs" || abort "백업이나 복사를 마치지 못함"

say "바꾸고 다시 시작"
SINCE=$(date +%s)
swap() {
  mv "$APP/dist" "$APP/dist.prev-$STAMP" && mv "$APP/dist.next-$STAMP" "$APP/dist" &&
  mv "$APP/server/index.next.mjs" "$APP/server/index.mjs" && mv "$APP/server/ics.next.mjs" "$APP/server/ics.mjs" &&
  sudo -n systemctl restart $SVC 9>&-
}
check() { # 새 화면 이름을 인자로 받는다
  local js=$1 i html
  for i in $(seq 20); do
    sleep 1
    html=$(site / | grep -c "$js")
    [ "$html" -ge 1 ] && [ "$(site /api/config)" = "$CONFIG" ] && break
    [ "$i" = 20 ] && { WHY="사이트가 새 화면이나 같은 설정을 주지 않음"; return 1; }
  done
  sleep 3
  [ "$(systemctl is-active $SVC)" = active ] || { WHY="서비스가 멈춤"; return 1; }
  [ "$(code site /api/trips)" = 401 ] || { WHY="입장 코드 없이 일정이 열림"; return 1; }
  [ "$(count "$DATA" | cut -d' ' -f1)" = "${BEFORE%% *}" ] || { WHY="여행 수가 달라짐"; return 1; }
}
WHY="파일을 바꾸거나 다시 시작하지 못함"
if swap && check "$JS"; then
  say "배포 뒤: 여행 $(count "$DATA") / 설정 $(site /api/config)"
  say "압축: $(site "/assets/$JS" -o /dev/null -D - -H 'Accept-Encoding: br' | tr -d '\r' | grep -iE '^(HTTP|content-encoding)' | tr '\n' ' ')"
  say "공유 목록 등록: $(site /manifest.webmanifest | grep -c share_target), 링크 API(코드 없이): $(code site '/api/maps-link?u=x')"
  journalctl -u $SVC --since "@$SINCE" --no-pager -o cat | tail -8 | sed 's/^/  log: /'
  say "백업: $APP/dist.prev-$STAMP, server/index.mjs.bak-$STAMP, server/ics.mjs.bak-$STAMP, server/data/state.before-deploy-$STAMP.json"
  finish OK 0
fi

say "실패: $WHY → 예전 버전으로 되돌림"
journalctl -u $SVC --since "@$SINCE" --no-pager -o cat | tail -20 | sed 's/^/  log: /'
OLDJS=$(grep -oE 'index-[A-Za-z0-9_-]+\.js' "$APP/dist.prev-$STAMP/index.html" "$APP/dist/index.html" 2>/dev/null | head -1 | sed 's/.*://')
if [ -d "$APP/dist.prev-$STAMP" ]; then
  [ -d "$APP/dist" ] && mv "$APP/dist" "$APP/dist.failed-$STAMP"
  mv "$APP/dist.prev-$STAMP" "$APP/dist"
fi
cp -p "$APP/server/index.mjs.bak-$STAMP" "$APP/server/index.mjs"
cp -p "$APP/server/ics.mjs.bak-$STAMP" "$APP/server/ics.mjs"
sudo -n systemctl restart $SVC 9>&-
if check "$OLDJS"; then say "예전 버전으로 정상"; else say "되돌린 뒤에도 이상: $WHY"; fi
finish ROLLED_BACK 2
