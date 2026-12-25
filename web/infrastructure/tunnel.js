const { spawn } = require('child_process');

const START_TIMEOUT = 30_000;
const KILL_AFTER = 3_000;

// 転送先は 127.0.0.1 と書く。localhost だと ::1 につなぎにいき、待受に届かないことがある。
const SERVICES = {
  'localhost-run': {
    name: 'localhost.run',
    command: (port) => ['ssh', ['-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
      '-o', 'ServerAliveInterval=30', '-R', `80:127.0.0.1:${port}`, 'nokey@localhost.run']],
    url: (text) => text.match(/https:\/\/[a-z0-9-]+\.lhr\.life/)?.[0],
    missing: 'ssh が見つかりません。OpenSSH クライアントを入れてください。',
  },
  bore: {
    name: 'bore.pub（暗号化なし）',
    command: (port) => ['bore', ['local', String(port), '--local-host', '127.0.0.1', '--to', 'bore.pub']],
    url: (text) => {
      const found = text.match(/bore\.pub:\d+/)?.[0];
      return found && `http://${found}`;
    },
    missing: 'bore が見つかりません。`cargo install bore-cli` で入れてください。',
  },
  localtunnel: {
    name: 'localtunnel（IP アドレスの入力が必要）',
    command: (port) => ['npx', ['--yes', 'localtunnel', '--port', String(port), '--local-host', '127.0.0.1']],
    url: (text) => text.match(/https:\/\/[a-z0-9-]+\.loca\.lt/)?.[0],
    missing: 'npx が見つかりません。Node.js を入れ直してください。',
    needsIp: true,
  },
};

/** 外部のトンネルのコマンドを 1 つだけ動かす。途中で切れたら onChange で知らせる。 */
function createTunnel({ services = SERVICES, startTimeout = START_TIMEOUT, killAfter = KILL_AFTER } = {}) {
  let serviceType = Object.keys(services)[0];
  let status = 'disconnected';
  let url = null;
  let child = null;
  let onChange = () => {};

  const set = (nextStatus, nextUrl = null) => {
    status = nextStatus;
    url = nextUrl;
    onChange();
  };

  // npx は子を持つので、プロセスグループごと止める。
  const signal = (target, name) => {
    try {
      process.kill(process.platform === 'win32' ? target.pid : -target.pid, name);
    } catch { /* もう終わっている */ }
  };

  function stop() {
    const target = child;
    if (!target) return Promise.resolve();
    return new Promise((resolve) => {
      const force = setTimeout(() => signal(target, 'SIGKILL'), killAfter);
      target.once('close', () => { clearTimeout(force); resolve(); });
      signal(target, 'SIGTERM');
    });
  }

  function start(port) {
    if (child) return Promise.reject(new Error('すでに公開しています'));
    const service = services[serviceType];
    const [command, args] = service.command(port);
    return new Promise((resolve, reject) => {
      const own = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
      child = own;
      let output = '';
      let failure = null;
      set('connecting');
      const timer = setTimeout(() => {
        failure = new Error('公開用の URL を受け取れませんでした。時間をおくか、ほかのサービスを試してください。');
        stop();
      }, startTimeout);
      const read = (chunk) => {
        if (status !== 'connecting') return;
        output = (output + chunk).slice(-8192);
        const found = service.url(output);
        if (!found) return;
        clearTimeout(timer);
        set('connected', found);
        resolve();
      };
      own.stdout.on('data', read);
      own.stderr.on('data', read);
      // PATH に読めないフォルダーがあると、コマンドがないときも EACCES になる（WSL で起きる）。
      own.on('error', (error) => {
        failure = ['ENOENT', 'EACCES'].includes(error.code) ? new Error(service.missing) : error;
      });
      own.on('close', () => {
        clearTimeout(timer);
        child = null;
        set('disconnected');
        // 接続後なら resolve 済みなので、何も起きない
        reject(failure || new Error(`公開を始められませんでした。${output.trim().split('\n').pop().slice(0, 200)}`));
      });
    });
  }

  return {
    start,
    stop,
    setServiceType(type) {
      if (!Object.hasOwn(services, type)) throw new Error('知らない公開サービスです');
      serviceType = type;
    },
    getStatus: () => ({ status, url, serviceType, needsIp: Boolean(services[serviceType].needsIp) }),
    getAvailableServices: () => Object.entries(services).map(([type, { name }]) => ({ type, name })),
    onChange(listener) { onChange = listener; },
  };
}

module.exports = { createTunnel, SERVICES };
