// v16: 過去問の結果の記録(js/freq.js の pastExams・pastTheme・logKakomon・unlogKakomon・kakomonRecent と成績の kk)。Node
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, run, RAW } = require('../lib/harness.js');
const { load, setKey, getKey } = require('../lib/node.js');

const run1 = (ctx, rel) => vm.runInContext(fs.readFileSync(path.join(RAW, rel), 'utf8').replace(/^\uFEFF/, ''), ctx, { filename: rel });

function setup() {
  const env = load({ today: '2026-12-22' });
  run1(env.ctx, 'js/freq.js');
  return { env, ctx: env.ctx, F: env.ctx.Freq };
}

test('記録できる回と、問ごとの主な論点(data/frequency.js の past)', (t) => {
  const { ctx, F } = setup();
  const exams = F.pastExams();
  t.ok(exams.length === ctx.APP_DATA.frequency.exams.length && exams[0].id === ctx.APP_DATA.frequency.exams[0].id, '回は新しい順・データの回すべて', exams.map((e) => e.id));
  exams.forEach((e) => t.eq(ctx.APP_DATA.frequency.past[e.id].length, 50, `${e.id} は50問`));
  const th = F.pastTheme(exams[0].id, 1);
  t.ok(th && typeof th.id === 'string' && th.id === ctx.APP_DATA.frequency.past[exams[0].id][0], '問1の論点', th && th.id);
  t.ok(F.pastTheme(exams[0].id, 0) === null && F.pastTheme(exams[0].id, 51) === null && F.pastTheme('X', 1) === null && F.pastTheme(exams[0].id, '1') === null, '範囲外・知らない回・文字列の番号は null');
});

test('記録する・最後の結果で上書き・回数を数える・消す・新しい順', (t) => {
  const { env, ctx, F } = setup();
  const ex = F.pastExams()[2].id;
  const th = F.pastTheme(ex, 27);
  const before = F.mastery(th.id);
  const r = F.logKakomon(ex, 27, false);
  t.ok(r && r.key === `${ex}#27` && r.theme.id === th.id, '記録した問と論点', r && r.key);
  let m = F.mastery(th.id);
  t.ok(m.kk.answered === before.kk.answered + 1 && m.kk.correct === before.kk.correct && m.answered === before.answered + 1, '成績の kk と answered に入る', m);
  F.logKakomon(ex, 27, true);
  m = F.mastery(th.id);
  t.ok(m.kk.answered === before.kk.answered + 1 && m.kk.correct === before.kk.correct + 1, '同じ問は最後の結果で上書き(数は増えない)', m.kk);
  t.eq(getKey(ctx, 'kakomonLog')[`${ex}#27`].c + getKey(ctx, 'kakomonLog')[`${ex}#27`].w, 2, '正解・不正解の回数は数える');
  env.clock.advance(1000);
  F.logKakomon(ex, 28, false);
  const recent = F.kakomonRecent(5);
  t.ok(recent.length === 2 && recent[0].no === 28, '新しい順', recent.map((x) => x.key));
  t.ok(F.unlogKakomon(`${ex}#27`) && F.mastery(th.id).kk.answered === before.kk.answered, '消すと成績からも外れる');
  t.ok(F.logKakomon('X', 1, true) === null && F.logKakomon(ex, 0, true) === null && F.logKakomon(ex, 51, true) === null && F.logKakomon(ex, 3, 'yes') === null, '記録できない値は null');
  setKey(ctx, 'kakomonLog', { 'R5#99': { ok: true }, bad: 1, 'R5#3': { ok: 'x' } });
  t.eq(F.kakomonRecent().length, 0, '壊れた記録は読まない');
});

run();
