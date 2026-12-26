// canvas と描画ループの管理。描くものが無い間は、requestAnimationFrame も止める。

import { createLayout } from '../layout.js';
import { INKS, SHADOW_TONE } from '../palette.js';
import { Frame } from './frame.js';
import { createRenderer } from './renderer.js';

const SCALES = [1, 0.75, 0.5]; // 重いときに下げていく描画の細かさ
const SLOW_MS = 46; // 30fps の OBS（33ms）は遅いとみなさない
const SLOW_FRAMES = 12;
const CALM_MS = 30; // 静止の間は、動きが遅いので 30fps に落とす
const MAX_SIDE = 2560; // 描く画素の長い辺の上限。4K のソースでは、この大きさから引き伸ばす

/** onLost: 描けなくなった。onRestored: 描けるように戻った（絵や形は入れ直しになる）。 */
export function createPainter(canvas, { onLost, onRestored }) {
  const frame = new Frame();
  let renderer = null;
  let layout = null;
  let scene = null;
  let request = 0;
  let last = 0;
  let slow = 0;
  let quality = 0;

  function open() {
    try {
      renderer = createRenderer(canvas);
      if (renderer) warmUp();
    } catch (error) {
      console.error(error);
      renderer = null;
    }
  }

  /** 使う描き方を 1 度ずつ通しておく。GPU 側の準備が、最初の抽選の途中に回って引っかかるのを防ぐ。 */
  function warmUp() {
    layout = createLayout(1, innerWidth || 1, innerHeight || 1);
    renderer.setInks(Object.values(INKS).slice(0, 4));
    resize();
    frame.clear();
    frame.back.blob(0, 0, 9, 0);
    frame.back.hole(0, 0, 2);
    frame.front.shape(0, 0, 9, 0, 0, 0, 0, 0);
    frame.coat(0, 0, 9, SHADOW_TONE);
    frame.drop(0, 0, 1, 1, 9, 0);
    renderer.render(frame, 0);
    renderer.clear();
  }

  function halt() {
    cancelAnimationFrame(request);
    request = 0;
    scene = null;
  }

  function lose() {
    halt();
    renderer = null;
    onLost();
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault(); // これを呼ばないと、文脈が戻ってこない
    lose();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    open();
    if (renderer) onRestored();
  });
  open();

  function resize() {
    if (!renderer || !layout) return;
    const sharp = Math.min(devicePixelRatio || 1, 1.5, MAX_SIDE / Math.max(layout.width, layout.height));
    renderer.resize(layout, SCALES[quality] * sharp);
  }

  function watchSpeed(elapsed) {
    slow = elapsed > SLOW_MS && elapsed < 1000 ? slow + 1 : 0;
    if (slow < SLOW_FRAMES || quality === SCALES.length - 1) return;
    slow = 0;
    quality++;
    resize();
  }

  function tick() {
    request = requestAnimationFrame(tick);
    const now = performance.now();
    if (scene.isCalm(now) && now - last < CALM_MS) return;
    if (!scene.isCalm(now)) watchSpeed(now - last);
    last = now;
    try {
      frame.clear();
      scene.draw(frame, now);
      renderer.render(frame, now);
      // 動き終わった場面は、最後の絵を残したまま止まる。次の start で動き出す
      if (scene.isSettled?.(now)) {
        cancelAnimationFrame(request);
        request = 0;
      }
    } catch (error) {
      // 絵が描けなくても、結果は DOM で出す
      console.error(error);
      lose();
    }
  }

  return {
    get renderer() {
      return renderer;
    },
    /** 描き始める。next は { draw(frame, now), isCalm(now), isSettled?(now) }。 */
    start(next, inks, nextLayout) {
      if (!renderer) return false;
      if (!request) quality = Math.max(0, quality - 1); // 前の抽選で下げた画質を 1 段戻して、様子を見る
      layout = nextLayout;
      renderer.setInks(inks);
      resize();
      scene = next;
      last = performance.now();
      slow = 0;
      if (!request) request = requestAnimationFrame(tick);
      return true;
    },
    setLayout(nextLayout) {
      layout = nextLayout;
      resize();
    },
    stop() {
      halt();
      renderer?.clear();
    },
  };
}
