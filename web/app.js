// 部品を組み立て、2 つの待受を作る。
//   操作用: 同じ PC の画面・OBS・外部ツール向け。すべての機能
//   公開用: トンネルの先につなぐ。視聴者画面に必要なものだけ（操作画面や設定は存在しない）

const path = require('path');
const Fastify = require('fastify');
const { createCatalog } = require('./domain/weapon-catalog');
const { DrawError } = require('./domain/draw');
const { createSettings, SettingsError } = require('./application/settings');
const { createGachaService } = require('./application/gacha-service');
const { createHub } = require('./http/hub');
const { createGuard, publicGuard } = require('./http/guard');
const { renderPage } = require('./http/pages');
const { buildId, bundleClient, toAssets } = require('./http/build-assets');

const STATUS = { busy: 409, not_enough_weapons: 422, empty_pool: 422, no_players: 422 };

function createApp({
  weaponsData = require('./data/weapons.json'),
  store,
  tunnel,
  allowedHosts = [],
  cdnBaseUrl = '',
  logger = false,
  assets = toAssets(bundleClient()),
  gacha: gachaOptions = {},
}) {
  const catalog = createCatalog(weaponsData);
  const settings = createSettings({ catalog, store });
  const hub = createHub();

  const gacha = createGachaService({
    ...gachaOptions,
    catalog,
    settings,
    hasOverlay: () => settings.get().overlayEnabled && hub.count('overlay') > 0,
    broadcast: (message) => {
      hub.broadcast(message);
      publish();
    },
  });

  const tunnelStatus = () => ({ ...tunnel.getStatus(), services: tunnel.getAvailableServices() });

  const privateState = () => ({
    settings: settings.get(),
    gacha: gacha.getState(),
    clients: hub.counts(),
    tunnel: tunnelStatus(),
  });
  // 視聴者に渡すのは、画面に出すものだけ。グローバル IP などトンネルの情報は含めない。
  const viewerState = () => {
    const { viewerEnabled, allowedGachaModes, playerCount, gachaPlayers } = settings.get();
    const drawCount = gachaPlayers.slice(0, playerCount).filter(Boolean).length;
    return { enabled: viewerEnabled, allowedGachaModes, drawCount, gacha: viewerEnabled ? gacha.getState() : null };
  };
  const build = buildId(assets);
  const displayState = () => {
    const { overlayEnabled, widgetEnabled, skipAnimation, playerCount } = settings.get();
    return { overlayEnabled, widgetEnabled, skipAnimation, playerCount, build };
  };

  function publish() {
    hub.broadcast({ type: 'state', data: privateState() }, ['dashboard']);
    hub.broadcast({ type: 'viewer-state', data: viewerState() }, ['viewer']);
  }
  hub.on('changed', publish);
  hub.on('overlayCompleted', (id) => gacha.complete(id));
  hub.on('overlayGone', () => gacha.overlayGone());

  function updateSettings(patch) {
    const next = settings.update(patch);
    hub.broadcast({ type: 'display', data: displayState() }, ['overlay', 'widget']);
    if ('playerCount' in patch || 'playerNames' in patch) gacha.refresh();
    if (patch.overlayEnabled === false) gacha.overlayGone();
    publish();
    return next;
  }

  function createServer({ guard, roles, bodyLimit = 64 * 1024 }) {
    // クエリに設定やファイル名は載らないが、配信中のログに名前を残さないよう要求の本文は記録しない。
    const server = Fastify({ logger, bodyLimit });
    server.addHook('onRequest', async (request, reply) => {
      const refused = guard(request);
      if (refused) return reply.code(403).send({ error: refused, code: 'forbidden' });
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Referrer-Policy', 'no-referrer');
    });
    // WebSocket への切り替えを断ったとき、Node はソケットを閉じない。残すと接続が溜まり、終了もできなくなる。
    server.addHook('onResponse', async (request, reply) => {
      if (request.headers.upgrade && reply.statusCode >= 400) request.raw.socket.destroySoon();
    });
    server.setErrorHandler((error, request, reply) => {
      if (error instanceof DrawError) {
        return reply.code(STATUS[error.code] || 400).send({ error: error.message, code: error.code });
      }
      if (error instanceof SettingsError) return reply.code(400).send({ error: error.message, code: 'invalid_settings' });
      const status = error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
      if (status === 500) console.error(error);
      return reply.code(status).send({ error: status === 500 ? 'サーバーで問題が起きました' : error.message });
    });
    server.register(require('@fastify/static'), {
      root: path.join(__dirname, 'public'),
      index: false,
      maxAge: '1h',
    });
    server.register(require('@fastify/websocket'), { options: { maxPayload: 4096 } });
    server.get('/assets/:name', (request, reply) => {
      const asset = assets.get(request.params.name);
      if (!asset) return reply.callNotFound();
      return reply.type(asset.type).header('Cache-Control', 'no-cache').send(asset.body);
    });
    server.get('/api/weapons', async () => catalog.data);
    server.register(async (scope) => {
      scope.get('/ws', { websocket: true }, (socket, request) => {
        const role = request.query.role;
        if (!roles.includes(role)) {
          socket.close(1008, 'role');
          return;
        }
        const greeting = [];
        if (role === 'overlay' || role === 'widget') greeting.push({ type: 'display', data: displayState() });
        if (role === 'widget' && gacha.getResultMessage()) greeting.push(gacha.getResultMessage());
        hub.add(socket, role, greeting);
      });
    });
    const page = (name) => async (request, reply) =>
      reply.type('text/html; charset=utf-8').header('Cache-Control', 'no-cache').send(renderPage(name, { cdnBaseUrl, build }));

    server.get('/viewer', page('viewer'));
    server.post('/api/viewer/gacha', async (request) => {
      const { viewerEnabled, allowedGachaModes } = settings.get();
      if (!viewerEnabled) throw new DrawError('viewer_disabled', '視聴者画面は現在使えません');
      const { mode = 'weapon', filter } = request.body || {};
      if (!allowedGachaModes.includes(mode)) throw new DrawError('mode_not_allowed', 'このガチャモードは許可されていません');
      // だれの分を引くか、対象のブキ、重複の扱いは、配信者の設定に従う。
      return gacha.spin({ mode, filter, source: 'viewer' });
    });
    return { server, page };
  }

  const { server: control, page } = createServer({
    guard: createGuard(allowedHosts),
    roles: ['dashboard', 'overlay', 'widget', 'viewer'],
  });
  control.get('/', (request, reply) => reply.redirect('/dashboard'));
  for (const name of ['dashboard', 'overlay', 'widget']) control.get(`/${name}`, page(name));
  control.get('/health', async () => ({
    app: 'splatoon-gacha',
    status: 'ok',
    weaponsCount: catalog.weapons.length,
    gameVersion: catalog.data.gameVersion,
    clients: hub.counts(),
  }));
  control.get('/api/state', async () => privateState());
  control.post('/api/settings', async (request) => updateSettings(request.body));
  control.post('/api/gacha', async (request) => {
    const { mode, filter, weaponIds, allowDuplicates, allowSameType, players, source = 'api' } = request.body || {};
    return gacha.spin({ mode, filter, weaponIds, allowDuplicates, allowSameType, players, source: String(source).slice(0, 40) });
  });
  control.post('/api/gacha/assign', async (request) => {
    const { player, weaponId } = request.body || {};
    gacha.assign(player, weaponId);
    return gacha.getState().result;
  });
  control.post('/api/players/remove', async (request) => updateSettings(gacha.removePlayer(request.body?.player)));
  control.post('/api/gacha/stop', async () => ({ stopped: gacha.stop() }));
  control.post('/api/gacha/clear', async () => {
    gacha.clear();
    return { ok: true };
  });

  control.post('/api/tunnel/service', async (request) => {
    if (tunnel.getStatus().status !== 'disconnected' && tunnel.getStatus().status !== 'error') {
      throw new SettingsError('公開を止めてからサービスを変えてください');
    }
    tunnel.setServiceType(request.body?.serviceType);
    publish();
    return tunnelStatus();
  });
  for (const action of ['start', 'stop']) {
    control.post(`/api/tunnel/${action}`, async (request, reply) => {
      try {
        // つなぐ先は公開用の待受だけ。操作用のポートは要求から指定させない。
        await (action === 'start' ? tunnel.start(publicPort()) : tunnel.stop());
        return tunnelStatus();
      } catch (error) {
        return reply.code(502).send({ error: error.message, code: 'tunnel_failed' });
      }
    });
  }

  tunnel.onChange(() => publish());

  const { server: open } = createServer({ guard: publicGuard, roles: ['viewer'], bodyLimit: 4096 });
  open.get('/', (request, reply) => reply.redirect('/viewer'));
  const publicPort = () => open.server.address().port;

  return {
    control,
    open,
    settings,
    gacha,
    async close() {
      gacha.dispose();
      hub.close();
      await Promise.all([control.close(), open.close()]);
    },
  };
}

module.exports = { createApp };
