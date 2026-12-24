// v15: 復習がたまりすぎないように(js/srs.js・js/stats.js)と、月ごとの範囲(js/freq.js の month*・js/recommend.js)。Node
// - v16.1: 間隔は最短2週間・最長半年(「普通」「難しい」「簡単」・「もう一度」の再開・4択・○×の間違い(softLapse)・今ある予定の付け替え)
// - 1日の復習の上限(並び・今日評価した分・「もう一度」で戻ったカード)/ 復習が多い日は新しい用語を出さない / 新しい用語の標準は5語
// - 月ごとの範囲: オフなら何もしない・今月の範囲のテーマ・まとめたテーマ 'month'・新しい用語の候補・今日のメニュー
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, run, RAW } = require('../lib/harness.js');
const { load, setKey, getKey, setToday } = require('../lib/node.js');

const T = '2027-01-12';
const run1 = (ctx, rel) => vm.runInContext(fs.readFileSync(path.join(RAW, rel), 'utf8').replace(/^\uFEFF/, ''), ctx, { filename: rel });
const card = (o) => Object.assign({ ease: 2.5, interval: 3, reps: 2, dueDate: T, lastGrade: 3 }, o);

function setup(opts) {
  const env = load(Object.assign({ today: T }, opts || {}));
  return { env, ctx: env.ctx, S: env.ctx.Srs };
}

test('v16.1: 「普通」は 2週間 → 1か月 → 間隔 × 覚えやすさ、最長180日。「難しい」も2週間以上・「簡単」は初回3週間', (t) => {
  const { S } = setup();
  let c = S.nextCard(null, 3);
  const seen = [c.interval];
  for (let i = 0; i < 5; i++) { c = S.nextCard(c, 3); seen.push(c.interval); }
  t.eq(seen, [14, 30, 75, 180, 180, 180], '2週間 → 1か月 → 75日 → 半年(上限)');
  t.ok(seen.every((d) => d >= S.MIN_INTERVAL && d <= S.MAX_INTERVAL) && S.MIN_INTERVAL === 14 && S.MAX_INTERVAL === 180, '14日〜180日', seen);
  let h = S.nextCard(null, 2);
  const hard = [h.interval];
  for (let i = 0; i < 3; i++) { h = S.nextCard(h, 2); hard.push(h.interval); }
  t.eq(hard, [14, 17, 20, 24], '難しい: 2週間から少しずつ(1.2倍・少なくとも1日)');
  t.eq(S.nextCard(card({ interval: 100 }), 2).interval, 120, '長い間隔は1.2倍');
  t.eq(S.nextCard(card({ interval: 170 }), 2).interval, 180, '難しいも半年まで');
  const e = S.nextCard(null, 4);
  t.eq(e.interval, 21, 'はじめての「簡単」は3週間');
  const e2 = S.nextCard(e, 4);
  t.ok(e2.interval > S.nextCard(e, 3).interval && e2.interval <= 180, '簡単は普通より長い(半年まで)', e2);
  t.eq(S.nextCard(card({ interval: 3000, reps: 9 }), 3).interval, 180, '壊れた大きな間隔も半年まで');
  t.eq(S.preview(null), { 1: 0, 2: 14, 3: 14, 4: 21 }, 'ボタンに出す日数(未学習)');
});

test('長く覚えていたカードの「もう一度」は、今日もう一度出し、覚え直したあとは元の間隔の2割(ただし2週間以上)から再開する', (t) => {
  const { S } = setup();
  const again = S.nextCard(card({ interval: 30, reps: 5 }), 1);
  t.ok(again.interval === 0 && again.reps === 0 && again.relearn === 14 && again.dueDate === T, 'もう一度: 今日・再開は 30日の2割(6日)ではなく2週間', again);
  const good = S.nextCard(again, 3);
  t.ok(good.interval === 14 && good.reps === 2 && good.relearn === undefined, '普通: 2週間後', good);
  const next = S.nextCard(good, 3);
  t.ok(next.interval >= 30, 'その次は間隔 × 覚えやすさ(1か月以上)', next);
  const easy = S.nextCard(again, 4);
  t.ok(easy.interval > 14 && easy.relearn === undefined, '簡単は普通より長い', easy);
  const twice = S.nextCard(again, 1);
  t.eq(twice.relearn, 14, '覚え直し中にもう一度押しても再開の間隔は変わらない');
  const longer = S.nextCard(card({ interval: 150, reps: 6 }), 1);
  t.eq(longer.relearn, 30, '150日のカードは2割の30日から');
  const young = S.nextCard(card({ interval: 3 }), 1);
  t.ok(young.relearn === undefined && S.nextCard(young, 3).interval === 14, '間隔5日未満のカードは最初の2週間から', young);
  const broken = S.nextCard(card({ interval: 0, reps: 0, relearn: 'x' }), 3);
  t.ok(broken.interval === 14 && broken.relearn === undefined, '壊れた再開の値は使わない', broken);
});

test('4択・○×の間違い(softLapse): 覚えはじめは今日の「もう一度」、覚えた用語は間隔を半分(2週間以上)にして期限を早める', (t) => {
  const { ctx, S } = setup();
  const terms = ctx.AppIndex.allTerms.filter((x) => x.worksOnly !== true).map((x) => x.id);
  setKey(ctx, 'srsCards', {
    [terms[0]]: card({ interval: 60, reps: 4, dueDate: '2027-02-28' }),
    [terms[1]]: card({ interval: 1, reps: 1, dueDate: '2027-01-13' }),
    [terms[2]]: card({ interval: 20, reps: 3, dueDate: '2027-01-14' }),
  });
  const a = S.softLapse(terms[0], { silent: true });
  t.ok(a.interval === 30 && a.dueDate === '2027-02-11' && a.reps === 4 && a.lastGrade === 3 && Math.abs(a.ease - 2.4) < 1e-9, '60日 → 30日後・回数はそのまま', a);
  const b = S.softLapse(terms[1], { silent: true });
  t.ok(b.interval === 0 && b.dueDate === T && b.lastGrade === 1, '間隔1日は今日の「もう一度」', b);
  const c = S.softLapse(terms[2], { silent: true });
  t.ok(c.interval === 14 && c.dueDate === '2027-01-14', '半分(10日)でも2週間・今の期限のほうが早ければそのまま', c);
  const d = S.softLapse(terms[3], { silent: true });
  t.ok(d.interval === 0 && d.dueDate === T && d.lastGrade === 1, 'カードがなければ今日の「もう一度」(今までどおり)', d);
});

test('v16.1 の付け替え(applyV161Once): 明日以降の2週間未満の予定は前の復習から2週間後へ・半年より先は半年後・期限の来たカードはそのまま・1回だけ', (t) => {
  const { ctx, S } = setup();
  const terms = ctx.AppIndex.allTerms.filter((x) => x.worksOnly !== true).map((x) => x.id);
  setKey(ctx, 'srsCards', {
    [terms[0]]: card({ interval: 6, reps: 2, dueDate: '2027-01-15' }),
    [terms[1]]: card({ interval: 1, reps: 1, dueDate: T }),
    [terms[2]]: card({ interval: 400, reps: 8, dueDate: '2028-01-01' }),
    [terms[3]]: card({ interval: 30, reps: 3, dueDate: '2027-02-01' }),
    [terms[4]]: card({ interval: 2, reps: 1, dueDate: '2027-01-11' }),
  });
  const moved = S.applyV161Once();
  const c = getKey(ctx, 'srsCards');
  t.ok(c[terms[0]].dueDate === '2027-01-23' && c[terms[0]].interval === 14, '6日後の予定(前の復習 1/9)→ 1/9 から2週間の 1/23', c[terms[0]]);
  t.ok(c[terms[1]].dueDate === T && c[terms[1]].interval === 1, '今日の分はそのまま', c[terms[1]]);
  t.ok(c[terms[2]].dueDate === '2027-07-11' && c[terms[2]].interval === 180, '半年より先は半年後(180日)', c[terms[2]]);
  t.eq(c[terms[3]], card({ interval: 30, reps: 3, dueDate: '2027-02-01' }), '2週間以上の予定は変えない');
  t.ok(c[terms[4]].dueDate === '2027-01-11', '期限が過ぎたカードもそのまま', c[terms[4]]);
  t.ok(moved === 2 && getKey(ctx, 'srsV161') === true, '動かした数・済んだ印', moved);
  setKey(ctx, 'srsCards', { [terms[0]]: card({ interval: 3, reps: 1, dueDate: '2027-01-14' }) });
  t.eq(S.applyV161Once(), 0, '2回目は何もしない');
  t.eq(getKey(ctx, 'srsCards')[terms[0]].dueDate, '2027-01-14', '2回目は付け替えない');
  const fresh = setup();
  t.eq(fresh.S.applyV161Once(), 0, 'カードがない人は何もしない');
  t.ok(getKey(fresh.ctx, 'srsV161') == null, 'カードがない人には印も付けない(あとで読み込んだ古い記録を付け替えられるように)');
});

test('1日の復習の上限: 標準10枚・忘れやすいカードから・今日評価した分を数える・「もう一度」で戻ったカードは数え直さない', (t) => {
  const { ctx, S } = setup();
  const terms = ctx.AppIndex.allTerms.filter((x) => x.worksOnly !== true).map((x) => x.id);
  const cards = {};
  terms.slice(0, 40).forEach((id, i) => { cards[id] = card({ interval: 10, dueDate: i < 20 ? '2027-01-12' : '2027-01-02' }); });
  cards[terms[39]] = card({ interval: 0, reps: 0, lastGrade: 1, dueDate: T });
  setKey(ctx, 'srsCards', cards);
  t.eq(S.dailyLimit(), 10, '標準は10枚');
  t.eq(S.todayReviewIds().length, 10, '標準では10枚まで');
  t.eq(S.deferredCount(), 30, '残りの30枚は明日以降');
  // ここからは上限30枚で確かめる
  setKey(ctx, 'reviewDailyLimit', 30);
  let ids = S.todayReviewIds();
  t.ok(ids.length === 30 && ids[0] === terms[39], '30枚まで・「もう一度」のあとのカードが先頭', ids.slice(0, 3));
  t.ok(ids.slice(1, 20).every((id) => terms.indexOf(id) >= 20), '遅れの大きい(10日遅れ)カードが先', ids.slice(1, 20));
  t.eq(S.deferredCount(), 10, '残りの10枚は明日以降');
  t.eq(ctx.Stats.dueReviewCount(), 30, 'Stats.dueReviewCount も上限まで');
  t.eq(ctx.Stats.dueReviewTotal(), 40, 'Stats.dueReviewTotal はすべて');
  // 10枚評価(普通)→ 今日はあと20枚
  const reviewed = ids.slice(0, 10);
  reviewed.forEach((id) => { S.grade(id, 3, { silent: true }); S.noteReviewed(id); });
  ids = S.todayReviewIds();
  t.eq(ids.length, 20, '評価した10枚を上限に数える(残り20枚)');
  // 評価したカードを「もう一度」に戻すと、上限に数え直さずに先頭に出る
  const first = reviewed[1];
  S.grade(first, 1, { silent: true });
  t.eq(S.noteReviewed(first), false, '同じカードは2回数えない');
  const after = S.todayReviewIds();
  t.ok(after[0] === first && after.length === 21, '「もう一度」のカードは数え直さずに先頭(残りの20枚はそのまま)', after.slice(0, 2));
  S.unnoteReviewed(first);
  t.ok(!S.reviewedToday().includes(first), '元に戻すで外せる');
  // 次の日は数え直し
  setToday(ctx, '2027-01-13');
  t.eq(S.reviewedToday().length, 0, '次の日は0から');
  // 上限なし(0)・壊れた値
  setKey(ctx, 'reviewDailyLimit', 0);
  t.eq(S.todayReviewIds().length, S.getReviewDueIds().length, '0 は上限なし');
  setKey(ctx, 'reviewDailyLimit', 'x');
  t.eq(S.dailyLimit(), 10, '壊れた値は標準の10枚');
  setKey(ctx, 'reviewDailyLimit', 5000);
  t.eq(S.dailyLimit(), 300, '多すぎる値は300枚まで');
});

test('復習が多い日(上限の8割以上。標準10枚なら8枚)は新しい用語を出さない・新しい用語の標準は1日5語', (t) => {
  const { ctx, S } = setup();
  const terms = ctx.AppIndex.allTerms.filter((x) => x.worksOnly !== true).map((x) => x.id);
  t.eq(ctx.Stats.newLimit(), 5, '新しい用語の標準は5語');
  t.eq(ctx.Stats.newAvailableToday(), 5, '復習がなければ5語');
  const cards = {};
  terms.slice(0, 7).forEach((id) => { cards[id] = card({ dueDate: T }); });
  setKey(ctx, 'srsCards', cards);
  t.ok(!S.newCardsPaused() && ctx.Stats.newAvailableToday() === 5, '7枚(8枚未満)なら出す');
  cards[terms[7]] = card({ dueDate: T });
  setKey(ctx, 'srsCards', cards);
  t.ok(S.newCardsPaused() && ctx.Stats.newAvailableToday() === 0, '8枚(10枚の8割)以上なら出さない');
  // 評価したあとも、その日は出さない(評価した分も数える)
  terms.slice(0, 8).forEach((id) => { S.grade(id, 3, { silent: true }); S.noteReviewed(id); });
  t.ok(S.newCardsPaused(), '評価し終えても、その日は出さない');
  setKey(ctx, 'reviewDailyLimit', 0);
  t.ok(!S.newCardsPaused(), '上限なしの設定なら休まない');
});

function monthSetup(today) {
  const env = load({ today: today || T });
  run1(env.ctx, 'js/freq.js');
  run1(env.ctx, 'js/recommend.js');
  return { env, ctx: env.ctx, F: env.ctx.Freq };
}

test('月ごとの範囲: オフなら何もしない・オンなら今月のテーマ・まとめたテーマ month で4択と○×を絞れる', (t) => {
  const { ctx, F } = monthSetup();
  t.ok(F.ready(), '出題頻度のデータがある');
  t.ok(!F.monthOn() && F.monthCurrent() === null && F.theme('month') === null && F.monthTermIds() === null, 'オフ(標準)なら null');
  t.eq(ctx.Stats.monthTermIds(), null, 'Stats.monthTermIds もオフなら null');
  F.setMonthOn(true);
  t.eq(getKey(ctx, 'monthScope'), { on: true, plan: 'k10' }, 'オンを保存');
  const c = F.monthCurrent();
  t.ok(c && c.month === '2027-01' && c.themeIds.length === 10 && c.themeIds.every((id) => /^fq-gyoho-/.test(id)), '1月は宅建業法の前半10論点', c && c.themeIds);
  t.ok(c.pastIds.length === 0 && c.next && c.next.month === '2027-02', '12月の論点は1月に含まれる・来月は2月', c);
  const th = F.theme('month');
  t.ok(th && th.virtual && /^今月の範囲/.test(th.name), 'テーマ id month', th);
  t.ok(!F.themes().some((x) => x.id === 'month'), 'テーマの一覧には入れない');
  const q = F.quizIdsOf('month');
  t.ok(q.length > 50 && q.every((id) => F.inTheme(id, 'month')), '範囲の4択', q.length);
  const kenri = ctx.APP_DATA.quiz.find((x) => { const tt = F.themeOfQuiz(x.id); return tt && tt.cat === 'kenri'; });
  t.ok(kenri && !F.inTheme(kenri.id, 'month'), '範囲の外の問題は入らない');
  t.ok(F.statementCountOf('month') > 0, '範囲の○×の文');
  const ids = F.monthTermIds();
  t.ok(ids.length > 0 && ids.every((id) => ctx.AppIndex.termsById[id]), '新しい用語の候補は範囲の基礎知識', ids.length);
  // 成績: 範囲の4択に1問正解・1問不正解
  setKey(ctx, 'quizHistory', { [q[0]]: 'ok', [q[1]]: 'ng' });
  const st = F.monthStatus();
  t.ok(st.answered === 2 && st.correct === 1 && st.rate === 0.5 && !st.reached && st.goal === 0.7, '成績と月末の目標(7割)', { a: st.answered, r: st.rate });
  t.eq(F.mastery('month').mc, { answered: 2, correct: 1 }, 'mastery(month) もまとめる');
  // 3月: 1月・2月の論点がこれまでの範囲になる
  setToday(ctx, '2027-03-05');
  const m3 = F.monthCurrent();
  t.ok(m3.themeIds.every((id) => /^fq-kenri-/.test(id)) && m3.pastIds.length === 26, '3月は権利関係・これまでの範囲は宅建業法26論点', m3.pastIds.length);
  const ids3 = F.monthTermIds();
  const firstKenri = ctx.Freq.theme(m3.themeIds[0]).basicIds[0];
  t.eq(ids3[0], firstKenri, '候補は今月の論点から');
  // プランの外の月は null
  setToday(ctx, '2027-11-01');
  t.eq(F.monthCurrent(), null, 'プランの外の月は null');
  setToday(ctx, '2027-10-01');
  t.eq(F.monthCurrent().themeIds.length, F.themes().length, '10月はすべての範囲');
});

test('月ごとの範囲: 今日の復習の新しい用語と今日のメニューは今月の範囲から', (t) => {
  const { ctx, F } = monthSetup();
  setKey(ctx, 'examTargets', [{ id: 'et1', name: '宅建士試験', examTypeId: 'takken', date: '2027-10-17', primary: true, createdAt: Date.UTC(2026, 11, 1) }]);
  F.setMonthOn(true);
  const ids = F.monthTermIds();
  t.eq(ctx.Stats.newPoolCount(), ids.length, '新しい用語の候補の数は範囲の基礎知識の数');
  const basic = ctx.Recommend.todayMenu().find((s) => s.id === 'basic');
  const m = basic && /^#topics\/[^/]+\/(.+)$/.exec(basic.nav);
  t.ok(m && ids.includes(m[1]), '④の基礎知識は範囲から', basic);
  // 範囲の基礎知識をすべて読んだら④は出さない(範囲の外を勧めない)
  const bp = {};
  ids.forEach((id) => { bp[id] = { learned: true, learnedAt: '2027-01-11' }; });
  setKey(ctx, 'basicsProgress', bp);
  t.ok(!ctx.Recommend.todayMenu().some((s) => s.id === 'basic'), '読み終えたら④なし');
  // ○×(間違えた文がない日)は範囲の○×
  const ox = ctx.Recommend.todayMenu().find((s) => s.id === 'ox');
  t.ok(ox && /^#ox\/freq\/month\//.test(ox.nav), '③は範囲の○×', ox);
  // オフにすると今までどおり
  F.setMonthOn(false);
  t.ok(ctx.Recommend.todayMenu().some((s) => s.id === 'basic'), 'オフなら今までどおり');
});

run();
