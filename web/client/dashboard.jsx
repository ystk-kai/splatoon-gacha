import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, connect, imageUrl } from './shared.js';
import { FilterPicker, MODES, Results, Segmented, Switch, WeaponDialog, weaponsFor } from './components.jsx';

const PLAYER_COUNTS = [1, 2, 3, 4].map((n) => ({ id: n, label: `${n}人` }));

/** 入力中は手元の値を出し、打ち終わったら保存する。通知で入力が巻き戻らないようにするため。 */
function PlayerName({ index, value, onSave }) {
  const [draft, setDraft] = useState(null);
  const timer = useRef(null);
  const save = (text) => {
    clearTimeout(timer.current);
    if (text !== null) onSave(text);
  };
  return (
    <label className="field">
      <span>{index + 1}人目</span>
      <input type="text" maxLength={20} placeholder={`Player ${index + 1}`} value={draft ?? value}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onSave(text), 400);
        }}
        onBlur={() => { save(draft); setDraft(null); }} />
    </label>
  );
}

function CopyUrl({ label, url, hint }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="copy-url">
      <span><strong>{label}</strong>{hint && <small>{hint}</small>}<code>{url}</code></span>
      <button type="button" className="button is-small" onClick={copy}><span role="status">{copied ? 'コピーしました' : 'コピー'}</span></button>
    </div>
  );
}

function Tunnel({ tunnel, run }) {
  const [busy, setBusy] = useState(false);
  const connected = tunnel.status === 'connected';
  const act = async (action) => {
    setBusy(true);
    await run(() => api(`/api/tunnel/${action}`, {}));
    setBusy(false);
  };
  return (
    <div className="tunnel">
      <h3>インターネットに公開</h3>
      <p className="note">公開されるのは視聴者画面だけです。この操作画面は公開されません。</p>
      <label className="field">
        <span>公開に使うサービス</span>
        <select value={tunnel.serviceType} disabled={connected || busy}
          onChange={(e) => run(() => api('/api/tunnel/service', { serviceType: e.target.value }))}>
          {tunnel.services.map((s) => <option key={s.type} value={s.type}>{s.name}</option>)}
        </select>
      </label>
      {connected && <CopyUrl label="視聴者に渡す URL" url={`${tunnel.url}/viewer`} />}
      {connected && tunnel.needsIp && (
        <p className="note">
          このサービスでは、最初の画面にこの PC のグローバル IP アドレスの入力が求められます。視聴者に知らせると IP アドレスが伝わるため、ほかのサービスを勧めます。
        </p>
      )}
      <button type="button" className="button" disabled={busy} onClick={() => act(connected ? 'stop' : 'start')}>
        {busy ? (connected ? '停止しています…' : '接続しています…') : connected ? '公開をやめる' : '公開する'}
      </button>
    </div>
  );
}

function Dashboard() {
  const [catalog, setCatalog] = useState(null);
  const [state, setState] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState([]);
  const [choosing, setChoosing] = useState(false);

  const run = async (task) => {
    try {
      setMessage('');
      return await task();
    } catch (error) {
      setMessage(error.message);
      return null;
    }
  };

  useEffect(() => {
    let retry;
    const load = () => api('/api/weapons').then(setCatalog, () => { retry = setTimeout(load, 2000); });
    load();
    const socket = connect('dashboard', {
      onStatus: setStatus,
      onMessage: ({ type, data }) => {
        if (type === 'state') setState(data);
        if (type === 'gacha-started') { setMessage(''); setSelected([]); }
        if (type === 'gacha-failed') setMessage(data.message);
      },
    });
    return () => { clearTimeout(retry); socket.close(); };
  }, []);

  if (!catalog || !state) return <p className="loading" role="status">読み込んでいます…</p>;

  const { settings, gacha, clients, tunnel } = state;
  // 押した直後に見た目へ反映する。確定した値は通知で届き、断られたときは読み直して戻す。
  const update = async (patch) => {
    setState((now) => ({
      ...now,
      settings: { ...now.settings, ...patch, filters: { ...now.settings.filters, ...patch.filters } },
    }));
    const saved = await run(() => api('/api/settings', patch));
    if (!saved) await api('/api/state').then(setState, () => {});
  };
  const mode = settings.gachaMode;
  const filter = settings.filters[mode];
  const candidates = weaponsFor(catalog, mode, filter);
  const chosen = settings.selectedWeapons ? candidates.filter((w) => settings.selectedWeapons.includes(w.id)) : candidates;
  const short = chosen.length === 0
    ? '対象のブキがありません。対象のブキを選んでください。'
    : chosen.length < settings.playerCount && !settings.allowDuplicates
      ? `対象は ${chosen.length} 種で、${settings.playerCount} 人分に足りません。対象を増やすか、重複を許可してください。`
      : '';
  const toggle = (i) => setSelected((now) => (now.includes(i) ? now.filter((n) => n !== i) : [...now, i]));

  return (
    <>
      <header className="topbar">
        <h1><img src={imageUrl('splatoon_gacha_logo.png')} alt="Splatoon Gacha" height="56" /></h1>
        <ul className="statuses" role="status">
          <li data-ok={status === 'connected'} data-testid="connection-status">{status === 'connected' ? 'サーバー接続中' : 'サーバーに再接続中…'}</li>
          <li data-ok={clients.overlay > 0}>{clients.overlay > 0 ? 'オーバーレイ接続中' : 'オーバーレイ未接続'}</li>
          <li data-ok={clients.widget > 0}>{clients.widget > 0 ? 'ウィジェット接続中' : 'ウィジェット未接続'}</li>
        </ul>
      </header>

      <main className="layout">
        <section className="stage" aria-labelledby="stage-title">
          <h2 id="stage-title">ガチャ</h2>
          <Results gacha={gacha} selected={selected} onToggle={toggle} count={settings.playerCount} />
          <div className="actions">
            <button type="button" className="button is-primary is-large" data-testid="random-gacha-button"
              disabled={gacha.isSpinning || Boolean(short)} onClick={() => run(() => api('/api/gacha', { source: 'dashboard' }))}>
              {gacha.isSpinning ? <span data-testid="gacha-spinner">ガチャ中…</span> : 'ガチャを回す'}
            </button>
            {gacha.result && (
              <>
                <button type="button" className="button" disabled={gacha.isSpinning || selected.length === 0}
                  onClick={() => run(() => api('/api/gacha', { source: 'dashboard', players: selected }))}>
                  {selected.length ? `選んだ ${selected.length} 人を引き直す` : '引き直す人を選ぶ'}
                </button>
                <button type="button" className="button is-quiet" disabled={gacha.isSpinning} onClick={() => run(() => api('/api/gacha/clear', {}))}>結果を消す</button>
              </>
            )}
          </div>
          <p className="message" role="alert">{message || short}</p>
          {clients.overlay === 0 && settings.overlayEnabled && (
            <p className="note">オーバーレイが OBS に出ていないため、演出なしで結果だけを出します。</p>
          )}
        </section>

        <div className="settings">
          <section aria-labelledby="players-title">
            <h2 id="players-title">プレイヤー</h2>
            <Segmented legend="人数" options={PLAYER_COUNTS} value={settings.playerCount} disabled={gacha.isSpinning} onChange={(playerCount) => { setSelected([]); update({ playerCount }); }} />
            <div className="names">
              {Array.from({ length: settings.playerCount }, (_, i) => (
                <PlayerName key={i} index={i} value={settings.playerNames[i]}
                  onSave={(name) => update({ playerNames: settings.playerNames.map((n, j) => (j === i ? name : n)) })} />
              ))}
            </div>
          </section>

          <section aria-labelledby="pool-title">
            <h2 id="pool-title">抽選の条件</h2>
            <Segmented legend="絞り込み" options={MODES} value={mode} onChange={(gachaMode) => update({ gachaMode })} />
            <FilterPicker catalog={catalog} mode={mode} value={filter} onChange={(id) => update({ filters: { [mode]: id } })} />
            <div className="pool">
              <p><strong>{chosen.length}</strong> 種が対象</p>
              <button type="button" className="button" onClick={() => setChoosing(true)}>対象のブキを選ぶ</button>
            </div>
            <Switch label="同じブキの重複を許可" checked={settings.allowDuplicates} onChange={(allowDuplicates) => update({ allowDuplicates })} />
          </section>

          <section aria-labelledby="display-title">
            <h2 id="display-title">OBS の表示</h2>
            <Switch label="オーバーレイ" hint="回したときの演出と結果" checked={settings.overlayEnabled} onChange={(overlayEnabled) => update({ overlayEnabled })} />
            <Switch label="ウィジェット" hint="いまのブキを出し続ける" checked={settings.widgetEnabled} onChange={(widgetEnabled) => update({ widgetEnabled })} />
            <Switch label="インクの演出を省く" checked={settings.skipAnimation} testId="skip-animation-checkbox" onChange={(skipAnimation) => update({ skipAnimation })} />
            <details>
              <summary>OBS に追加する URL</summary>
              <p className="note">「ソース」に「ブラウザ」を追加し、幅 1920、高さ 1080 で貼り付けます。</p>
              <CopyUrl label="オーバーレイ" url={`${location.origin}/overlay`} />
              <CopyUrl label="ウィジェット" url={`${location.origin}/widget`} />
            </details>
          </section>

          <section aria-labelledby="viewer-title">
            <h2 id="viewer-title">視聴者の参加</h2>
            <Switch label="視聴者もガチャを回せるようにする" hint="対象のブキと人数は、上の設定に従います" checked={settings.viewerEnabled}
              onChange={(viewerEnabled) => update({ viewerEnabled, ...(viewerEnabled && settings.allowedGachaModes.length === 0 ? { allowedGachaModes: ['weapon'] } : {}) })} />
            {settings.viewerEnabled && (
              <>
                <fieldset className="checks">
                  <legend>視聴者が選べる絞り込み</legend>
                  {MODES.map(({ id, label }) => (
                    <label key={id}>
                      <input type="checkbox" checked={settings.allowedGachaModes.includes(id)}
                        onChange={(e) => update({ allowedGachaModes: e.target.checked ? [...settings.allowedGachaModes, id] : settings.allowedGachaModes.filter((m) => m !== id) })} />
                      <span>{label}</span>
                    </label>
                  ))}
                </fieldset>
                {settings.allowedGachaModes.length === 0 && <p className="message">1 つも選んでいないため、視聴者は回せません。</p>}
              </>
            )}
            {(settings.viewerEnabled || tunnel.status === 'connected') && <Tunnel tunnel={tunnel} run={run} />}
          </section>
        </div>
      </main>
      <footer className="page-footer">ブキのデータ: Ver. {catalog.gameVersion}（{catalog.weapons.length} 種）</footer>
      {choosing && (
        <WeaponDialog catalog={catalog} candidates={candidates} selected={settings.selectedWeapons}
          onClose={(selectedWeapons) => { setChoosing(false); update({ selectedWeapons }); }} />
      )}
    </>
  );
}

createRoot(document.getElementById('root')).render(<Dashboard />);
