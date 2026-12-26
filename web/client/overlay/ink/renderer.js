// Frame（1 コマ分の材料）を canvas に描く。どの場面かは知らない。

import { toRgb } from '../palette.js';
import { compile, createInstances, createTarget, createTexture } from './gl.js';
import * as shaders from './shaders.js';

const TILES_X = 24; // インクのある区画だけを塗るための、画面の分割数
const TILES_Y = 14;
const GRID = 4; // 影の形を並べるテクスチャの、縦横の数
const FIELD_LIMIT = 960; // 場の長い辺の上限（画素）
// 粘り・厚み・裾の届く距離（画面の短い辺の 1% が単位）。ブキを包む膜は、形が読めるように薄くする
const POOL = { blend: 1.05, depth: 4.2, reach: 5.2 };
const COAT = { blend: 0.5, depth: 2.5, reach: 2.6 };

export const SHAPE_CELL = 128;
export const SHAPE_COUNT = GRID * GRID;

/** GPU が無く、CPU に描かせる環境か。配信の CPU を食いつぶすので、そのときは演出を DOM だけにする。 */
function isSoftware(gl) {
  // 新しい Chromium は、下の failIfMajorPerformanceCaveat を付けてもソフトウェア描画を返すことがある。名前でも見分ける
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info !== null && /swiftshader|llvmpipe|softpipe|basic render/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
}

/** WebGL2 と浮動小数の描き込みが使えないとき、またはソフトウェア描画になるときは null。 */
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl || isSoftware(gl)) return null;
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;

  const field = compile(gl, shaders.CAPSULE_VERTEX, shaders.FIELD_FRAGMENT);
  const hole = compile(gl, shaders.CAPSULE_VERTEX, shaders.HOLE_FRAGMENT);
  const shape = compile(gl, shaders.SHAPE_VERTEX, shaders.SHAPE_FRAGMENT);
  const ink = compile(gl, shaders.RECT_VERTEX, shaders.INK_FRAGMENT);
  const coat = compile(gl, shaders.RECT_VERTEX, shaders.COAT_FRAGMENT);
  const drop = compile(gl, shaders.CAPSULE_VERTEX, shaders.DROP_FRAGMENT);
  const art = compile(gl, shaders.ART_VERTEX, shaders.ART_FRAGMENT);

  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const pairs = createInstances(gl, corners, [1, 2]);
  const rects = createInstances(gl, corners, [1]);
  const back = createTarget(gl);
  const front = createTarget(gl);

  const shapes = createTexture(gl);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, GRID * SHAPE_CELL, GRID * SHAPE_CELL, 0, gl.RED, gl.FLOAT, null);
  const arts = [];
  const grain = createGrain();

  const tiles = new Uint8Array(TILES_X * TILES_Y);
  const tileRects = new Float32Array(TILES_X * TILES_Y * 4);
  const one = new Float32Array(4);
  let view = { width: 1, height: 1, unit: 1, scale: 1 };
  let tones = null;

  function createGrain() {
    const texture = createTexture(gl, { min: gl.LINEAR_MIPMAP_LINEAR, wrap: gl.REPEAT });
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 256, 256, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const { program, uniforms } = compile(gl, shaders.RECT_VERTEX, shaders.GRAIN_FRAGMENT);
    gl.viewport(0, 0, 256, 256);
    gl.useProgram(program);
    gl.uniform2f(uniforms.uView, 1, 1);
    rects.draw(new Float32Array([0, 0, 1, 1]), 1);
    gl.deleteFramebuffer(framebuffer);
    gl.deleteProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }

  function use({ program, uniforms }, frame, body = POOL) {
    gl.useProgram(program);
    gl.uniform2f(uniforms.uView, view.width, view.height);
    if (uniforms.uShake) gl.uniform2f(uniforms.uShake, frame.shakeX, frame.shakeY);
    if (uniforms.uBlend) gl.uniform1f(uniforms.uBlend, view.unit * body.blend);
    if (uniforms.uDepth) gl.uniform1f(uniforms.uDepth, view.unit * body.depth);
    if (uniforms.uReach) gl.uniform1f(uniforms.uReach, view.unit * body.reach);
    if (uniforms.uPixel) gl.uniform1f(uniforms.uPixel, 1 / view.scale);
    if (uniforms.uFlat) gl.uniform1fv(uniforms.uFlat, frame.flat);
    if (uniforms.uBase) {
      gl.uniform3fv(uniforms.uBase, tones.base);
      gl.uniform3fv(uniforms.uDeep, tones.deep);
      gl.uniform3fv(uniforms.uBright, tones.bright);
    }
    return uniforms;
  }

  function bind(unit, texture, location) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(location, unit);
  }

  const drawPairs = (batch) => pairs.draw(batch.data, batch.length);

  function drawField(target, source, frame, body) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (source.blobs.length) {
      use(field, frame, body);
      drawPairs(source.blobs);
    }
    if (source.shapes.length) {
      const uniforms = use(shape, frame, body);
      gl.uniform2f(uniforms.uGrid, GRID, SHAPE_CELL);
      bind(0, shapes, uniforms.uShapes);
      drawPairs(source.shapes);
    }
    if (source.holes.length) {
      const uniforms = use(hole, frame, body);
      gl.uniform1f(uniforms.uReach, view.unit * body.depth);
      gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
      drawPairs(source.holes);
    }
  }

  function useSurface(kind, target, frame, time, body) {
    const uniforms = use(kind, frame, body);
    bind(0, target.texture, uniforms.uField);
    bind(1, grain, uniforms.uGrain);
    gl.uniform4fv(uniforms.uFlow, frame.flow);
    gl.uniform1f(uniforms.uTime, time / 1000);
    gl.uniform1f(uniforms.uUnit, view.unit);
    return uniforms;
  }

  /** 滴の届く区画だけを集める。何も無い所を塗らずに済む。 */
  function collectTiles({ blobs, shapes: placed }, frame) {
    tiles.fill(0);
    const pad = view.unit * 6;
    const mark = (left, top, right, bottom) => {
      const x1 = Math.min(TILES_X - 1, Math.floor((right / view.width) * TILES_X));
      const y1 = Math.min(TILES_Y - 1, Math.floor((bottom / view.height) * TILES_Y));
      for (let y = Math.max(0, Math.floor((top / view.height) * TILES_Y)); y <= y1; y++) {
        for (let x = Math.max(0, Math.floor((left / view.width) * TILES_X)); x <= x1; x++) tiles[y * TILES_X + x] = 1;
      }
    };
    for (let i = 0, at = 0; i < blobs.length; i++, at += 8) {
      const d = blobs.data;
      const r = Math.max(d[at + 4], d[at + 5]) + pad;
      const x0 = d[at] + frame.shakeX, y0 = d[at + 1] + frame.shakeY, x1 = d[at + 2] + frame.shakeX, y1 = d[at + 3] + frame.shakeY;
      mark(Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r, Math.max(y0, y1) + r);
    }
    for (let i = 0, at = 0; i < placed.length; i++, at += 8) {
      const d = placed.data;
      const r = d[at + 2] * 1.5 + pad;
      mark(d[at] - r, d[at + 1] - r, d[at] + r, d[at + 1] + r);
    }
    let count = 0;
    const width = view.width / TILES_X;
    const height = view.height / TILES_Y;
    for (let y = 0; y < TILES_Y; y++) {
      for (let x = 0; x < TILES_X; x++) {
        if (!tiles[y * TILES_X + x]) continue;
        tileRects.set([x * width, y * height, width, height], count++ * 4);
      }
    }
    return count;
  }

  function drawDrops(batch, frame) {
    if (!batch.length) return;
    const uniforms = use(drop, frame);
    gl.uniform1f(uniforms.uReach, 2 / view.scale);
    drawPairs(batch);
  }

  function drawArts(frame) {
    if (!frame.arts.length) return;
    const uniforms = use(art, frame);
    for (const item of frame.arts) {
      if (!arts[item.index]) continue;
      bind(0, arts[item.index], uniforms.uArt);
      gl.uniform4f(uniforms.uPlace, item.x, item.y, item.half, item.tilt);
      gl.uniform2f(uniforms.uSquash, item.squashX, item.squashY);
      gl.uniform1f(uniforms.uGlint, item.glint);
      rects.draw(one, 1);
    }
  }

  function drawCoats(frame, time) {
    const uniforms = useSurface(coat, front, frame, time, COAT);
    for (const { x, y, half, tone } of frame.coats) {
      one.set([x + frame.shakeX - half, y + frame.shakeY - half, half * 2, half * 2]);
      gl.uniform3fv(uniforms.uTone, tone);
      rects.draw(one, 1);
    }
  }

  return {
    /** scale は CSS の 1px を何画素で描くか。重いときに下げる。 */
    resize({ width, height, unit }, scale) {
      view = { width, height, unit, scale };
      const pixels = [width, height].map((size) => Math.max(1, Math.round(size * scale)));
      if (canvas.width === pixels[0] && canvas.height === pixels[1] && back.width) return;
      [canvas.width, canvas.height] = pixels;
      const shrink = Math.min(0.5, FIELD_LIMIT / Math.max(canvas.width, canvas.height));
      for (const target of [back, front]) {
        target.resize(Math.max(1, Math.ceil(canvas.width * shrink)), Math.max(1, Math.ceil(canvas.height * shrink)));
      }
    },

    setInks(inks) {
      tones = Object.fromEntries(['base', 'deep', 'bright'].map((tone) => [tone, new Float32Array(inks.flatMap((entry) => toRgb(entry[tone])))]));
    },

    /** 影の形（距離場）を、番号の場所に入れる。 */
    setShape(index, distances) {
      gl.bindTexture(gl.TEXTURE_2D, shapes);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, (index % GRID) * SHAPE_CELL, Math.floor(index / GRID) * SHAPE_CELL, SHAPE_CELL, SHAPE_CELL, gl.RED, gl.FLOAT, distances);
    },

    setArt(index, image) {
      gl.deleteTexture(arts[index] ?? null);
      arts[index] = null;
      if (!image) return;
      const texture = createTexture(gl, { min: gl.LINEAR_MIPMAP_LINEAR });
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      arts[index] = texture;
    },

    render(frame, time) {
      gl.enable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      if (!frame.back.isEmpty) drawField(back, frame.back, frame, POOL);
      if (!frame.front.isEmpty) drawField(front, frame.front, frame, COAT);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (!frame.back.isEmpty) {
        const uniforms = useSurface(ink, back, frame, time, POOL);
        gl.uniform1f(uniforms.uShadow, 0.42);
        rects.draw(tileRects, collectTiles(frame.back, frame));
      }
      drawDrops(frame.dropsBack, frame);
      drawArts(frame);
      if (!frame.front.isEmpty) drawCoats(frame, time);
      drawDrops(frame.dropsFront, frame);
    },

    clear() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },
  };
}
