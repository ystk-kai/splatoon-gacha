// インクを描くシェーダー。
//
// 1. 「場」を半分の解像度の浮動小数テクスチャに描く。1 滴ごとに exp(-距離/粘り) を足すだけなので、
//    近づいた滴どうしが自然につながる。足し算なので順番も並べ替えも要らない。
//    赤・緑・青・透明度の 4 つの成分を、4 色のインクの置き場として使う。
// 2. 画面へは、場を距離に戻し、0 の等高線で切って色を塗る。場はなめらかなので、半分の解像度でも縁はくっきり出る。
//
// 出力はすべて、色に透明度を掛けた形（premultiplied）。縁に黒ずみを出さないため。

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
`;

// 座標は CSS の px、左上が原点。
const PROJECT = `
uniform vec2 uView;
vec4 project(vec2 p) { return vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.); }
`;

const DEPTH = `
uniform float uBlend; // 粘り。大きいほど遠くの滴とつながる（px）
uniform float uDepth; // 縁から、この深さで厚みが頭打ちになる（px）
float toDistance(float field) { return -uBlend * log(field + 1e-6); }
vec4 toDistance(vec4 field) { return -uBlend * log(field + 1e-6); }
`;

// 光は左上から。つやの形に段を付けて、写真のようなぼけではなく、塗ったインクの照りに見せる。
const SHADE = `
const vec3 LIGHT = vec3(-.42, -.63, .653);
vec3 shade(vec3 normal, vec3 base, vec3 deep, vec3 bright, float gloss) {
  float lit = dot(normal, LIGHT);
  vec3 color = mix(deep, base, smoothstep(-.1, .58, lit));
  color = mix(color, bright, smoothstep(.74, .97, lit) * .8);
  float shine = max(reflect(-LIGHT, normal).z, 0.);
  color = mix(color, bright, smoothstep(.8, .93, shine) * .55 * gloss);
  color = mix(color, vec3(1.), smoothstep(.95, .975, shine) * gloss);
  // 右下の縁に、地面からの照り返し
  color += bright * smoothstep(.55, 1., dot(normal, vec3(.5, .74, .45))) * .22;
  return color;
}
`;

/** 線分に太さを付けた形（端ごとに太さが違ってよい）。円・指・垂れ・飛ぶ滴のすべてに使う。 */
export const CAPSULE_VERTEX = `${HEAD}${PROJECT}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aSegment; // 始点 xy、終点 xy
layout(location = 2) in vec4 aShape;   // 始点の半径、終点の半径、インクの番号、つなぎ目（1: 始点、2: 終点、3: 両方）
uniform vec2 uShake;
uniform float uReach;
out vec2 vPoint;
flat out vec4 vSegment;
flat out vec4 vShape;
void main() {
  vec2 from = aSegment.xy + uShake, to = aSegment.zw + uShake;
  vec2 axis = to - from;
  float size = length(axis);
  vec2 along = size > .001 ? axis / size : vec2(1., 0.);
  // 細るほうへすぼめた台形で囲む。長方形で囲むと、指や尾のまわりを倍近く塗ることになる
  vec2 pad = aShape.xy + uReach;
  if (abs(pad.x - pad.y) >= size) pad = vec2(max(pad.x, pad.y));
  float lean = (pad.y - pad.x) / max(size, .001);
  float end = aCorner.x < 0. ? pad.x : pad.y;
  float wide = end * (1. + max(0., aCorner.x * lean));
  vec2 p = (aCorner.x < 0. ? from : to) + along * aCorner.x * end + vec2(-along.y, along.x) * aCorner.y * wide;
  vPoint = p;
  vSegment = vec4(from, to);
  vShape = aShape;
  gl_Position = project(p);
}`;

const CAPSULE = `
in vec2 vPoint;
flat in vec4 vSegment;
flat in vec4 vShape;
vec2 nearest() {
  vec2 axis = vSegment.zw - vSegment.xy, p = vPoint - vSegment.xy;
  float along = clamp(dot(p, axis) / max(dot(axis, axis), .0001), 0., 1.);
  return vec2(length(p - axis * along), mix(vShape.x, vShape.y, along));
}
vec4 channel(float ink) { return vec4(equal(vec4(0., 1., 2., 3.), vec4(ink))); }
`;

/** 場に滴を足す。折れ線のつなぎ目は二重に足すと節になるので、隣どうしで受け持ちを入れ替えていく。 */
export const FIELD_FRAGMENT = `${HEAD}${DEPTH}${CAPSULE}
uniform float uReach;
out vec4 outField;
void main() {
  vec2 hit = nearest(), axis = vSegment.zw - vSegment.xy;
  float field = exp(-max(hit.x - hit.y, -uDepth) / uBlend) - exp(-uReach / uBlend);
  float along = dot(vPoint - vSegment.xy, axis) / max(dot(axis, axis), .0001);
  if (mod(vShape.w, 2.) > .5) field *= smoothstep(-.5, .5, along);
  if (vShape.w > 1.5) field *= smoothstep(-.5, .5, 1. - along);
  outField = channel(vShape.z) * max(field, 0.);
}`;

/** 場に穴をあける。膜が裂けるところに使う。掛け算で薄めるので、穴の縁にも厚みが付く。 */
export const HOLE_FRAGMENT = `${HEAD}${DEPTH}${CAPSULE}
out vec4 outKeep;
void main() {
  vec2 hit = nearest();
  outKeep = vec4(exp(-clamp(uDepth - (hit.x - hit.y), 0., uDepth * 3.) / uBlend));
}`;

/** 場にブキの影を足す。2 つの形の距離を混ぜるので、溶けるように化ける。 */
export const SHAPE_VERTEX = `${HEAD}${PROJECT}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPlace; // 中心 xy、半分の大きさ、傾き
layout(location = 2) in vec4 aCell;  // 化ける前の番号、後の番号、進み、太らせる量（px）
uniform vec2 uShake;
out vec2 vLocal;
flat out vec4 vPlace;
flat out vec4 vCell;
void main() {
  vec2 local = aCorner * 1.35; // 太らせた分と裾がはみ出す余白
  float c = cos(aPlace.w), s = sin(aPlace.w);
  vLocal = local;
  vPlace = aPlace;
  vCell = aCell;
  gl_Position = project(aPlace.xy + uShake + mat2(c, s, -s, c) * local * aPlace.z);
}`;

export const SHAPE_FRAGMENT = `${HEAD}${DEPTH}
uniform sampler2D uShapes;
uniform vec2 uGrid; // 横に並ぶ数、1 つの形の画素数
uniform float uReach;
in vec2 vLocal;
flat in vec4 vPlace;
flat in vec4 vCell;
out vec4 outField;
float shapeDistance(float cell) {
  vec2 inside = clamp(vLocal * .5 + .5, 1. / uGrid.y, 1. - 1. / uGrid.y);
  vec2 at = vec2(mod(cell, uGrid.x), floor(cell / uGrid.x));
  float edge = texture(uShapes, (at + inside) / uGrid.x).r;
  return edge + length((vLocal * .5 + .5 - inside) * uGrid.y); // 枠の外は、枠までの距離を足す
}
void main() {
  float far = mix(shapeDistance(vCell.x), shapeDistance(vCell.y), vCell.z) * vPlace.z * 2. / uGrid.y - vCell.w;
  float field = exp(-max(far, -uDepth) / uBlend) - exp(-uReach / uBlend);
  outField = vec4(max(field, 0.), 0., 0., 0.);
}`;

export const RECT_VERTEX = `${HEAD}${PROJECT}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aRect; // 左上 xy、幅と高さ
out vec2 vPoint;
void main() {
  vPoint = aRect.xy + (aCorner * .5 + .5) * aRect.zw;
  gl_Position = project(vPoint);
}`;

const SURFACE = `
uniform vec2 uView;
uniform sampler2D uField;
uniform sampler2D uGrain;
uniform vec4 uFlow; // 模様を引き伸ばす中心 xy、外へずらす距離、引き伸ばした模様を混ぜる割合
uniform float uTime;
uniform float uPixel; // 描く 1 画素が CSS の何 px か
uniform float uUnit; // 画面の短い辺の 1%
in vec2 vPoint;
out vec4 outColor;
vec4 fieldAt(vec2 p) { return toDistance(texture(uField, vec2(p.x, uView.y - p.y) / uView)); }

vec2 grainAt(vec2 p) {
  vec2 a = texture(uGrain, p / (uUnit * 80.) + vec2(uTime * .012, uTime * .02)).xy;
  vec2 b = texture(uGrain, p / (uUnit * 38.) - vec2(uTime * .016, -uTime * .03) + a * .05).xy;
  return a * .62 + b * .3;
}

// 面のうねり。画面を覆う膜では、中心から外へ引き伸ばして勢いを出す。
vec2 ripple(vec2 p) {
  if (uFlow.w <= 0.) return grainAt(p);
  vec2 away = p - uFlow.xy;
  float far = length(away);
  vec2 stretched = grainAt(uFlow.xy + away * (far + 1.) / (far + 1. + uFlow.z));
  return uFlow.w >= 1. ? stretched : mix(grainAt(p), stretched, uFlow.w);
}

// 縁は丸く盛り上がり、奥へ行くほど平らになる。
vec3 surface(vec2 slope, float inside, vec2 wave) {
  float rise = clamp(inside / uDepth, 0., 1.);
  float steep = (1. - rise) / sqrt(max(1. - (1. - rise) * (1. - rise), .02));
  return normalize(vec3(slope * min(steep, 2.4) + wave * smoothstep(0., .8, rise), 1.));
}
`;

/** 4 色のインクを重ねる。番号の小さい色ほど上に来て、下の層に影を落とす。 */
export const INK_FRAGMENT = `${HEAD}${DEPTH}${SHADE}${SURFACE}
uniform vec3 uBase[4];
uniform vec3 uDeep[4];
uniform vec3 uBright[4];
uniform float uShadow;
uniform float uFlat[4]; // 1 で、つやも影も無い単色になる
void main() {
  vec4 at = fieldAt(vPoint);
  vec4 above = fieldAt(vPoint - vec2(.35, .8) * uDepth * .5);
  float step1 = uDepth * .11;
  if (min(min(at.x, at.y), min(at.z, at.w)) > step1 * 3. && min(min(above.x, above.y), min(above.z, above.w)) > step1 * 3.) discard;
  vec4 dx = (fieldAt(vPoint + vec2(step1, 0.)) - fieldAt(vPoint - vec2(step1, 0.))) / (2. * step1);
  vec4 dy = (fieldAt(vPoint + vec2(0., step1)) - fieldAt(vPoint - vec2(0., step1))) / (2. * step1);
  vec2 wave = ripple(vPoint);
  vec3 color = vec3(0.);
  float alpha = 0.;
  for (int i = 3; i >= 0; i--) {
    float dark = smoothstep(uDepth * .28, -uDepth * .5, above[i]) * uShadow * (1. - uFlat[i]);
    color *= 1. - dark;
    alpha += dark * (1. - alpha);
    vec2 slope = vec2(dx[i], dy[i]);
    float cover = clamp(.5 - at[i] / (max(length(slope), .5) * uPixel * 1.2), 0., 1.);
    if (cover <= 0.) continue;
    vec3 normal = surface(slope, -at[i], wave);
    color = mix(color, mix(shade(normal, uBase[i], uDeep[i], uBright[i], 1.), uBase[i], uFlat[i]), cover);
    alpha = mix(alpha, 1., cover);
  }
  outColor = vec4(color, alpha);
}`;

/** ブキを包むインク。ブキの絵より手前に、1 色だけ描く。 */
export const COAT_FRAGMENT = `${HEAD}${DEPTH}${SHADE}${SURFACE}
uniform vec3 uTone[3];
void main() {
  float at = fieldAt(vPoint).x;
  float step1 = uDepth * .1;
  if (at > step1 * 2.) discard;
  vec2 slope = vec2(
    fieldAt(vPoint + vec2(step1, 0.)).x - fieldAt(vPoint - vec2(step1, 0.)).x,
    fieldAt(vPoint + vec2(0., step1)).x - fieldAt(vPoint - vec2(0., step1)).x) / (2. * step1);
  float cover = clamp(.5 - at / (max(length(slope), .5) * uPixel * 1.2), 0., 1.);
  vec3 normal = surface(slope, -at, ripple(vPoint) * .6);
  outColor = vec4(shade(normal, uTone[0], uTone[1], uTone[2], 1.), 1.) * cover;
}`;

/** 飛ぶ滴。場を通さず画面の解像度で直接描くので、小さくてもつぶれない。 */
export const DROP_FRAGMENT = `${HEAD}${CAPSULE}${SHADE}
uniform vec3 uBase[4];
uniform vec3 uDeep[4];
uniform vec3 uBright[4];
uniform float uPixel;
uniform float uFlat[4];
out vec4 outColor;
void main() {
  vec2 axis = vSegment.zw - vSegment.xy, p = vPoint - vSegment.xy;
  float along = clamp(dot(p, axis) / max(dot(axis, axis), .0001), 0., 1.);
  vec2 away = p - axis * along;
  // 両端で傾きが 0 になる細らせ方。直線だと円錐に、急に細らせると尻にこぶが見える
  float radius = max(mix(vShape.x, vShape.y, smoothstep(0., 1., along)), .01), far = length(away);
  float cover = clamp(.5 - (far - radius) / (uPixel * 1.2), 0., 1.);
  if (cover <= 0.) discard;
  vec2 tilt = away / max(far, .001) * min(far / radius, 1.) * .93;
  vec3 normal = vec3(tilt, sqrt(1. - dot(tilt, tilt)));
  int ink = int(vShape.z + .5);
  vec3 color = shade(normal, uBase[ink], uDeep[ink], uBright[ink], smoothstep(1.5, 4., radius / uPixel));
  outColor = vec4(mix(color, uBase[ink], uFlat[ink]), 1.) * cover;
}`;

/** ブキの絵。256px の素材を大きく出すので、ぼけないように補間し、白いフチの輪郭を立て直す。 */
export const ART_VERTEX = `${HEAD}${PROJECT}
layout(location = 0) in vec2 aCorner;
uniform vec4 uPlace; // 中心 xy、半分の大きさ、傾き
uniform vec2 uSquash; // 横と縦の伸び
uniform vec2 uShake;
out vec2 vLocal;
void main() {
  vLocal = aCorner * 1.12;
  float c = cos(uPlace.w), s = sin(uPlace.w);
  gl_Position = project(uPlace.xy + uShake + mat2(c, s, -s, c) * (vLocal * uSquash) * uPlace.z);
}`;

export const ART_FRAGMENT = `${HEAD}
uniform sampler2D uArt;
uniform vec4 uPlace;
uniform float uPixel;
uniform float uGlint; // 光の帯の位置。-1 〜 1 の間だけ見える
in vec2 vLocal;
out vec4 outColor;
vec4 sharp(vec2 uv) {
  vec2 size = vec2(textureSize(uArt, 0));
  float zoom = uPlace.z * 2. / uPixel / size.x;
  if (zoom < 1.05) return texture(uArt, uv);
  // Catmull-Rom 補間（9 回の読み取り）
  vec2 at = uv * size, base = floor(at - .5) + .5, f = at - base;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w12 = w1 + w2;
  vec2 p0 = (base - 1.) / size, p12 = (base + w2 / w12) / size, p3 = (base + 2.) / size;
  vec4 sum = texture(uArt, vec2(p0.x, p0.y)) * w0.x * w0.y + texture(uArt, vec2(p12.x, p0.y)) * w12.x * w0.y + texture(uArt, vec2(p3.x, p0.y)) * w3.x * w0.y;
  sum += texture(uArt, vec2(p0.x, p12.y)) * w0.x * w12.y + texture(uArt, vec2(p12.x, p12.y)) * w12.x * w12.y + texture(uArt, vec2(p3.x, p12.y)) * w3.x * w12.y;
  sum += texture(uArt, vec2(p0.x, p3.y)) * w0.x * w3.y + texture(uArt, vec2(p12.x, p3.y)) * w12.x * w3.y + texture(uArt, vec2(p3.x, p3.y)) * w3.x * w3.y;
  sum = clamp(sum, 0., 1.);
  float edge = clamp((sum.a - .5) * max(zoom, 1.) * .9 + .5, 0., 1.);
  return vec4(sum.rgb / max(sum.a, .001), 1.) * edge;
}
float inkAt(vec2 local) { vec2 uv = local * .5 + .5; return all(lessThan(abs(local), vec2(1.))) ? texture(uArt, uv).a : 0.; }
void main() {
  vec4 art = all(lessThan(abs(vLocal), vec2(1.))) ? sharp(vLocal * .5 + .5) : vec4(0.);
  float band = 1. - smoothstep(.0, .16, abs(vLocal.x * .8 + vLocal.y * .45 - uGlint * 1.6));
  art.rgb = mix(art.rgb, vec3(art.a), band * .55);
  float c = cos(uPlace.w), s = sin(uPlace.w);
  vec2 fall = vec2(.035, .075) * mat2(c, s, -s, c); // 影は、絵が傾いても画面の右下へ落とす
  float shadow = inkAt(vLocal - fall) * .34;
  outColor = art + vec4(0., 0., 0., shadow) * (1. - art.a);
}`;

/** 面のうねりに使う、継ぎ目のない模様の傾き。起動時に 1 度だけ作る。 */
export const GRAIN_FRAGMENT = `${HEAD}
in vec2 vPoint;
out vec4 outGrain;
vec2 lean(vec2 p, float period) {
  float turn = fract(sin(dot(mod(p, period), vec2(127.1, 311.7))) * 43758.5453) * 6.2832;
  return vec2(cos(turn), sin(turn));
}
// 格子の向きが目立たないよう、傾きを補間する型の雑音を使う
float noise(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(dot(lean(i, period), f), dot(lean(i + vec2(1., 0.), period), f - vec2(1., 0.)), u.x),
             mix(dot(lean(i + vec2(0., 1.), period), f - vec2(0., 1.)), dot(lean(i + 1., period), f - 1.), u.x), u.y);
}
float height(vec2 uv) { return noise(uv * 5., 5.) + noise(uv * 11., 11.) * .34; }
void main() {
  vec2 e = vec2(1. / 256., 0.);
  outGrain = vec4(height(vPoint + e.xy) - height(vPoint - e.xy), height(vPoint + e.yx) - height(vPoint - e.yx), 0., 1.) * 14.;
}`;
