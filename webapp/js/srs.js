// 間隔反復学習(SM-2簡易版)
// v15: 復習がたまりすぎて先に進めなくならないように
//   - 1日に出す復習カードの上限(Storage `reviewDailyLimit`。標準10枚・0 は上限なし)。上限を超えた分は次の日以降に回し、
//     忘れやすいカード(「もう一度」のあと・期限からの遅れが間隔に比べて大きい・覚えやすさが低い)から出す(todayReviewIds)
//     今日評価した復習カードは Storage `reviewDoneToday` = { date, ids[] } に記録して上限に数える(「もう一度」で今日に戻ったカードは数え直さない)
//   - 期限の来た復習が上限の8割以上ある日は、新しい用語を出さない(newCardsPaused)
//   - 「難しい」は少なくとも1日ずつ間隔をのばす(以前は間隔1日のカードがずっと翌日のままだった)
//   - 間隔5日以上のカードで「もう一度」を押したら、覚え直したあとは1日からではなく元の間隔の2割から再開する(relearn)
//   - 4択・○×で間違えたとき(softLapse): 間隔2日以上のカードは振り出しに戻さず、間隔を半分にして期限を早める
// v16.1: 復習の間隔を「最短2週間・最長半年」にした(利用者の要望。復習が多すぎて先に進めないため)
//   - 「普通」: 2週間 → 1か月 → 間隔 × 覚えやすさ(約2.5倍)… 最長180日。「難しい」も2週間以上。「簡単」は初回3週間、以降も「普通」より長い
//   - 「もう一度」は今日もう一度出し、次の「普通」で2週間(長く覚えていたカードは元の間隔の2割。ただし2週間以上)
//   - 4択・○×の間違い(softLapse)は間隔を半分にするが2週間より短くしない
//   - 今ある予定の付け替えは rescheduleForV161。起動時に applyV161Once が1回だけ行い、済んだ印を Storage `srsV161` に残す
//     (カードがまだない人は何もしない。あとで古いバックアップを読み込んだときも、次の起動で1回付け替える)
window.Srs = (function () {
  const MIN_INTERVAL = 14; // 評価したあと次の復習までの最短の日数(2週間。「もう一度」で今日に戻すときを除く)
  const MAX_INTERVAL = 180; // 次の復習までの最長の日数(半年)
  const FIRST_EASY = 21; // はじめての「簡単」の間隔(3週間)
  const SECOND_GOOD = 30; // 2回目の「普通」の間隔(1か月)
  const DEFAULT_DAILY_LIMIT = 10; // 1日に出す復習カードの標準の上限(新しい用語は別。0 は上限なし)
  const DAILY_LIMIT_MAX = 300;
  const NEW_PAUSE_RATIO = 0.8; // 期限の来た復習が上限のこの割合以上なら、その日は新しい用語を出さない
  const RELEARN_MIN = 5; // この日数以上の間隔で「もう一度」を押したカードは、覚え直したあと元の間隔の一部から再開する
  const RELEARN_RATIO = 0.2;
  const DONE_KEY = `reviewDoneToday`;
  const DEFAULT_CARD = () => ({ ease: 2.5, interval: 0, reps: 0, dueDate: todayStr(), lastGrade: null });

  // 日付計算はローカル日付基準のDateUtilに委譲(関数名は既存呼び出しとの互換のため維持)
  function todayStr() {
    return DateUtil.today();
  }

  function addDays(dateStr, days) {
    return DateUtil.addDays(dateStr, days);
  }

  function getAllCards() {
    const cards = Storage.get(`srsCards`, {});
    return cards && typeof cards === `object` && !Array.isArray(cards) ? cards : {};
  }

  function migrateIfNeeded() {
    const migrated = Storage.get(`srsMigrated`, false);
    if (migrated) return;
    const cards = getAllCards();
    const known = Storage.get(`flashcards`, {});
    Object.keys(known).forEach((termId) => {
      if (known[termId] && !cards[termId]) {
        cards[termId] = { ease: 2.5, interval: 4, reps: 2, dueDate: addDays(todayStr(), 4), lastGrade: 3 };
      }
    });
    Storage.set(`srsCards`, cards);
    Storage.set(`srsMigrated`, true);
  }

  function getCard(termId) {
    return getAllCards()[termId] || null;
  }

  function isDue(termId) {
    const card = getCard(termId);
    if (!card) return true; // 未学習(新規)は常に復習対象
    return card.dueDate <= todayStr();
  }

  function getDueTermIds(allTermIds) {
    return allTermIds.filter(isDue);
  }

  // 作成済みカードのうち期限到来分のみ(未学習の新規は含まない)
  function getReviewDueIds() {
    const cards = getAllCards();
    const today = todayStr();
    return Object.keys(cards).filter((id) => cards[id] && cards[id].dueDate <= today);
  }

  // 評価gを付けた後のカードを返す(元のカードは変更しない純粋関数)
  function nextCard(prev, g) {
    const card = Object.assign(DEFAULT_CARD(), Storage.isPlainObject(prev) ? prev : {});
    // 壊れたインポートで文字列・負の数・巨大な値になっていても計算できるよう、数値に揃えて範囲に収める
    // (ease は評価で 1.3 未満にならない。間隔・回数は0以上。間隔の上限は MAX_INTERVAL)
    card.ease = Math.max(1.3, Number(card.ease) || 2.5);
    card.interval = Math.min(MAX_INTERVAL, Math.max(0, Number(card.interval) || 0));
    card.reps = Math.max(0, Math.floor(Number(card.reps) || 0));
    // 覚え直し中の再開の間隔(v15。壊れた値は使わない)
    const rl = Math.floor(Number(card.relearn));
    if (Number.isFinite(rl) && rl >= 1) card.relearn = Math.min(MAX_INTERVAL, rl); else delete card.relearn;
    const relearning = card.reps === 0 && !!card.relearn;
    if (g === 1) { // もう一度
      // 長く覚えていたカードは、覚え直したあと元の間隔の2割から再開する(覚え直し中にもう一度押したときは、前の値をそのまま使う)
      if (card.interval >= RELEARN_MIN) card.relearn = Math.max(MIN_INTERVAL, Math.round(card.interval * RELEARN_RATIO));
      card.reps = 0;
      card.interval = 0;
      card.ease = Math.max(1.3, card.ease - 0.2);
    } else if (g === 2) { // 難しい
      // 少なくとも1日ずつのばし、2週間より短くしない(v16.1)
      card.interval = Math.max(MIN_INTERVAL, (card.interval || 0) + 1, Math.round((card.interval || 1) * 1.2));
      card.ease = Math.max(1.3, card.ease - 0.15);
      card.reps += 1;
    } else if (g === 3) { // 普通
      card.interval = relearning ? card.relearn : goodInterval(card);
      card.reps = relearning ? 2 : card.reps + 1;
    } else { // 簡単
      // 「普通」より短くならないようにする(2回目の復習は「普通」が6日固定のため、計算だけだと4日になることがあった)
      card.interval = relearning
        ? Math.max(card.relearn + 1, Math.round(card.relearn * 1.3))
        : card.reps === 0 ? FIRST_EASY
          : Math.max(goodInterval(card) + 1, Math.round((card.interval || 1) * card.ease * 1.3) + 1);
      card.ease += 0.15;
      card.reps = relearning ? 2 : card.reps + 1;
    }
    if (g !== 1) delete card.relearn;
    // 間隔の上限(何年も先の日付・日付として表せない値にならないように)
    card.interval = Math.min(card.interval, MAX_INTERVAL);
    card.dueDate = g === 1 ? todayStr() : addDays(todayStr(), card.interval);
    card.lastGrade = g;
    return card;
  }

  // 「普通」の次の間隔(v16.1: 初回2週間・2回目1か月・以降は間隔 × 覚えやすさで、1か月より短くしない。上限は nextCard で180日に切る)
  function goodInterval(card) {
    if (card.reps === 0) return MIN_INTERVAL;
    if (card.reps === 1) return SECOND_GOOD;
    return Math.max(SECOND_GOOD, Math.round(card.interval * card.ease));
  }

  // v16.1 の移行: 今ある予定を新しい間隔に合わせる(1回だけ。storage.js の版3)。
  // 期限がまだ来ていない(明日以降の)カードで間隔が2週間より短いものは、前に復習した日(期限 − 間隔)から2週間後へずらし、間隔を2週間にする。
  // 期限が今日から半年より先のカードは半年後にし、間隔も半年までにする。期限が来ているカード(今日の復習に出るもの)はそのまま
  function rescheduleForV161(cards, today) {
    const out = {};
    let moved = 0;
    const limit = addDays(today, MAX_INTERVAL);
    Object.keys(cards || {}).forEach((id) => {
      const c = cards[id];
      if (!Storage.isPlainObject(c) || typeof c.dueDate !== `string` || !DateUtil.isValid(c.dueDate)) { out[id] = c; return; }
      const card = Object.assign({}, c);
      const iv = Math.max(0, Number(card.interval) || 0);
      if (card.dueDate > today && iv < MIN_INTERVAL) {
        const base = addDays(card.dueDate, -Math.floor(iv));
        const due = addDays(base, MIN_INTERVAL);
        if (due > card.dueDate) { card.dueDate = due; moved += 1; }
        card.interval = MIN_INTERVAL;
      }
      if (card.dueDate > limit) { card.dueDate = limit; moved += 1; }
      if (iv > MAX_INTERVAL) card.interval = MAX_INTERVAL;
      if (Number(card.relearn) > MAX_INTERVAL) card.relearn = MAX_INTERVAL;
      out[id] = card;
    });
    return { cards: out, moved };
  }

  function applyV161Once() {
    if (Storage.get(`srsV161`, false) === true) return 0;
    const cards = getAllCards();
    if (!Object.keys(cards).length) return 0;
    const res = rescheduleForV161(cards, todayStr());
    if (Storage.set(`srsCards`, res.cards) !== false) Storage.set(`srsV161`, true);
    return res.moved;
  }

  // 各評価を付けた場合の次回までの日数 { 1: 0, 2: n, 3: n, 4: n }
  function preview(termId) {
    const prev = getCard(termId);
    const out = {};
    [1, 2, 3, 4].forEach((g) => { out[g] = nextCard(prev, g).interval; });
    return out;
  }

  function intervalLabel(days) {
    if (days <= 0) return `今日`;
    if (days === 1) return `明日`;
    if (days < 30) return `${days}日後`;
    if (days < 365) return `${Math.round(days / 30)}か月後`;
    return `${Math.round(days / 36.5) / 10}年後`;
  }

  // opts.silent: 呼び出し側で学習記録(ストリーク)を付けている場合は二重に数えない
  function grade(termId, g, opts) {
    const cards = getAllCards();
    const card = nextCard(cards[termId], g);
    cards[termId] = card;
    Storage.set(`srsCards`, cards);
    if (window.Streak && !(opts && opts.silent)) window.Streak.recordToday();
    window.dispatchEvent(new CustomEvent(`srs:change`, { detail: { termId, grade: g } }));
    return card;
  }

  // 元に戻す用: カードを指定状態に戻す(null なら削除)
  function restore(termId, prevCard) {
    const cards = getAllCards();
    if (prevCard) cards[termId] = prevCard;
    else delete cards[termId];
    Storage.set(`srsCards`, cards);
    window.dispatchEvent(new CustomEvent(`srs:change`, { detail: { termId, restored: true } }));
  }

  // ===== v15: 4択・○×で間違えたとき =====
  // カードがない・間隔1日以下(覚えはじめ)は今までどおり今日の「もう一度」(grade 1)。
  // 間隔2日以上のカードは振り出しに戻さず、間隔を半分にして期限を早める(今の期限のほうが早ければそのまま)。覚えやすさは少しだけ下げる
  function softLapse(termId, opts) {
    const cards = getAllCards();
    const prev = cards[termId];
    const iv = Storage.isPlainObject(prev) ? Math.min(MAX_INTERVAL, Math.max(0, Number(prev.interval) || 0)) : 0;
    if (!Storage.isPlainObject(prev) || iv < 2) return grade(termId, 1, opts);
    const card = Object.assign(DEFAULT_CARD(), prev);
    card.ease = Math.max(1.3, (Number(card.ease) || 2.5) - 0.1);
    card.reps = Math.max(0, Math.floor(Number(card.reps) || 0));
    card.interval = Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Math.floor(iv / 2)));
    const due = addDays(todayStr(), card.interval);
    card.dueDate = typeof prev.dueDate === `string` && DateUtil.isValid(prev.dueDate) && prev.dueDate < due ? prev.dueDate : due;
    delete card.relearn;
    cards[termId] = card;
    Storage.set(`srsCards`, cards);
    window.dispatchEvent(new CustomEvent(`srs:change`, { detail: { termId, soft: true } }));
    return card;
  }

  // ===== v15: 1日の復習の上限 =====
  // 上限(0 は上限なし)。壊れた値は標準の10枚
  function dailyLimit() {
    const n = Number(Storage.get(`reviewDailyLimit`, DEFAULT_DAILY_LIMIT));
    return Number.isFinite(n) && n >= 0 ? Math.min(DAILY_LIMIT_MAX, Math.floor(n)) : DEFAULT_DAILY_LIMIT;
  }

  // 今日評価した復習カードの ID(新しい用語は含まない)
  function reviewedToday() {
    const rec = Storage.get(DONE_KEY, null);
    if (!Storage.isPlainObject(rec) || rec.date !== todayStr() || !Array.isArray(rec.ids)) return [];
    return rec.ids.filter((id, i, a) => typeof id === `string` && a.indexOf(id) === i);
  }

  function noteReviewed(termId) {
    const ids = reviewedToday();
    if (ids.includes(termId)) return false;
    ids.push(termId);
    Storage.set(DONE_KEY, { date: todayStr(), ids });
    return true;
  }

  function unnoteReviewed(termId) {
    const ids = reviewedToday();
    if (!ids.includes(termId)) return;
    Storage.set(DONE_KEY, { date: todayStr(), ids: ids.filter((id) => id !== termId) });
  }

  // 出す順: 「もう一度」のあとのカード → 期限からの遅れが間隔に比べて大きい → 覚えやすさが低い → 期限が早い
  function byPriority(cards, today) {
    const score = (id) => {
      const c = cards[id];
      const over = Math.max(0, DateUtil.diffDays(c.dueDate, today) || 0);
      return over / Math.max(1, Number(c.interval) || 0);
    };
    return (a, b) => {
      const ca = cards[a];
      const cb = cards[b];
      const ra = Number(ca.lastGrade) === 1 ? 0 : 1;
      const rb = Number(cb.lastGrade) === 1 ? 0 : 1;
      return ra - rb || score(b) - score(a) || (Number(ca.ease) || 2.5) - (Number(cb.ease) || 2.5)
        || (ca.dueDate < cb.dueDate ? -1 : ca.dueDate > cb.dueDate ? 1 : 0) || (a < b ? -1 : a > b ? 1 : 0);
    };
  }

  // 期限の来たカードのうち、今のデータにある用語のもの(削除された用語のカードで上限を使わないように。索引がなければすべて)
  function dueKnownIds() {
    const ix = window.AppIndex && window.AppIndex.termsById;
    const ids = getReviewDueIds();
    return ix ? ids.filter((id) => ix[id]) : ids;
  }

  // 今日出す復習カード(上限まで・出す順)。今日すでに評価して「もう一度」で今日に戻ったカードは上限に数えずに先頭に出す
  function todayReviewIds() {
    const cards = getAllCards();
    const today = todayStr();
    const due = dueKnownIds().sort(byPriority(cards, today));
    const limit = dailyLimit();
    if (!limit) return due;
    const done = reviewedToday();
    const again = due.filter((id) => done.includes(id));
    const rest = due.filter((id) => !done.includes(id));
    return again.concat(rest.slice(0, Math.max(0, limit - done.length)));
  }

  // 上限を超えたため、明日以降に回る復習カードの数
  function deferredCount() {
    return Math.max(0, dueKnownIds().length - todayReviewIds().length);
  }

  // 今日は新しい用語を出さないか(期限の来た復習+今日評価した復習が上限の8割以上)
  function newCardsPaused() {
    const limit = dailyLimit();
    if (!limit) return false;
    const done = reviewedToday();
    const waiting = dueKnownIds().filter((id) => !done.includes(id)).length;
    return waiting + done.length >= Math.ceil(limit * NEW_PAUSE_RATIO);
  }

  return {
    migrateIfNeeded, getCard, getAllCards, isDue, getDueTermIds, getReviewDueIds, grade, nextCard, preview, intervalLabel, restore, todayStr, addDays,
    softLapse, rescheduleForV161, applyV161Once, MIN_INTERVAL, MAX_INTERVAL, dailyLimit, reviewedToday, noteReviewed, unnoteReviewed, todayReviewIds, deferredCount, newCardsPaused,
    DEFAULT_DAILY_LIMIT, DAILY_LIMIT_MAX,
  };
})();
