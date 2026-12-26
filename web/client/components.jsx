import { useEffect, useMemo, useRef, useState } from 'react';
import { imageUrl, weaponImage } from './shared.js';

export const MODES = [
  { id: 'weapon', label: 'すべて' },
  { id: 'sub', label: 'サブ', table: 'subWeapons', key: 'subWeapon', images: 'sub' },
  { id: 'special', label: 'スペシャル', table: 'specialWeapons', key: 'specialWeapon', images: 'special' },
  { id: 'weapon-type', label: 'ブキ種', table: 'types', key: 'type', images: 'weapon-types' },
];
const modeOf = (id) => MODES.find((mode) => mode.id === id);

/** モードと絞り込みに合うブキ。サーバー側の抽選と同じ条件で数えるために使う。 */
export function weaponsFor(catalog, mode, filter, excludedUnlocks) {
  const { key, table } = modeOf(mode);
  const weapons = catalog.weapons.filter((weapon) => !excludedUnlocks.includes(weapon.unlock));
  if (!key) return weapons;
  const entry = catalog[table].find((item) => item.id === filter);
  return weapons.filter((weapon) => weapon[key] === (mode === 'weapon-type' ? filter : entry?.name));
}

export function Segmented({ legend, options, value, onChange, disabled }) {
  return (
    <fieldset className="segmented" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="segmented-row">
        {options.map((option) => (
          <label key={option.id} className="segment">
            <input type="radio" name={legend} checked={value === option.id} disabled={option.disabled} onChange={() => onChange(option.id)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Switch({ label, hint, checked, onChange, disabled, testId }) {
  return (
    <label className="switch">
      <span className="switch-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} data-testid={testId} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function FilterPicker({ catalog, mode, value, onChange, disabled }) {
  const { table, images, label } = modeOf(mode);
  if (!table) return null;
  return (
    <fieldset className="filters" disabled={disabled}>
      <legend>{label}を選ぶ</legend>
      <div className="filter-grid">
        {catalog[table].map((item) => (
          <label key={item.id} className="filter">
            <input type="radio" name={`filter-${mode}`} checked={value === item.id} onChange={() => onChange(item.id)} />
            <img src={imageUrl(`${images}/${item.id}.png`)} alt="" width="32" height="32" />
            <span>{item.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** ブキのサブとスペシャル。 */
export function Kit({ catalog, weapon }) {
  return (
    <span className="kit">
      {MODES.filter(({ id }) => id === 'sub' || id === 'special').map(({ id, table, key, images }) => (
        <span key={id}>
          <img src={imageUrl(`${images}/${catalog[table].find((item) => item.name === weapon[key])?.id}.png`)} alt="" width="20" height="20" loading="lazy" />
          <span>{weapon[key]}</span>
        </span>
      ))}
    </span>
  );
}

/** 視聴者画面の結果。ブキが決まっていない人は出さない。 */
export function Results({ catalog, gacha }) {
  const { isSpinning, drawing, result } = gacha;
  if (!result && !isSpinning) return <p className="empty">まだ引いていません。回すとここに結果が出ます。</p>;
  const slots = Math.max(result?.weapons.length ?? 0, ...drawing.map((i) => i + 1));
  return (
    <ul className="results" data-testid="current-weapon">
      {Array.from({ length: slots }, (_, i) => {
        const weapon = result?.weapons[i];
        if (drawing.includes(i)) return <li key={i} className="result is-spinning"><span className="result-body">抽選中…</span></li>;
        if (!weapon) return null;
        return (
          <li key={i} className="result">
            <span className="result-body">
              <img src={weaponImage(weapon)} alt="" width="88" height="88" />
              <span className="result-text">
                <span className="result-player">{result.playerNames[i]}</span>
                <strong>{weapon.name}</strong>
                <Kit catalog={catalog} weapon={weapon} />
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** 検索のために、全角と半角、ひらがなとカタカナ、大文字と小文字の違いをなくす。 */
const fold = (text) => text.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60)).replace(/\s/g, '');
export function searchWeapons(weapons, query) {
  const needle = fold(query);
  return needle ? weapons.filter((w) => [w.name, w.nameEn, w.subWeapon, w.specialWeapon].some((text) => fold(text).includes(needle))) : weapons;
}

/** 対象ブキの選択。開いている間の変更は、閉じるときにまとめて渡す。 */
export function WeaponDialog({ catalog, candidates, selected, onClose }) {
  const ref = useRef(null);
  const allIds = useMemo(() => catalog.weapons.map((w) => w.id), [catalog]);
  const [ids, setIds] = useState(() => new Set(selected ?? allIds));
  const [query, setQuery] = useState('');
  useEffect(() => ref.current.showModal(), []);

  const needle = query.trim();
  const shown = searchWeapons(candidates, query);
  const change = (targets, on) => {
    const next = new Set(ids);
    for (const { id } of targets) on ? next.add(id) : next.delete(id);
    setIds(next);
  };
  const chosen = candidates.filter((w) => ids.has(w.id)).length;

  return (
    <dialog ref={ref} className="weapon-dialog" aria-labelledby="weapon-dialog-title"
      onClose={() => onClose(ids.size === allIds.length ? null : [...ids])}>
      <header>
        <h2 id="weapon-dialog-title">対象のブキ</h2>
        <p role="status">{candidates.length} 種のうち {chosen} 種を選択中</p>
        <div className="dialog-tools">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="名前・サブ・スペシャルで探す" aria-label="ブキを探す" />
          <button type="button" className="button" onClick={() => change(shown, true)}>{needle ? '検索結果を選ぶ' : 'すべて選ぶ'}</button>
          <button type="button" className="button" onClick={() => change(shown, false)}>{needle ? '検索結果を外す' : 'すべて外す'}</button>
        </div>
      </header>
      <div className="weapon-list">
        {catalog.types.map((type) => {
          const weapons = shown.filter((w) => w.type === type.id);
          if (weapons.length === 0) return null;
          const all = weapons.every((w) => ids.has(w.id));
          return (
            <section key={type.id}>
              <div className="weapon-type-head">
                <h3>{type.name}</h3>
                <button type="button" className="button is-small" onClick={() => change(weapons, !all)}>{all ? 'まとめて外す' : 'まとめて選ぶ'}</button>
              </div>
              <ul>
                {weapons.map((w) => (
                  <li key={w.id}>
                    <label className="weapon-option">
                      <input type="checkbox" checked={ids.has(w.id)} onChange={(e) => change([w], e.target.checked)} />
                      <img src={weaponImage(w)} alt="" width="48" height="48" loading="lazy" />
                      <span><strong>{w.name}</strong><Kit catalog={catalog} weapon={w} /></span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {shown.length === 0 && <p className="empty">「{query}」に合うブキはありません。</p>}
      </div>
      <footer><button type="button" className="button is-primary" onClick={() => ref.current.close()}>この内容にする</button></footer>
    </dialog>
  );
}
