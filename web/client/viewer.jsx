import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, connect, imageUrl } from './shared.js';
import { FilterPicker, MODES, Results, Segmented } from './components.jsx';

function Viewer() {
  const [catalog, setCatalog] = useState(null);
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(false);
  const [choice, setChoice] = useState('weapon');
  const [filters, setFilters] = useState({ sub: 'splat_bomb', special: 'trizooka', 'weapon-type': 'shooter' });
  const [message, setMessage] = useState('');

  useEffect(() => {
    let retry;
    const load = () => api('/api/weapons').then(setCatalog, () => { retry = setTimeout(load, 2000); });
    load();
    const socket = connect('viewer', {
      onStatus: (status) => setConnected(status === 'connected'),
      onMessage: ({ type, data }) => {
        if (type === 'viewer-state') setState(data);
        if (type === 'gacha-started') setMessage('');
        if (type === 'gacha-failed') setMessage(data.reason === 'stopped' ? '配信者がガチャを止めました。' : 'うまく回せませんでした。もう一度試してください。');
      },
    });
    return () => { clearTimeout(retry); socket.close(); };
  }, []);

  const logo = <h1><img src={imageUrl('splatoon_gacha_logo.png')} alt="Splatoon Gacha" height="96" /></h1>;
  if (!catalog || !state) return <main className="viewer">{logo}<p className="loading" role="status">読み込んでいます…</p></main>;
  if (!state.enabled || state.allowedGachaModes.length === 0) {
    return <main className="viewer">{logo}<h2>いまは受付していません</h2><p>配信者が受付を始めると、この画面がそのまま切り替わります。</p></main>;
  }

  const { gacha, allowedGachaModes } = state;
  const mode = allowedGachaModes.includes(choice) ? choice : allowedGachaModes[0];
  const spin = async () => {
    try {
      setMessage('');
      await api('/api/viewer/gacha', { mode, filter: filters[mode] });
    } catch (error) {
      setMessage(error.message);
    }
  };

  return (
    <main className="viewer">
      {logo}
      {!connected && <p className="message" role="status">再接続しています…</p>}
      <Results catalog={catalog} gacha={gacha} />
      {allowedGachaModes.length > 1 && (
        <Segmented legend="絞り込み" options={MODES.filter((m) => allowedGachaModes.includes(m.id))} value={mode} onChange={setChoice} />
      )}
      <FilterPicker catalog={catalog} mode={mode} value={filters[mode]} onChange={(id) => setFilters({ ...filters, [mode]: id })} />
      <div className="viewer-action">
        <button type="button" className="button is-primary is-large" disabled={gacha.isSpinning || !connected || state.drawCount === 0} onClick={spin}>
          {gacha.isSpinning ? 'ガチャ中…' : `${state.drawCount} 人分のガチャを回す`}
        </button>
        <p className="message" role="alert">{message}</p>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Viewer />);
