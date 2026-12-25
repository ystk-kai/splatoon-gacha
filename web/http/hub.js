// WebSocket はサーバーから画面への通知だけに使う。画面からの操作は HTTP で受けて検証する。
// 例外はオーバーレイの「演出が終わった」の知らせだけ。

const ROLES = ['dashboard', 'overlay', 'widget', 'viewer'];
const HEARTBEAT_MS = 30000;

function createHub() {
  const clients = new Set();
  const handlers = { overlayCompleted: () => {}, overlayGone: () => {}, changed: () => {} };

  const send = (client, message) => {
    if (client.socket.readyState === 1) client.socket.send(JSON.stringify(message));
  };
  const count = (role) => [...clients].filter((client) => client.role === role).length;

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.socket.terminate();
        continue;
      }
      client.alive = false;
      client.socket.ping();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  return {
    on: (name, handler) => {
      handlers[name] = handler;
    },
    add(socket, role, greeting) {
      const client = { socket, role, alive: true };
      clients.add(client);
      socket.on('pong', () => {
        client.alive = true;
      });
      socket.on('error', () => socket.terminate());
      socket.on('message', (raw) => {
        if (role !== 'overlay') return;
        try {
          const message = JSON.parse(raw.toString());
          if (message.type === 'overlay-animation-completed') handlers.overlayCompleted(message.data?.gachaId);
        } catch {
          // 壊れた通知は捨てる。進行はサーバーの時間切れで戻る
        }
      });
      socket.on('close', () => {
        clients.delete(client);
        if (role === 'overlay' && count('overlay') === 0) handlers.overlayGone();
        handlers.changed();
      });
      for (const message of greeting) send(client, message);
      handlers.changed();
    },
    /** roles を渡すと、その画面だけに送る。 */
    broadcast(message, roles = ROLES) {
      for (const client of clients) if (roles.includes(client.role)) send(client, message);
    },
    count,
    counts: () => Object.fromEntries(ROLES.map((role) => [role, count(role)])),
    close() {
      clearInterval(heartbeat);
      for (const client of clients) client.socket.terminate();
    },
  };
}

module.exports = { createHub, ROLES };
