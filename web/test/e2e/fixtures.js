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
