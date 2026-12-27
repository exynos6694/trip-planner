#!/usr/bin/env bash
# 서버에 새 버전 올리기. 서버 접속 키가 있는 컴퓨터(맥·리눅스)의 저장소 폴더에서 실행한다.
#   scripts/deploy.sh <사용자@서버> <https://사이트 주소> [SSH 키 파일]
# 테스트와 빌드를 거쳐 묶음을 올리고, 교체는 서버에서 deploy-remote.sh가 혼자 한다.
# 그래서 교체하는 동안 이 컴퓨터의 연결이 끊겨도 서버는 끝까지 마치거나 예전 버전으로 되돌아간다.
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,5p' "$0"; exit 64; }
cd "$(dirname "$0")/.."
TARGET=$1
SITE=${2%/}
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=5 -o ServerAliveCountMax=4)
[ -n "${3:-}" ] && SSH+=(-i "$3")

LOCK=${TMPDIR:-/tmp}/trip-planner-deploy.lock
if ! mkdir "$LOCK" 2>/dev/null; then
  if kill -0 "$(cat "$LOCK/pid" 2>/dev/null || echo x)" 2>/dev/null; then echo "이미 배포가 돌고 있음 (PID $(cat "$LOCK/pid"))"; exit 75; fi
fi
echo $$ > "$LOCK/pid"
PKG=$(mktemp -d)
trap 'rm -rf "$PKG" "$LOCK"' EXIT

remote() { "${SSH[@]}" "$TARGET" "$@"; }
retry() {
  local i
  for i in 1 2 3 4 5; do
    "$@" && return 0
    echo "실패해서 다시 시도 ($i): $1"
    sleep 5
  done
  return 1
}

echo "[$(date +%H:%M:%S)] 준비: $(git rev-parse --short HEAD 2>/dev/null || echo '?')"
retry npm ci --no-audit --no-fund
npm test
npm run build
JS=$(grep -oE 'index-[A-Za-z0-9_-]+\.js' dist/index.html | head -1)

STAMP=$(date +%Y%m%d-%H%M%S)
NEXT=trip-planner-next-$STAMP # 서버의 홈 폴더 아래
mkdir "$PKG/server"
cp -R dist "$PKG/dist"
cp server/index.mjs server/ics.mjs "$PKG/server/"
cp scripts/deploy-remote.sh "$PKG/"
(cd "$PKG" && find dist server deploy-remote.sh -type f -exec shasum -a 256 {} + > SHA256SUMS)

upload() {
  COPYFILE_DISABLE=1 tar czf - -C "$PKG" . |
    remote "rm -rf ~/$NEXT && mkdir ~/$NEXT && tar xzf - -C ~/$NEXT && cd ~/$NEXT && sha256sum -c --quiet SHA256SUMS"
}
# 접속이 끊겨 다시 불러도 두 번 돌지 않게 기록 파일이 있으면 그대로 둔다
start() {
  remote "cd ~/$NEXT && if [ ! -e deploy.log ]; then setsid nohup bash deploy-remote.sh '$STAMP' '$JS' '$SITE' > deploy.log 2>&1 < /dev/null & fi; sleep 1; [ -e ~/$NEXT/deploy.log ]"
}
echo "[$(date +%H:%M:%S)] 올리기: ~/$NEXT ($JS)"
retry upload
retry start

LOG=
for _ in $(seq 60); do
  LOG=$(remote "cat ~/$NEXT/deploy.log" || true)
  case $LOG in *RESULT=*) break ;; esac
  sleep 3
done
echo "$LOG"
case $LOG in
  *RESULT=OK* | *RESULT=SAME*)
    if curl -fsS -m 20 "$SITE/" | grep -q "$JS"; then echo "밖에서 연 사이트도 새 화면: $JS"; else echo "주의: 밖에서 연 사이트가 새 화면이 아님"; exit 1; fi
    ;;
  *RESULT=*) exit 1 ;;
  *) echo "결과를 기다리다 멈춤. 서버의 ~/$NEXT/deploy.log 를 보세요."; exit 1 ;;
esac
