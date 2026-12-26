// 色が渦を巻くインクの玉。溜めの始まりと、退場の終わりに同じ姿で現れる。

const TAU = Math.PI * 2;

// 腕 1 本分の滴。[中心からの距離, 太さ, 遅れる角度]（距離と太さは玉の半径が単位）
const ARM = [[0.4, 0.52, 0], [0.6, 0.42, 0.42], [0.76, 0.31, 0.86], [0.88, 0.22, 1.28], [0.96, 0.14, 1.66]];

/** 渦の腕の上の、遅れ late の所にある点。[角度, 中心からの距離] */
export const onArm = (ink, colors, late, spin, turn) => [(ink / colors) * TAU + spin - turn * late, 0.4 + 0.34 * late];

/** spin は回った角度、turn は渦の向き（1 か -1）。drop は崩れ落ちた距離。 */
export function drawBall(frame, { x, y, radius, colors, spin, turn, drop = 0 }) {
  if (radius < 1) return;
  frame.back.blob(x, y + drop, radius * 0.72, colors - 1); // いちばん下の色で、腕の隙間を埋める
  for (let ink = 0; ink < colors; ink++) {
    ARM.forEach(([away, thick, late], j) => {
      const angle = (ink / colors) * TAU + spin - turn * late;
      frame.back.blob(x + Math.cos(angle) * away * radius, y + Math.sin(angle) * away * radius + drop * (0.7 + 0.15 * j), radius * thick, ink);
    });
  }
}

/** 曲がった糸。from から to へ、bend の分だけ横へふくらむ。 */
export function drawThread(frame, from, to, bend, thickFrom, thickTo, ink, parts = 6) {
  const points = [];
  for (let i = 0; i <= parts; i++) {
    const p = i / parts;
    const side = Math.sin(p * Math.PI) * bend;
    points.push(
      from.x + (to.x - from.x) * p - (to.y - from.y) * side,
      from.y + (to.y - from.y) * p + (to.x - from.x) * side,
      (thickFrom + (thickTo - thickFrom) * p) * (1 - 0.45 * Math.sin(p * Math.PI)), // 引っ張られて、中ほどが細る
    );
  }
  frame.back.chain(points, ink);
}
