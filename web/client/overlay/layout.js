// 人数と画面の形から、置き場所と大きさを決める。インク（canvas）とカード（DOM）が同じ数字を使う。

/** 縦横の並べ方を全部試し、1 人分がいちばん大きくなるものを選ぶ。 */
function bestGrid(count, width, height) {
  let best = null;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const cell = { width: width / columns, height: height / rows };
    const size = Math.min(cell.width / 1.3, cell.height);
    if (!best || size > best.size) best = { columns, cell, size };
  }
  return best;
}

export function createLayout(count, width, height) {
  const short = Math.min(width, height);
  const margin = short * 0.035;
  const { columns, cell, size: room } = bestGrid(count, width - margin * 2, height - margin * 2);
  const size = Math.min(room, short * 0.88);
  const art = size * 0.56;
  const pitch = Math.min(cell.width, size * 1.62); // 横長の画面で、左右に離れすぎないようにする
  const slots = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, count - row * columns); // 端数の行は中央に寄せる
    return {
      x: width / 2 + ((i % columns) - (inRow - 1) / 2) * pitch,
      y: margin + (row + 0.5) * cell.height - size * 0.085, // 下に文字が来る分だけ上げる
      art,
    };
  });
  return {
    width,
    height,
    unit: short / 100, // 画面の短い辺の 1%
    center: { x: width / 2, y: height / 2 },
    slots,
    size,
    cardWidth: pitch,
  };
}
