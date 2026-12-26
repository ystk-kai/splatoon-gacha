// 動きの部品。どれも時刻だけから値が決まる。コマ数に頼らないので、30fps でも 60fps でも同じ速さで進む。

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (from, to, p) => from + (to - from) * p;
/** start から length かけて 0 → 1 に進む割合。 */
export const span = (t, start, length) => clamp01((t - start) / length);

export const easeIn = (p, power = 3) => p ** power;
export const easeOut = (p, power = 3) => 1 - (1 - p) ** power;
export const easeInOut = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);

/** 行き過ぎてから落ち着く 0 → 1。hz は揺れの速さ、damp は収まりの速さ。 */
export function spring(ms, hz = 3.2, damp = 7) {
  if (ms <= 0) return 0;
  const s = ms / 1000;
  const w = Math.PI * 2 * hz;
  return 1 - Math.exp(-damp * s) * (Math.cos(w * s) + (damp / w) * Math.sin(w * s));
}

/** 叩かれた瞬間に 1 になり、すぐに消える。 */
export const kick = (ms, fade) => (ms < 0 ? 0 : Math.exp(-ms / fade));

/** 種から決まる乱数。同じ抽選なら、どのオーバーレイでも同じ絵になる。 */
export function createRandom(seedText) {
  let state = 2166136261;
  for (const char of String(seedText)) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let v = Math.imul(state ^ (state >>> 15), 1 | state);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (from, to) => from + (to - from) * next(),
    sign: () => (next() < 0.5 ? -1 : 1),
    pick: (items) => items[Math.floor(next() * items.length)],
    list: (length, make) => Array.from({ length }, (_, i) => make(i)),
  };
}
