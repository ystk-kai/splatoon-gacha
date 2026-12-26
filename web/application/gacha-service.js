// ガチャの進行をサーバー側で一元管理する。
// ダッシュボード・視聴者画面・外部ツール（OBS の操作アプリなど）は、どれもここに頼むだけにする。
// 進行は idle → spinning → showing → idle。同時に 1 回しか回さない。

const crypto = require('crypto');
const { DrawError, selectPool, draw } = require('../domain/draw');

const MAX_PLAYERS = 4;

function createGachaService({
  catalog,
  settings,
  broadcast,
  hasOverlay,
  spinMs = 2000,
  overlayTimeoutMs = 20000,
  randomInt,
}) {
  let phase = 'idle';
  let current = null; // 画面に出ている結果 { weapons, palette }
  let pending = null; // 演出中の抽選
  let timer = null;
  // インクの色の組の番号。どの画面でも同じ人が同じ色になるよう、ここで決めて配る。全員分を引くたびに次へ進む
  let palette = crypto.randomInt(1000);

  const clearTimer = () => {
    clearTimeout(timer);
    timer = null;
  };

  const displayNames = (count) => {
    const names = settings.get().playerNames;
    return Array.from({ length: count }, (_, i) => (names[i] || '').trim() || `Player ${i + 1}`);
  };

  const resultMessage = (gachaId = null) => ({
    type: 'widget-update',
    data: {
      result: { weapons: current.weapons, count: current.weapons.length },
      playerNames: displayNames(current.weapons.length),
      gachaId,
      palette: current.palette,
    },
  });

  function complete(gachaId) {
    if (!pending || pending.gachaId !== gachaId) return false;
    clearTimer();
    current = { weapons: pending.weapons, palette: pending.palette };
    pending = null;
    phase = 'idle';
    broadcast({ type: 'gacha-completed', data: { gachaId } });
    broadcast(resultMessage(gachaId));
    return true;
  }

  function fail(reason) {
    if (!pending) return;
    clearTimer();
    pending = null;
    phase = 'idle';
    broadcast({
      type: 'gacha-failed',
      data: {
        reason,
        message:
          reason === 'timeout'
            ? 'オーバーレイの演出が終わりませんでした。OBS のブラウザソースを確認して、もう一度回してください。'
            : 'ガチャを中断しました。',
      },
    });
  }

  function reveal() {
    phase = 'showing';
    const { gachaId, indices, weapons, isReGacha, palette: colors } = pending;
    const names = displayNames(weapons.length);
    // 演出の相手がいないのに待つと、操作画面が時間切れまで固まる。
    if (!hasOverlay()) {
      complete(gachaId);
      return;
    }
    timer = setTimeout(() => fail('timeout'), overlayTimeoutMs);
    broadcast({
      type: 'gacha-result',
      data: {
        gachaId,
        isReGacha,
        result: { weapons: indices.map((i) => weapons[i]), count: indices.length },
        playerNames: indices.map((i) => names[i]),
        players: indices,
        palette: colors,
        overlayConfig: { skipAnimation: settings.get().skipAnimation },
      },
    });
  }

  /**
   * ガチャを回す。条件を省略した項目は保存済みの設定を使うので、外部からは引数なしで呼べる。
   * players は引き直すプレイヤーの番号（0 始まり）。省略すると全員分を引く。
   */
  function spin(options = {}) {
    if (phase !== 'idle') throw new DrawError('busy', 'ガチャを回している途中です');
    const saved = settings.get();
    const mode = options.mode ?? saved.gachaMode;
    const filter = options.filter ?? saved.filters[mode] ?? null;
    const weaponIds = options.weaponIds === undefined ? saved.selectedWeapons : options.weaponIds;
    const allowDuplicates = options.allowDuplicates ?? saved.allowDuplicates;

    const isReGacha = Array.isArray(options.players);
    let indices;
    if (isReGacha) {
      if (!current) throw new DrawError('nothing_to_redraw', '引き直す結果がまだありません');
      indices = [...new Set(options.players)].sort((a, b) => a - b);
      const valid = indices.length > 0 && indices.every((i) => Number.isInteger(i) && i >= 0 && i < current.weapons.length);
      if (!valid) throw new DrawError('invalid_players', '引き直すプレイヤーの指定が正しくありません');
    } else {
      indices = Array.from({ length: Math.min(saved.playerCount, MAX_PLAYERS) }, (_, i) => i);
    }

    let pool = selectPool(catalog, { mode, filter, weaponIds });
    if (isReGacha && !allowDuplicates) {
      // 引き直さない人が持っている武器と、いま持っている武器は外す。足りないときだけ自分の武器を戻す。
      const kept = new Set(current.weapons.filter((_, i) => !indices.includes(i)).map((w) => w.id));
      const own = new Set(indices.map((i) => current.weapons[i].id));
      const withoutKept = pool.filter((w) => !kept.has(w.id));
      const fresh = withoutKept.filter((w) => !own.has(w.id));
      pool = fresh.length >= indices.length ? fresh : withoutKept;
    }
    const drawn = draw(pool, indices.length, { allowDuplicates, randomInt });

    const weapons = isReGacha ? [...current.weapons] : [];
    indices.forEach((playerIndex, i) => {
      weapons[playerIndex] = drawn[i];
    });
    const gachaId = crypto.randomUUID();
    // 引き直しでは、出ている結果の色を変えない
    const colors = isReGacha ? current.palette : ++palette;
    pending = { gachaId, indices, weapons, isReGacha, palette: colors };
    phase = 'spinning';
    broadcast({
      type: 'gacha-started',
      data: { gachaId, source: options.source || 'unknown', isReGacha, selectedPlayerIndices: isReGacha ? indices : [], palette: colors },
    });
    timer = setTimeout(reveal, spinMs);
    return { gachaId, weapons: drawn, players: indices };
  }

  function clear() {
    clearTimer();
    pending = null;
    current = null;
    phase = 'idle';
    broadcast({ type: 'gacha-state-reset', data: {} });
  }

  return {
    spin,
    complete,
    clear,
    /** オーバーレイが演出中に切れたら、結果は残したまま終える。 */
    overlayGone() {
      if (phase === 'showing') complete(pending.gachaId);
    },
    /** 名前や人数を変えたとき、出ている結果の表示も合わせる。 */
    refresh() {
      if (current && phase === 'idle') {
        current = { ...current, weapons: current.weapons.slice(0, settings.get().playerCount) };
        broadcast(resultMessage());
      }
    },
    getState() {
      return {
        phase,
        isSpinning: phase !== 'idle',
        redrawing: pending?.isReGacha ? pending.indices : [],
        result: current
          ? { weapons: current.weapons, count: current.weapons.length, playerNames: displayNames(current.weapons.length) }
          : null,
      };
    },
    getResultMessage: () => (current ? resultMessage() : null),
    dispose: clearTimer,
  };
}

module.exports = { createGachaService, MAX_PLAYERS };
