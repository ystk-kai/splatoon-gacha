// 絵コンテ。演出の時間はここだけで決める（単位はミリ秒）。
//
//   抽選開始  0     四隅のインクが中央へ流れ込み、玉になる
//             600   玉が次々とブキの影に化ける。だんだん速く。画面の縁からもインクがにじみ寄る
//             1540  最後の影のまま、震えて張りつめる。結果が来るまでこの状態で待つ
//   結果      0     玉が縮んで息を止める
//             240   破裂。画面をインクが覆い、膜が裂けて各プレイヤーのインク溜まりに戻る
//             lock  影が決まる → pop 膜が破れてブキが飛び出す → 名前 → サブとスペシャル（1 人ずつ）
//             hold  全員分を読める静止
//             exit  全部が中央へ吸い込まれ、弾けて消える

export const CHARGE = {
  gather: 480, // 最初のインクが中央に届く
  firstShape: 600,
  // 影が変わる間隔。だんだん速くし、最後の影で「決まりそうで決まらない」間をあける（以後は最後の値を繰り返す）。
  // 光過敏への配慮: 最後の影は結果の 0.4 秒以上前に決める。遅らせると、縮む・破裂・裂けるの明暗と同じ 1 秒に重なる
  shapeSteps: [265, 240, 220, 215, 700],
  spinFrom: 1.9, // 渦の速さ（1 秒に回る角度）。速すぎると、色の入れ替わりが点滅になる
  spinTo: 2.6,
  rim: 780, // 画面の縁からも、インクがにじみ始める
  tense: 1500,
  full: 2000, // サーバーが結果を送るまでの時間。ここから先は張りつめたまま待つ
  giveUp: 4200, // 結果が来ないとき、諦めて片付ける
  fizzle: 650,
};

export const BURST = {
  squeeze: 240, // 縮んで息を止める
  cover: 230, // 画面を覆い切る
  tear: 210, // 膜が裂け始める（破裂から）
  pool: 640, // インク溜まりに戻り終える（破裂から）
  tag: 560, // 名札が付く（破裂から）
  tagStagger: 55,
};

export const TURN = {
  first: 780, // 破裂から、1 人目の影が動き出すまで
  fake: 175, // 別のブキに化けて見せる時間
  fakes: 2,
  lastFakes: 3, // 最後の 1 人は、もう一度じらす
  aloneFakes: 1,
  lock: 250, // 影が決まってから飛び出すまで
  lastLock: 340,
  plainLock: 120, // インクを描けない環境では、影を見せずにすぐ出す
  next: 330, // 飛び出してから、次の人の番になるまで
  name: 130, // 飛び出してから、名前が落ちてくるまで
  nameFall: 170,
  kit: 390,
  kitSlide: 260,
};

const HOLD = 3700; // 最後のサブとスペシャルが出てから、退場まで
export const EXIT = { lift: 150, pull: 430, stagger: 45, pop: 330 };
const STILL = 4000; // 演出なしのときの表示時間。1 人ごとに下の時間を足す
const STILL_PER_PLAYER = 400;

/**
 * 結果が届いてからの予定。どの時刻も、結果が届いた瞬間を 0 とする。
 * inked が偽なら（インクを描けない環境）、見えない破裂や影を待たずに 1 人ずつ出す。
 */
export function planReveal(count, inked = true) {
  const burst = inked ? BURST.squeeze : 0;
  const alone = count === 1;
  const turns = [];
  let start = inked ? burst + TURN.first : 0;
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const fakes = !inked ? 0 : alone ? TURN.aloneFakes : last ? TURN.lastFakes : TURN.fakes;
    const lock = start + fakes * TURN.fake;
    const pop = lock + (!inked ? TURN.plainLock : last ? TURN.lastLock : TURN.lock);
    const tag = inked ? burst + BURST.tag + i * BURST.tagStagger : pop;
    turns.push({ start, fakes, lock, pop, tag, name: pop + TURN.name, kit: pop + TURN.kit });
    start = pop + TURN.next;
  }
  const read = turns[count - 1].kit + TURN.kitSlide; // 全員分が読めるようになる
  const exit = read + HOLD;
  const gone = exit + EXIT.lift + EXIT.pull + (count - 1) * EXIT.stagger;
  return { burst, turns, read, exit, gone, end: gone + EXIT.pop };
}

export const stillDuration = (count) => STILL + count * STILL_PER_PLAYER;
