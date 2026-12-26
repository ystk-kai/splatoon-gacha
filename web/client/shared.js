const { imageBase = '', build } = document.documentElement.dataset;

export const imageUrl = (path) => `${imageBase}/images/${path}`;
export const weaponImage = (weapon) => imageUrl(`weapons/${weapon.id}.png`);

/** 通知を受け取る。切れたら間隔を延ばしながらつなぎ直す。 */
export function connect(role, { onMessage, onStatus = () => {} }) {
  let socket;
  let timer;
  let attempt = 0;
  let stopped = false;

  const open = () => {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${scheme}//${location.host}/ws?role=${role}`);
    socket.onopen = () => {
      attempt = 0;
      onStatus('connected');
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      // OBS は同じページを開き続ける。サーバーが新しい版になったら、画面も新しくする
      if (message.type === 'display' && message.data.build !== build) location.reload();
      else onMessage(message);
    };
    socket.onclose = () => {
      if (stopped) return;
      onStatus('reconnecting');
      timer = setTimeout(open, Math.min(500 * 2 ** attempt++, 5000));
    };
  };
  open();

  return {
    send(message) {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    close() {
      stopped = true;
      clearTimeout(timer);
      socket.close();
    },
  };
}

export async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('サーバーにつながりません。アプリが起動しているか確認してください。');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `サーバーが要求を受け付けませんでした（${response.status}）`);
  return data;
}

export function element(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export function weaponIcon(weapon) {
  const image = element('img');
  image.src = weaponImage(weapon);
  image.alt = '';
  return image;
}

/** node をインクの染みの形に切り抜く。隣り合うものは違う形にする。 */
export function inkMask(node, index) {
  const mask = `url("${imageUrl(`ink_${String((index * 5) % 12 + 1).padStart(3, '0')}.svg`)}")`;
  node.style.webkitMaskImage = mask;
  node.style.maskImage = mask;
}
