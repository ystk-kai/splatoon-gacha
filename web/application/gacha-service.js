// ガチャの進行をサーバー側で一元管理する。
// ダッシュボード・視聴者画面・外部ツール（OBS の操作アプリなど）は、どれもここに頼むだけにする。
// 進行は idle → spinning → showing → idle。同時に 1 回しか回さない。
// ブキは手でも決められる。まだ決まっていない人は null で、どの画面にも出さない。

const crypto = require('crypto');
const { DrawError, selectPool, draw, typeLimit } = require('../domain/draw');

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
  let current = null; // 画面に出ているブキ { weapons, palette }。全員が null のときは持たない
  let pending = null; // 演出中の抽選
  let timer = null;
  // インクの色の組の番号。どの画面でも同じ人が同じ色になるよう、ここで決めて配る。全員分を引くたびに次へ進む
  let palette = crypto.randomInt(1000);

  const clearTimer = () => {
    clearTimeout(timer);
    timer = null;
  };

  const playerCount = () => Math.min(settings.get().playerCount, MAX_PLAYERS);
  /** いまの人数にそろえた、1 人ずつのブキ。 */
  const heldBy = (weapons = []) => Array.from({ length: playerCount() }, (_, i) => weapons[i] ?? null);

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
    current = { weapons: heldBy(pending.weapons), palette: pending.palette };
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
            : 'ガチャを止めました。ブキは回す前のままです。',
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
   * players は引くプレイヤーの番号（0 始まり）。省略すると、ガチャに参加している人の分を引く。
   */
  function spin(options = {}) {
    if (phase !== 'idle') throw new DrawError('busy', 'ガチャを回している途中です');
    const saved = settings.get();
    const mode = options.mode ?? saved.gachaMode;
    const filter = options.filter ?? saved.filters[mode] ?? null;
    const weaponIds = options.weaponIds === undefined ? saved.selectedWeapons : options.weaponIds;
    const allowDuplicates = options.allowDuplicates ?? saved.allowDuplicates;
    const allowSameType = options.allowSameType ?? saved.allowSameType;

    const before = heldBy(current?.weapons);
    const asked = Array.isArray(options.players);
    let indices;
    if (asked) {
      indices = [...new Set(options.players)].sort((a, b) => a - b);
      const valid = indices.length > 0 && indices.every((i) => Number.isInteger(i) && i >= 0 && i < before.length);
      if (!valid) throw new DrawError('invalid_players', 'ブキを引くプレイヤーの指定が正しくありません');
    } else {
      indices = before.map((_, i) => i).filter((i) => saved.gachaPlayers[i]);
      if (indices.length === 0) throw new DrawError('no_players', 'ガチャに参加する人がいません');
    }
    // 一部の人だけを引く。ほかの人のブキは変えない
    const isReGacha = asked || indices.length < before.length;

    let pool = selectPool(catalog, { mode, filter, weaponIds, excludedUnlocks: saved.excludedUnlocks });
    const kept = before.filter((w, i) => w && !indices.includes(i));
    if (!allowDuplicates) {
      // 引き直さない人のブキは必ず外す。その人たちで上限に達したブキ種と、いま持っているブキは、足りるときだけ外す。
      const own = indices.map((i) => before[i]);
      const prefer = (test) => {
        const narrowed = pool.filter(test);
        if (narrowed.length >= indices.length) pool = narrowed;
      };
      pool = pool.filter((w) => !kept.includes(w));
      prefer((w) => kept.filter((other) => other.type === w.type).length < typeLimit(allowSameType));
      prefer((w) => !own.includes(w));
    }
    const drawn = draw(pool, indices.length, { allowDuplicates, allowSameType, others: kept, randomInt });

    const weapons = [...before];
    indices.forEach((playerIndex, i) => {
      weapons[playerIndex] = drawn[i];
    });
    const gachaId = crypto.randomUUID();
    // ブキが変わらない人がいるときと引き直しでは、出ている色を変えない
    const keepsColor = current && (asked || before.some((w, i) => w && !indices.includes(i)));
    const colors = keepsColor ? current.palette : ++palette;
    pending = { gachaId, indices, weapons, isReGacha, palette: colors };
    phase = 'spinning';
    broadcast({
      type: 'gacha-started',
      data: { gachaId, source: options.source || 'unknown', isReGacha, selectedPlayerIndices: isReGacha ? indices : [], palette: colors },
    });
    timer = setTimeout(reveal, spinMs);
    return { gachaId, weapons: drawn, players: indices };
  }

  /** 1 人分のブキを手で決める。weapon は ID で、null なら外す。演出はせず、すぐに出す。 */
  function assign(player, weaponId) {
    if (phase !== 'idle') throw new DrawError('busy', 'ガチャを回している途中です');
    const weapons = heldBy(current?.weapons);
    if (!Number.isInteger(player) || player < 0 || player >= weapons.length) {
      throw new DrawError('invalid_players', 'ブキを決めるプレイヤーの指定が正しくありません');
    }
    const weapon = weaponId === null ? null : catalog.weapons.find((w) => w.id === weaponId);
    if (weapon === undefined) throw new DrawError('invalid_weapon', `不明なブキです: ${weaponId}`);
    weapons[player] = weapon;
    show(weapons);
  }

  /**
   * 1 人を抜き、後ろの人を前へ詰める。名前・ブキ・参加の設定は、その人についたまま動く。
   * 抜けた人は残った人のすぐ後ろに置くので、人数を戻すと同じ名前で戻る。
   */
  function removePlayer(player) {
    if (phase !== 'idle') throw new DrawError('busy', 'ガチャを回している途中です');
    const count = playerCount();
    if (!Number.isInteger(player) || player < 0 || player >= count) {
      throw new DrawError('invalid_players', '外すプレイヤーの指定が正しくありません');
    }
    if (count === 1) throw new DrawError('last_player', '最後の 1 人は外せません');
    const { playerNames, gachaPlayers } = settings.get();
    const leave = (list) => {
      const next = [...list];
      next.splice(count - 1, 0, ...next.splice(player, 1));
      return next;
    };
    if (current) current = { ...current, weapons: heldBy(current.weapons).filter((_, i) => i !== player) };
    return { playerCount: count - 1, playerNames: leave(playerNames), gachaPlayers: leave(gachaPlayers) };
  }

  function show(weapons) {
    if (weapons.every((weapon) => weapon === null)) return clear();
    current = { weapons, palette: current?.palette ?? ++palette };
    broadcast(resultMessage());
  }

  /** 回している途中のガチャを取り消す。ブキは回す前のまま残す。回していなければ何もしない。 */
  function stop() {
    const stopped = pending !== null;
    fail('stopped');
    return stopped;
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
    assign,
    removePlayer,
    complete,
    stop,
    clear,
    /** オーバーレイが演出中に切れたら、結果は残したまま終える。 */
    overlayGone() {
      if (phase === 'showing') complete(pending.gachaId);
    },
    /** 名前や人数を変えたとき、出ている結果の表示も合わせる。 */
    refresh() {
      if (current && phase === 'idle') show(heldBy(current.weapons));
    },
    getState() {
      return {
        phase,
        isSpinning: phase !== 'idle',
        drawing: pending ? pending.indices : [],
        // 出ているインクの色の組。画面のカードを OBS と同じ色にする
        palette: pending?.palette ?? current?.palette ?? palette + 1,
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
