// 操作用の待受を、同じ PC の画面と道具だけに限るための確認。
// Host を見るのは DNS リバインディング対策、Origin を見るのは他のサイトから操作されるのを防ぐため。

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

function hostnameOf(value) {
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
}

function createGuard(extraHosts = []) {
  const allowed = new Set([...LOOPBACK, ...extraHosts]);
  return (request) => {
    const { host, origin } = request.headers;
    if (!host || !allowed.has(hostnameOf(host))) return 'この Host からは利用できません';
    if (origin !== undefined) {
      // 同じ PC の別のポートで動く Web ページも別の相手として扱う。
      let originHost = null;
      try {
        originHost = new URL(origin).host;
      } catch {
        // "null" など URL でない Origin は拒否する
      }
      if (originHost !== host) return 'この Origin からは利用できません';
    }
    return null;
  };
}

/** 公開用の待受。Host はトンネルごとに変わるため、Origin が Host と一致することだけを見る。 */
function publicGuard(request) {
  const { host, origin } = request.headers;
  if (origin === undefined) return null;
  try {
    // トンネルが Host を書き換える場合があるため、転送元の Host も見る。
    const forwarded = String(request.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const originHost = new URL(origin).host;
    return originHost === host || originHost === forwarded ? null : 'この Origin からは利用できません';
  } catch {
    return 'この Origin からは利用できません';
  }
}

module.exports = { createGuard, publicGuard };
