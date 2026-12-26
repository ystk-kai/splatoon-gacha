const base = require('@playwright/test');
const { createApp } = require('../../app');
const { createTunnel } = require('../../infrastructure/tunnel');

/** ワーカーごとに、空いているポートで本物のサーバーを立てる。設定は保存しない。 */
exports.test = base.test.extend({
  app: [async ({}, use) => {
    const app = createApp({ store: { load: () => null, save: () => {} }, tunnel: createTunnel() });
    await Promise.all([app.control.listen({ port: 0, host: '127.0.0.1' }), app.open.listen({ port: 0, host: '127.0.0.1' })]);
    await use(app);
    await app.close();
  }, { scope: 'worker' }],
  baseURL: async ({ app }, use) => { await use(`http://127.0.0.1:${app.control.server.address().port}`); },
  viewerURL: async ({ app }, use) => { await use(`http://127.0.0.1:${app.open.server.address().port}/viewer`); },
});
exports.expect = base.expect;

/**
 * 試験環境に GPU があるかどうかで結果が変わらないよう、GPU の状態を決める。
 * real: GPU がある（試験環境ではソフトウェアで代わりに描かせる）、software: ソフトウェア描画しかない、none: WebGL が無い
 */
exports.fakeGpu = async (page, gpu) => {
  await page.addInitScript((kind) => {
    window.frames_ = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) => request((now) => { window.frames_++; draw(now); });
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function patched(type, options) {
      if (type === 'webgl2' && kind === 'none') return null;
      return getContext.call(this, type, options && { ...options, failIfMajorPerformanceCaveat: false });
    };
    const { getParameter } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.getParameter = function patched(name) {
      const { UNMASKED_RENDERER_WEBGL } = this.getExtension('WEBGL_debug_renderer_info') ?? {};
      if (name !== UNMASKED_RENDERER_WEBGL) return getParameter.call(this, name);
      return kind === 'real' ? 'ANGLE (Test GPU, Direct3D11)' : 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)';
    };
  }, gpu);
};
