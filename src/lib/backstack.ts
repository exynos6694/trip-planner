/**
 * 뒤로가기로 '열린 창'만 닫기.
 *
 * 대화상자·메뉴·AI 비서를 열면 같은 주소로 방문 기록을 하나 쌓아 둔다. 뒤로가기를 누르면 그 기록이 먼저 쓰이므로
 * 여행 화면을 나가지 않고 창만 닫힌다. 기록에는 '몇 겹이 열려 있는지'(depth)만 적고, 실제로 열린 창 수와 늘 맞춘다.
 */

interface Layer {
  close: () => void;
}

const layers: Layer[] = [];
const browser = typeof window !== 'undefined' && typeof history !== 'undefined';

const depth = () => Number((history.state as { depth?: number } | null)?.depth) || 0;

/** 내가 부른 history.go()가 끝나기를 기다리는 중이면 그 안전 타이머 */
let moving = 0;
let timer = 0;
/** 창을 연 화면의 주소. 주소가 달라졌으면 창 닫기가 아니라 화면 이동이다 */
let openedAt = '';
/** history.go()가 끝난 뒤에 옮겨 갈 주소 */
let pendingHash: string | null = null;

const later = (ms = 0) => {
  window.clearTimeout(timer);
  timer = window.setTimeout(align, ms);
};

/** 방문 기록의 겹 수를 열린 창 수에 맞춘다 */
const align = () => {
  if (moving) return;
  const d = depth();
  if (d < layers.length) {
    openedAt = location.href;
    for (let i = d + 1; i <= layers.length; i++) history.pushState({ depth: i }, '');
  } else if (d > layers.length) {
    // popstate가 오지 않는 드문 경우에도 멈춰 있지 않게 한다
    moving = window.setTimeout(settled, 800);
    history.go(layers.length - d);
  }
};

const settled = () => {
  window.clearTimeout(moving);
  moving = 0;
  if (pendingHash != null) {
    const h = pendingHash;
    pendingHash = null;
    goHash(h);
  } else later();
};

if (browser) {
  window.addEventListener('popstate', () => {
    if (moving) return settled();
    const d = depth();
    if (d < layers.length && location.href === openedAt) for (const l of layers.slice(d).reverse()) l.close();
    // 닫기를 물리친 창(확인 창에서 취소)이 있으면 기록을 다시 쌓는다
    later(80);
  });
  // 창을 연 채로 새로고침했으면 남은 기록을 치운다
  if (depth() > 0) later();
}

/** 창을 열었다고 알린다. 돌려주는 함수를 부르면 닫힌 것으로 친다 */
export const openLayer = (close: () => void) => {
  if (!browser) return () => {};
  const layer: Layer = { close };
  layers.push(layer);
  later();
  return () => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
    later();
  };
};

/** 앱 안의 다른 화면으로 옮긴다. 창이 열려 있었다면 창이 쓰던 기록을 새 화면이 이어받는다 */
export const goHash = (hash: string) => {
  if (moving) pendingHash = hash;
  else if (depth() > 0) location.replace(hash);
  else location.hash = hash;
};
