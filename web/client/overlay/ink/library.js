// ブキの画像を読み、影の形と絵を GPU に渡す。読めなかったものは、影は丸い滴のまま、絵は DOM の画像で出る。

import { imageUrl, weaponImage } from '../../shared.js';
import { SHAPE_CELL, SHAPE_COUNT } from './renderer.js';
import { traceShape } from './shapes.js';

const MAX_PLAYERS = 4;
export const DECOYS = SHAPE_COUNT - MAX_PLAYERS; // 溜めの間に化けて見せる影の数
/** 結果のブキの影を入れる番号。おとりの後ろに並べる。 */
export const resultShape = (i) => DECOYS + i;

async function load(url) {
  const image = new Image();
  // 画像を別の場所から配る設定でも、許可があれば画素を読めるようにする
  if (new URL(url, location.href).origin !== location.origin) image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

/** まだ画像が無い番号に入れておく、丸い滴。 */
const round = Float32Array.from({ length: SHAPE_CELL ** 2 }, (_, i) =>
  Math.hypot((i % SHAPE_CELL) + 0.5 - SHAPE_CELL / 2, Math.floor(i / SHAPE_CELL) + 0.5 - SHAPE_CELL / 2) - SHAPE_CELL * 0.27);

export function createLibrary(painter) {
  let ids = [];
  let known = null; // 形を入れてある renderer。文脈を失うと新しくなるので、入れ直す
  let nextDecoy = 0;

  async function setDecoy(cell, target) {
    const id = ids[Math.floor(Math.random() * ids.length)];
    try {
      const shape = traceShape(await load(imageUrl(`weapons/${id}.png`)));
      if (painter.renderer === target) target.setShape(cell, shape);
    } catch {
      // 影が 1 つ丸いままになるだけなので、続ける
    }
  }

  return {
    /** 影には元のブキだけを使う。派生のブキ（名前が元のブキの名前で始まる）は、絵に添えたステッカーで形が崩れる。 */
    setWeapons(weapons) {
      ids = weapons.filter((weapon) => !weapons.some((other) => other !== weapon && weapon.name.startsWith(other.name))).map((weapon) => weapon.id);
    },

    /** おとりの影を用意する。最初は全部、次からは少しずつ入れ替えて、毎回違う顔ぶれにする。 */
    refresh() {
      const { renderer } = painter;
      if (!renderer) return;
      const fresh = known !== renderer;
      if (fresh) {
        known = renderer;
        for (let cell = 0; cell < SHAPE_COUNT; cell++) renderer.setShape(cell, round);
      }
      if (!ids.length) return;
      for (let i = 0; i < (fresh ? DECOYS : 4); i++) setDecoy(nextDecoy++ % DECOYS, renderer);
    },

    /** 結果のブキを読み込む。使えるようになったものから onReady(番号) を呼ぶ。 */
    prepare(weapons, onReady) {
      const { renderer } = painter;
      if (!renderer) return;
      if (known !== renderer) this.refresh();
      weapons.forEach(async (weapon, i) => {
        renderer.setShape(resultShape(i), round);
        renderer.setArt(i, null); // 前の抽選の絵を出さない
        try {
          const image = await load(weaponImage(weapon));
          const shape = traceShape(image);
          if (painter.renderer !== renderer) return;
          renderer.setShape(resultShape(i), shape);
          renderer.setArt(i, image);
          onReady(i);
        } catch (error) {
          console.warn(`ブキの画像を演出に使えません: ${weapon.id}`, error);
        }
      });
    },
  };
}
