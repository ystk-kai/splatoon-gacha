// ダッシュボードの、プレイヤー 1 人分のカードと、手で決めるときのブキの一覧。

import { useEffect, useRef, useState } from 'react';
import { Kit, searchWeapons } from './components.jsx';
import { playerInk } from './overlay/palette.js';
import { imageUrl, inkMask, weaponImage } from './shared.js';

const RECENT_KEY = 'recent-weapons';
const RECENT_MAX = 8;
const readRecent = () => {
  try {
    const ids = JSON.parse(localStorage.getItem(RECENT_KEY));
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
};
const saveRecent = (id) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((other) => other !== id)].slice(0, RECENT_MAX)));
  } catch {
    // 保存できない画面では、最近選んだブキを出さないだけにする
  }
};

/** 入力中は手元の値を出し、打ち終わったら保存する。通知で入力が巻き戻らないようにするため。 */
function PlayerName({ index, value, onSave }) {
  const [draft, setDraft] = useState(null);
  const timer = useRef(null);
  return (
    <input type="text" className="player-name" maxLength={20} placeholder={`Player ${index + 1}`} aria-label={`${index + 1}人目の名前`} value={draft ?? value}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => onSave(text), 400);
      }}
      onBlur={() => {
        clearTimeout(timer.current);
        if (draft !== null) onSave(draft);
        setDraft(null);
      }} />
  );
}

/** インクの色と形は、OBS のウィジェットと同じにする。 */
function Splat({ index, palette }) {
  const ref = useRef(null);
  useEffect(() => inkMask(ref.current, index), [index]);
  return <span ref={ref} className="player-splat" style={{ background: playerInk(palette, index).base }} />;
}

export function PlayerCard({ catalog, index, name, weapon, palette, joins, busy, drawing, canDraw, onName, onJoin, onChoose, onDraw, onRemove, onLeave }) {
  const who = name.trim() || `Player ${index + 1}`;
  return (
    <li className="player-card" data-testid="player-card" aria-label={who}>
      {onLeave && (
        <button type="button" className="player-leave" disabled={busy} onClick={onLeave} aria-label={`${who} をメンバーから外す`} title="この人をメンバーから外す">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      )}
      <button type="button" className="player-art" data-empty={!weapon || drawing} disabled={busy} onClick={onChoose} aria-label={`${who} のブキを選ぶ`}>
        <Splat index={index} palette={palette} />
        {weapon && !drawing && <img src={weaponImage(weapon)} alt="" width="104" height="104" />}
      </button>
      <div className="player-body">
        <PlayerName index={index} value={name} onSave={onName} />
        <p className="player-weapon">
          {drawing ? '抽選中…' : weapon ? <><strong>{weapon.name}</strong><Kit catalog={catalog} weapon={weapon} /></> : 'ブキは決まっていません'}
        </p>
      </div>
      <div className="player-actions">
        <button type="button" className="button is-small" disabled={busy} onClick={onChoose}>{weapon ? 'ブキを変える' : 'ブキを選ぶ'}</button>
        <button type="button" className="button is-small" disabled={busy || !canDraw} onClick={onDraw}>{weapon ? '引き直す' : '1人だけ引く'}</button>
        {weapon && <button type="button" className="button is-small is-quiet" disabled={busy} onClick={onRemove} aria-label="ブキを外す" title="ブキを外す">外す</button>}
        <label className="player-join">
          <input type="checkbox" checked={joins} onChange={(e) => onJoin(e.target.checked)} />
          <span>ガチャに参加</span>
        </label>
      </div>
    </li>
  );
}

/** 1 回押すと決まる一覧。Enter では、いちばん上のブキに決める。 */
export function WeaponPicker({ catalog, who, current, onPick, onClose }) {
  const ref = useRef(null);
  const [query, setQuery] = useState('');
  const [type, setType] = useState(null);
  const [recent] = useState(readRecent);
  useEffect(() => ref.current.showModal(), []);

  const shown = searchWeapons(type ? catalog.weapons.filter((w) => w.type === type) : catalog.weapons, query);
  const recentWeapons = type || query.trim() ? [] : recent.map((id) => catalog.weapons.find((w) => w.id === id)).filter(Boolean);
  const pick = (weapon) => {
    saveRecent(weapon.id);
    onPick(weapon.id);
    ref.current.close();
  };
  const list = (weapons) => (
    <ul className="pick-grid">
      {weapons.map((w) => (
        <li key={w.id}>
          <button type="button" className="pick" aria-current={w.id === current?.id || undefined} onClick={() => pick(w)}>
            <img src={weaponImage(w)} alt="" width="64" height="64" loading="lazy" />
            <span>{w.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <dialog ref={ref} className="weapon-dialog" aria-labelledby="picker-title" onClose={onClose}>
      <header>
        <div className="picker-head">
          <h2 id="picker-title">{who} のブキ</h2>
          <button type="button" className="button is-small" onClick={() => ref.current.close()}>閉じる</button>
        </div>
        <input type="search" autoFocus value={query} placeholder="名前・サブ・スペシャルで探す" aria-label="ブキを探す" onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // 変換の確定の Enter では決めない
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && query.trim() && shown.length) pick(shown[0]);
          }} />
        <div className="picker-types" role="group" aria-label="ブキ種">
          <button type="button" aria-pressed={type === null} onClick={() => setType(null)}>すべて</button>
          {catalog.types.map((t) => (
            <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(type === t.id ? null : t.id)}>
              <img src={imageUrl(`weapon-types/${t.id}.png`)} alt="" width="24" height="24" />{t.name}
            </button>
          ))}
        </div>
      </header>
      <div className="weapon-list">
        {recentWeapons.length > 0 && <section><h3>最近選んだブキ</h3>{list(recentWeapons)}</section>}
        {catalog.types.map((t) => {
          const weapons = shown.filter((w) => w.type === t.id);
          return weapons.length > 0 && <section key={t.id}><h3>{t.name}</h3>{list(weapons)}</section>;
        })}
        {shown.length === 0 && <p className="empty">「{query}」に合うブキはありません。</p>}
      </div>
    </dialog>
  );
}
