// 出題頻度ランク(v14): data/frequency.js(APP_DATA.frequency)を引く道具・ランクの札・テーマ(論点)ごとの成績(詳細の束)
// APP_DATA.frequency は公開版では詳細の束で届く(本体では null)。届く前・データがないときは空の結果を返す(札も出さない)。
// 件数・テーマの数はデータから数える(ここに決め打ちしない)。テーマのない問題・基礎知識(宅建士試験の範囲外など)には札を付けない
// API:
//   ready()                    データがあるか / info() { asOf, exams, method, rankRule, total, first, last }(なければ null)
//   themes() / theme(id)        テーマの一覧(データの順のコピー)/ 1つのテーマ(なければ null)
//   themeOfQuiz(id) / rankOfQuiz(id)    4択問題(○×の文の id 'quiz-…#2' でもよい)のテーマ / ランク('A'|'B'|'C'。なければ null)
//   themeOfBasic(id) / rankOfBasic(id)  基礎知識のテーマ / ランク
//   themesBySection(topicId, section)   トピックの小見出しのテーマ(section を省くとトピックのすべて)
//   sectionBest(topicId, section, basicIds)  小見出しの中でいちばん高いランクのテーマ(小見出しの名前か、基礎知識が重なるテーマから)
//   chipHtml(rank, { hits, total })     ランクの札「頻出A」(読み上げは「出題頻度A(令和7年度までの12回中11回)」)/ chipFor(theme) 回数つきの札
//   mastery(themeId) / masteryAll()     テーマの成績 { answered, correct, rate, mc: { answered, correct }, ox: { answered, correct } }
//                              (4択は quizHistory の最後の結果、○×は oxStats の文ごとの最後の結果。1問・1文を1と数える)
//   quizIdsOf(themeId) / statementCountOf(themeId)  テーマの4択問題(今ある問題だけ・データの順)/ ○×で出せる文の数
//   matchLevel(quizId, level)  出題頻度の絞り込み(LEVELS: 'all' | 'A' | 'AB')に合うか
//   weakThemes(opts) / freshThemes(opts)  頻出Aで正解率の低いテーマ / まだあまり解いていないよく出るテーマ
//   forTakken()                学ぶ目的・目標が宅建士試験か(絞り込みを出すかどうか。未設定も含む)
//   v15 月ごとの範囲(学習プランの月ごとに出す論点を決める。設定でオンにしたときだけ。Storage `monthScope` = { on, plan }):
//   MONTH_PLANS / monthPlan() / monthOn() / setMonthOn(on)  プランの一覧 / 使うプラン / オンか / 切り替え
//   monthCurrent(date)         今月の範囲 { plan, index, month, label, note, themes[テーマ], themeIds[], pastIds[], next }(オフ・範囲外・データなしは null)
//   monthStatus()              今月の範囲の成績 { …monthCurrent, answered, correct, rate, goal(0.7), reached, rows: [{ theme, m }] }
//   monthTermIds()             新しい用語の候補(今月 → これまでの月のテーマの基礎知識。オフなどは null)
//   inTheme(quizId, themeId)   4択(○×の文)がテーマに入るか。テーマ id 'month' は今月の範囲のテーマのどれか
//   テーマ id 'month' は theme / quizIdsOf / statementCountOf / mastery で今月の範囲をまとめたテーマとして扱う
//   (#quiz/freq/month・#ox/freq/month で今月の範囲の問題を出せる。themes() の一覧には入れない)
//   v16 過去問の結果の記録(宅建試験ドットコムなどで解いた本試験の結果。Storage `kakomonLog` = { '回#問': { ok, at, t, c, w } }):
//   pastExams() / pastTheme(回, 問)       記録できる回(新しい順)/ その問の主な論点(data/frequency.js の past)
//   logKakomon(回, 問, ok) / unlogKakomon(key) / kakomonRecent(n)  記録する(最後の結果を残す)/ 消す / 新しい順の記録
//   成績(mastery)の kk に、問ごとの最後の結果を主な論点に入れる(answered・correct にも足す)
//   menuPick(kind, opts)       今日のメニュー(js/recommend.js)から: 'basic' → 次に読む基礎知識 { topicId, basicId, theme } /
//                              'ox' → 頻出Aの○× { nav, name, theme }(どちらも、なければ null)。
//                              opts: { cat(伸ばしたい分野), topics(読む順のトピック。'basic' で使う), min・count('ox' の文の数・問題数) }
window.Freq = (function () {
  const RANKS = [`A`, `B`, `C`];
  // 分野(#freq のタブの順・短い名前)。cat は data/exams.js の宅建士の分野の id
  const CATS = [
    { id: `gyoho`, name: `業法`, full: `宅建業法` },
    { id: `kenri`, name: `権利`, full: `権利関係` },
    { id: `horei`, name: `法令`, full: `法令上の制限` },
    { id: `zei`, name: `税・価格`, full: `税・価格評定` },
    { id: `menjo`, name: `免除`, full: `5問免除科目` },
  ];
  // 出題頻度の絞り込み(4択・○×の条件)。値はランクの並び
  const LEVELS = [`all`, `A`, `AB`];
  const LEVEL_RANKS = { A: [`A`], AB: [`A`, `B`] };
  const LEVEL_LABELS = { all: `すべて`, A: `Aだけ`, AB: `AとB` };
  const MIN_ANSWERED = 3; // 「伸ばしたい論点」に出す、解いた数の下限(4択1問・○×1文をそれぞれ1と数える)
  const GOOD_RATE = 0.8; // これ以上の正解率は「できている」(今日のメニューで後回しにする)
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const plain = (v) => !!v && typeof v === `object` && !Array.isArray(v);

  let cache = null;

  function data() {
    const f = window.APP_DATA && window.APP_DATA.frequency;
    return plain(f) && Array.isArray(f.themes) ? f : null;
  }

  // 引くための索引(データのオブジェクトが同じあいだは作り直さない)
  function index() {
    const f = data();
    if (!f) return null;
    if (cache && cache.f === f && cache.n === f.themes.length) return cache;
    const byId = Object.create(null);
    const byBasic = Object.create(null);
    const list = [];
    f.themes.forEach((t) => {
      if (!plain(t) || typeof t.id !== `string` || byId[t.id]) return;
      byId[t.id] = t;
      list.push(t);
      (Array.isArray(t.basicIds) ? t.basicIds : []).forEach((b) => { if (typeof b === `string` && !byBasic[b]) byBasic[b] = t; });
    });
    const qt = plain(f.quizTheme) ? f.quizTheme : {};
    const quizzes = Object.create(null);
    const quizOf = Object.create(null);
    ((window.APP_DATA && Array.isArray(window.APP_DATA.quiz)) ? window.APP_DATA.quiz : []).forEach((q) => {
      if (!q || typeof q.id !== `string` || !hasOwn(qt, q.id)) return;
      const t = byId[qt[q.id]];
      if (!t) return;
      quizOf[q.id] = t;
      (quizzes[t.id] = quizzes[t.id] || []).push(q.id);
    });
    const exams = Array.isArray(f.exams) ? f.exams.filter(plain) : [];
    cache = { f, n: f.themes.length, byId, byBasic, list, quizzes, quizOf, exams, stmts: null };
    return cache;
  }

  function ready() {
    const ix = index();
    return !!(ix && ix.list.length);
  }

  // 集計の説明(#freq の見出し)。exams は新しい順なので、first が最も古い回・last が最も新しい回
  function info() {
    const ix = index();
    if (!ix) return null;
    const rule = plain(ix.f.rankRule) ? ix.f.rankRule : {};
    return {
      asOf: typeof ix.f.asOf === `string` ? ix.f.asOf : ``,
      method: typeof ix.f.method === `string` ? ix.f.method : ``,
      rankRule: { A: Number(rule.A) || 0, B: Number(rule.B) || 0 },
      exams: ix.exams.slice(),
      total: ix.exams.length,
      last: ix.exams[0] || null,
      first: ix.exams[ix.exams.length - 1] || null,
    };
  }

  function total() {
    const ix = index();
    return ix ? ix.exams.length : 0;
  }

  // ランクの境目を回数にしたもの(「12回中9回以上」)。割合が決まっていなければ null
  function minHits(rank) {
    const i = info();
    if (!i || !i.total) return null;
    const r = i.rankRule[rank];
    return r > 0 ? Math.ceil(r * i.total - 1e-9) : null;
  }

  function examLabel(id) {
    const ix = index();
    const e = ix && typeof id === `string` ? ix.exams.find((x) => x.id === id) : null;
    return e ? String(e.label || e.id) : ``;
  }

  function themes() {
    const ix = index();
    return ix ? ix.list.slice() : [];
  }

  function theme(id) {
    if (id === MONTH_ID) return monthTheme();
    const ix = index();
    return ix && typeof id === `string` && ix.byId[id] ? ix.byId[id] : null;
  }

  // ===== v15: 月ごとの範囲 =====
  // 学習プランの月ごとに、その月に学ぶ論点(テーマ id)を並べる。label は画面に出す短い名前
  // k10: 2027年10月の試験に向けた10か月プラン(初学者・税理士試験(8月)までは週3時間ほど)。
  //      宅建業法 → 権利関係のよく出る分野 → 法令上の制限 → (7月は宅建業法の維持)→ 8月から2周目 → 9月に税・その他 → 10月は全範囲
  const MONTH_ID = `month`;
  const MONTH_KEY = `monthScope`;
  const ids = (cat, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `fq-${cat}-${String(from + i).padStart(2, `0`)}`);
  const KENRI_FIRST = [`fq-kenri-01`, `fq-kenri-03`, `fq-kenri-04`, `fq-kenri-05`, `fq-kenri-07`];
  const KENRI_SECOND = [`fq-kenri-13`, `fq-kenri-17`, `fq-kenri-18`, `fq-kenri-19`, `fq-kenri-20`, `fq-kenri-21`, `fq-kenri-22`];
  const MONTH_PLANS = [{
    id: `k10`,
    name: `10か月プラン(2027年10月の試験・初学者向け)`,
    months: [
      { month: `2026-12`, label: `宅建業法の入口(宅建業の意味・免許)`, themes: ids(`gyoho`, 1, 3) },
      { month: `2027-01`, label: `宅建業法の前半(免許・宅建士・営業保証金・保証協会・媒介契約)`, themes: ids(`gyoho`, 1, 10) },
      { month: `2027-02`, label: `宅建業法の後半(重要事項説明・37条書面・8種制限・報酬・監督)`, themes: ids(`gyoho`, 11, 26) },
      { month: `2027-03`, label: `権利関係のよく出る分野・前半(意思表示・代理・時効・物権変動・抵当権)`, themes: KENRI_FIRST },
      { month: `2027-04`, label: `権利関係のよく出る分野・後半(売買・賃貸借・借地借家法・区分所有法・相続)`, themes: KENRI_SECOND },
      { month: `2027-05`, label: `法令上の制限の前半(都市計画法・建築基準法)`, themes: ids(`horei`, 1, 11) },
      { month: `2027-06`, label: `法令上の制限の後半(盛土規制法・土地区画整理法・農地法・国土利用計画法)`, themes: ids(`horei`, 12, 16) },
      { month: `2027-07`, label: `宅建業法の維持(税理士試験の直前)`, themes: ids(`gyoho`, 1, 26), note: `新しい範囲には進まず、宅建業法を忘れないように回します。` },
      { month: `2027-08`, label: `宅建業法と法令上の制限の2回目`, themes: ids(`gyoho`, 1, 26).concat(ids(`horei`, 1, 16)) },
      { month: `2027-09`, label: `税・その他と権利関係の2回目`, themes: ids(`zei`, 1, 9).concat(ids(`menjo`, 1, 5), KENRI_FIRST, KENRI_SECOND) },
      { month: `2027-10`, label: `直前期(すべての範囲)`, themes: null },
    ],
  }];
  const MONTH_GOAL = 0.7; // 月末の目標の正解率(学習プランの「7割解けたら次へ」)

  function monthPrefs() {
    let v = null;
    try { v = Storage.get(MONTH_KEY, null); } catch (e) { v = null; }
    return plain(v) ? v : {};
  }

  function monthPlan() {
    const p = monthPrefs();
    return MONTH_PLANS.find((x) => x.id === p.plan) || MONTH_PLANS[0];
  }

  function monthOn() {
    return monthPrefs().on === true;
  }

  function setMonthOn(on) {
    const p = monthPrefs();
    return Storage.set(MONTH_KEY, Object.assign({}, p, { on: !!on, plan: monthPlan().id }));
  }

  // date(YYYY-MM-DD。省略時は今日)の月の範囲。データにあるテーマだけ
  function monthCurrent(date) {
    if (!monthOn()) return null;
    const ix = index();
    if (!ix) return null;
    const d = typeof date === `string` && date.length >= 7 ? date : (window.DateUtil ? DateUtil.today() : ``);
    const ym = d.slice(0, 7);
    const plan = monthPlan();
    const i = plan.months.findIndex((m) => m.month === ym);
    if (i < 0) return null;
    const m = plan.months[i];
    const pick = (list) => (Array.isArray(list) ? list : ix.list.map((t) => t.id)).filter((id) => ix.byId[id]);
    const themeIds = pick(m.themes);
    if (!themeIds.length) return null;
    const pastIds = [];
    plan.months.slice(0, i).forEach((pm) => pick(pm.themes).forEach((id) => { if (!themeIds.includes(id) && !pastIds.includes(id)) pastIds.push(id); }));
    const nx = plan.months[i + 1] || null;
    return {
      plan: plan.id, planName: plan.name, index: i, month: m.month, label: m.label, note: m.note || ``,
      themes: themeIds.map((id) => ix.byId[id]), themeIds, pastIds, next: nx ? { month: nx.month, label: nx.label } : null,
    };
  }

  // テーマ id 'month' として使う、今月の範囲をまとめたテーマ(なければ null)
  function monthTheme() {
    const c = monthCurrent();
    if (!c) return null;
    return { id: MONTH_ID, name: `今月の範囲(${c.label})`, cat: null, rank: null, virtual: true, themeIds: c.themeIds.slice(), basicIds: [] };
  }

  function monthStatus() {
    const c = monthCurrent();
    if (!c) return null;
    const all = masteryAll();
    const rows = c.themes.map((t) => ({ theme: t, m: all[t.id] || blank() }));
    const answered = rows.reduce((s, r) => s + r.m.answered, 0);
    const correct = rows.reduce((s, r) => s + r.m.correct, 0);
    const rate = answered ? correct / answered : 0;
    // 7割に届いた: 範囲のテーマのうち問題のあるものを1つ以上解いていて、まとめた正解率が7割以上
    return Object.assign({}, c, { answered, correct, rate, goal: MONTH_GOAL, reached: answered > 0 && rate >= MONTH_GOAL, rows });
  }

  // 新しい用語の候補(今月 → これまでの月のテーマの基礎知識、重なりなし)。オフ・範囲外・データなしは null
  function monthTermIds() {
    const c = monthCurrent();
    if (!c) return null;
    const ix = index();
    const out = [];
    c.themeIds.concat(c.pastIds).forEach((id) => {
      const t = ix.byId[id];
      (t && Array.isArray(t.basicIds) ? t.basicIds : []).forEach((b) => { if (typeof b === `string` && !out.includes(b)) out.push(b); });
    });
    return out;
  }

  // ===== v16: 過去問の結果の記録 =====
  const KK_KEY = `kakomonLog`;
  const KK_MAX = 50; // 1回の問題数

  // 記録できる回(データの順 = 新しい順)。{ id, label }
  function pastExams() {
    const f = data();
    if (!f || !plain(f.past) || !Array.isArray(f.exams)) return [];
    return f.exams.filter((e) => plain(e) && Array.isArray(f.past[e.id])).map((e) => ({ id: e.id, label: e.label }));
  }

  // その回のその問の主な論点(なければ null)
  function pastTheme(examId, no) {
    const f = data();
    if (!f || !plain(f.past) || typeof examId !== `string` || !hasOwn(f.past, examId) || !Array.isArray(f.past[examId])) return null;
    if (!Number.isInteger(no) || no < 1 || no > KK_MAX) return null;
    const id = f.past[examId][no - 1];
    return typeof id === `string` ? theme(id) : null;
  }

  // 保存した記録(壊れた行は読まない)
  function kakomonLog() {
    let v = null;
    try { v = Storage.get(KK_KEY, {}); } catch (e) { v = {}; }
    const out = {};
    if (!plain(v)) return out;
    Object.keys(v).forEach((k) => {
      const m = /^([^#]+)#(\d{1,2})$/.exec(k);
      const r = v[k];
      if (!m || !plain(r) || typeof r.ok !== `boolean`) return;
      const no = Number(m[2]);
      if (no < 1 || no > KK_MAX) return;
      out[k] = { ok: r.ok, at: typeof r.at === `string` ? r.at : ``, t: Number.isFinite(r.t) ? r.t : 0, c: cnt(r.c), w: cnt(r.w) };
    });
    return out;
  }

  // 記録する(同じ問は最後の結果で上書きし、正解・不正解の回数も数える)。戻り値 { key, exam, no, ok, theme } / 記録できなければ null
  function logKakomon(examId, no, ok) {
    const n = Number(no);
    const ex = pastExams().find((e) => e.id === examId);
    if (!ex || !Number.isInteger(n) || n < 1 || n > KK_MAX || typeof ok !== `boolean`) return null;
    const key = `${examId}#${n}`;
    const log = kakomonLog();
    const prev = log[key] || { c: 0, w: 0 };
    log[key] = { ok, at: window.DateUtil ? DateUtil.today() : ``, t: Date.now(), c: prev.c + (ok ? 1 : 0), w: prev.w + (ok ? 0 : 1) };
    if (!Storage.set(KK_KEY, log)) return null;
    try { window.dispatchEvent(new CustomEvent(`kakomon:change`, { detail: { key } })); } catch (e) { /* 知らせられなくても記録は残る */ }
    return { key, exam: ex, no: n, ok, theme: pastTheme(examId, n) };
  }

  function unlogKakomon(key) {
    const log = kakomonLog();
    if (!hasOwn(log, key)) return false;
    delete log[key];
    Storage.set(KK_KEY, log);
    try { window.dispatchEvent(new CustomEvent(`kakomon:change`, { detail: { key, removed: true } })); } catch (e) { /* 無視 */ }
    return true;
  }

  // 新しい順の記録 [{ key, exam, no, ok, at, c, w, theme }](n 件まで)
  function kakomonRecent(n) {
    const log = kakomonLog();
    const exams = pastExams();
    const list = Object.keys(log).map((key) => {
      const [id, no] = key.split(`#`);
      const ex = exams.find((e) => e.id === id) || { id, label: id };
      return Object.assign({ key, exam: ex, no: Number(no), theme: pastTheme(id, Number(no)) }, log[key]);
    }).sort((a, b) => (b.t - a.t) || (a.key < b.key ? -1 : 1));
    return typeof n === `number` ? list.slice(0, n) : list;
  }

  // 4択(○×の文)がテーマに入るか
  function inTheme(quizId, themeId) {
    const t = themeOfQuiz(quizId);
    if (!t) return false;
    if (themeId === MONTH_ID) {
      const c = monthCurrent();
      return !!c && c.themeIds.includes(t.id);
    }
    return t.id === themeId;
  }

  // 4択問題のテーマ(○×の文の id は # の前が元の4択)
  function themeOfQuiz(id) {
    const ix = index();
    if (!ix || typeof id === `undefined` || id === null) return null;
    const qid = String(id).split(`#`)[0];
    return ix.quizOf[qid] || null;
  }

  function rankOfQuiz(id) {
    const t = themeOfQuiz(id);
    return t ? t.rank : null;
  }

  function themeOfBasic(id) {
    const ix = index();
    return ix && typeof id === `string` && ix.byBasic[id] ? ix.byBasic[id] : null;
  }

  function rankOfBasic(id) {
    const t = themeOfBasic(id);
    return t ? t.rank : null;
  }

  function themesBySection(topicId, section) {
    return themes().filter((t) => t.topicId === topicId && (section == null || t.section === section));
  }

  const rankNo = (r) => (RANKS.includes(r) ? RANKS.indexOf(r) : RANKS.length);
  // 並び: ランクの高い順 → 出た回数の多い順 → 主な論点の問題数の多い順 → データの順
  function byRank(a, b) {
    return (rankNo(a.rank) - rankNo(b.rank)) || ((Number(b.hits) || 0) - (Number(a.hits) || 0)) || ((Number(b.questions) || 0) - (Number(a.questions) || 0));
  }

  // 小見出しの中でいちばん高いランクのテーマ(小見出しの名前が同じテーマと、小見出しの基礎知識を含むテーマから)
  function sectionBest(topicId, section, basicIds) {
    const ix = index();
    if (!ix) return null;
    const set = new Set();
    ix.list.forEach((t) => { if (t.topicId === topicId && t.section === section) set.add(t); });
    (Array.isArray(basicIds) ? basicIds : []).forEach((b) => { if (ix.byBasic[b]) set.add(ix.byBasic[b]); });
    const list = Array.from(set).filter((t) => RANKS.includes(t.rank)).sort(byRank);
    return list[0] || null;
  }

  // ランクの札。見た目は「頻出A」「頻出B」(C は出ることが少ない論点なので「頻度C」)、読み上げは「出題頻度A(令和7年度までの12回中11回)」
  // (回数が分かるときだけ回数も)
  // opts: { hits, total, cls(足すクラス), prefix(読み上げの前置き。例「この中で最も高いランクは」)}
  function chipHtml(rank, opts) {
    if (!RANKS.includes(rank)) return ``;
    const o = opts || {};
    const tot = Number(o.total);
    const hits = Number(o.hits);
    // 数えた回のうち最も新しい回の名前(令和8年度の試験はまだ数えていないので「直近」とは言わない)
    const i = tot > 0 && Number.isFinite(hits) ? info() : null;
    const upto = i && i.last && i.last.label ? `${i.last.label}までの` : ``;
    const label = `出題頻度${rank}${tot > 0 && Number.isFinite(hits) ? `(${upto}${tot}回中${hits}回)` : ``}`;
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    return `<span class="freq-chip is-${rank.toLowerCase()}${o.cls ? ` ${esc(o.cls)}` : ``}" data-rank="${rank}" title="${label}"><span aria-hidden="true">${rank === `C` ? `頻度` : `頻出`}${rank}</span><span class="sr-only">${o.prefix ? esc(o.prefix) : ``}${label}</span></span>`;
  }

  function chipFor(t, opts) {
    if (!t) return ``;
    return chipHtml(t.rank, Object.assign({ hits: t.hits, total: total() }, opts || {}));
  }

  // テーマの4択問題(今ある問題だけ)
  function quizIdsOf(themeId) {
    if (themeId === MONTH_ID) {
      const c = monthCurrent();
      return c ? c.themeIds.reduce((a, id) => a.concat(quizIdsOf(id)), []) : [];
    }
    const ix = index();
    return ix && ix.quizzes[themeId] ? ix.quizzes[themeId].slice() : [];
  }

  // ○×で出せる文(QuizEngine.allStatements)のテーマごとの数と、文の id の集まり
  function statementInfo() {
    const ix = index();
    if (!ix) return null;
    const QE = window.QuizEngine;
    const all = QE && typeof QE.allStatements === `function` ? QE.allStatements() : null;
    if (!Array.isArray(all)) return null;
    if (ix.stmts && ix.stmts.n === all.length && ix.stmts.first === all[0]) return ix.stmts;
    const count = Object.create(null);
    const ids = new Set();
    all.forEach((s) => {
      if (!s || typeof s.id !== `string`) return;
      ids.add(s.id);
      const t = ix.quizOf[s.quizId];
      if (t) count[t.id] = (count[t.id] || 0) + 1;
    });
    ix.stmts = { n: all.length, first: all[0], count, ids };
    return ix.stmts;
  }

  function statementCountOf(themeId) {
    if (themeId === MONTH_ID) {
      const c = monthCurrent();
      return c ? c.themeIds.reduce((n, id) => n + statementCountOf(id), 0) : 0;
    }
    const si = statementInfo();
    return si && si.count[themeId] ? si.count[themeId] : 0;
  }

  function matchLevel(quizId, level) {
    const ranks = LEVEL_RANKS[level];
    if (!ranks) return true;
    return ranks.includes(rankOfQuiz(quizId));
  }

  // ---- 成績 ----
  const cnt = (v) => (typeof v === `number` && Number.isFinite(v) && v > 0 ? v : 0);
  const blank = () => ({ answered: 0, correct: 0, rate: 0, mc: { answered: 0, correct: 0 }, ox: { answered: 0, correct: 0 }, kk: { answered: 0, correct: 0 } });

  function masteryAll() {
    const ix = index();
    const out = Object.create(null);
    if (!ix) return out;
    ix.list.forEach((t) => { out[t.id] = blank(); });
    const read = (k) => {
      try { const v = Storage.get(k, {}); return plain(v) ? v : {}; } catch (e) { return {}; }
    };
    const hist = read(`quizHistory`);
    Object.keys(ix.quizzes).forEach((tid) => {
      const m = out[tid];
      ix.quizzes[tid].forEach((qid) => {
        const v = hasOwn(hist, qid) ? hist[qid] : null;
        if (v !== `ok` && v !== `ng`) return;
        m.mc.answered += 1;
        if (v === `ok`) m.mc.correct += 1;
      });
    });
    // ○×は、いま出せる文の記録だけ(○×の画面・弱点分析と同じ。回数が数値のものだけ)
    const ox = read(`oxStats`);
    const si = statementInfo();
    Object.keys(ox).forEach((sid) => {
      const v = ox[sid];
      if (!plain(v)) return;
      const c = cnt(v.c);
      const w = cnt(v.w);
      if (!(c + w) || (si && !si.ids.has(sid))) return;
      const t = ix.quizOf[sid.split(`#`)[0]];
      if (!t) return;
      const m = out[t.id];
      m.ox.answered += 1;
      if (typeof v.lastOk === `boolean` ? v.lastOk : w === 0) m.ox.correct += 1;
    });
    // v16: 過去問の結果の記録(問ごとの最後の結果を、その問の主な論点へ)
    const kk = kakomonLog();
    Object.keys(kk).forEach((key) => {
      const [exam, no] = key.split(`#`);
      const t = pastTheme(exam, Number(no));
      if (!t || !out[t.id]) return;
      out[t.id].kk.answered += 1;
      if (kk[key].ok) out[t.id].kk.correct += 1;
    });
    Object.keys(out).forEach((id) => {
      const m = out[id];
      m.answered = m.mc.answered + m.ox.answered + m.kk.answered;
      m.correct = m.mc.correct + m.ox.correct + m.kk.correct;
      m.rate = m.answered ? m.correct / m.answered : 0;
    });
    return out;
  }

  function mastery(themeId) {
    const all = masteryAll();
    if (themeId === MONTH_ID) {
      const c = monthCurrent();
      const m = blank();
      (c ? c.themeIds : []).forEach((id) => {
        const x = all[id];
        if (!x) return;
        [`mc`, `ox`, `kk`].forEach((k) => { m[k].answered += x[k].answered; m[k].correct += x[k].correct; });
      });
      m.answered = m.mc.answered + m.ox.answered + m.kk.answered;
      m.correct = m.mc.correct + m.ox.correct + m.kk.correct;
      m.rate = m.answered ? m.correct / m.answered : 0;
      return m;
    }
    return all[themeId] || blank();
  }

  // 頻出A(opts.rank)で、解いた数が下限以上のテーマを正解率の低い順に { theme, m }
  function weakThemes(opts) {
    const o = opts || {};
    const rank = o.rank || `A`;
    const min = Number.isFinite(o.min) ? o.min : MIN_ANSWERED;
    const all = o.mastery || masteryAll();
    const list = themes()
      .filter((t) => t.rank === rank && (!o.cat || t.cat === o.cat))
      .map((t) => ({ theme: t, m: all[t.id] || blank() }))
      .filter((x) => x.m.answered >= min && (x.m.answered > 0))
      .sort((a, b) => (a.m.rate - b.m.rate) || byRank(a.theme, b.theme));
    return typeof o.limit === `number` ? list.slice(0, o.limit) : list;
  }

  // まだあまり解いていない(解いた数が下限未満)、よく出るテーマ(ランク → 出た回数の順)
  function freshThemes(opts) {
    const o = opts || {};
    const min = Number.isFinite(o.min) ? o.min : MIN_ANSWERED;
    const all = o.mastery || masteryAll();
    const list = themes()
      .filter((t) => (!o.rank || t.rank === o.rank) && (!o.cat || t.cat === o.cat) && (all[t.id] || blank()).answered < min)
      .sort(byRank)
      .map((t) => ({ theme: t, m: all[t.id] || blank() }));
    return typeof o.limit === `number` ? list.slice(0, o.limit) : list;
  }

  // 学ぶ目的・目標の試験が宅建士試験か(目標の試験 → 学ぶ目的の順に見る。どちらもなければ true)
  function forTakken() {
    try {
      const S = window.Stats;
      const t = S && S.primaryTarget ? S.primaryTarget() : null;
      if (t && S.examType && S.examType(t.examTypeId)) return t.examTypeId === `takken`;
      const p = S && S.getProfile ? S.getProfile() : null;
      return !p || p.goal === `takken`;
    } catch (e) { return true; }
  }

  // ---- 今日のメニュー(js/recommend.js)から ----
  // 頻出Aのテーマの優先の順: (opts.cat の分野)→ 解いた数が下限以上で正解率が低い(正解率の低い順)→
  // まだあまり解いていない → できている(正解率8割以上。正解率の低い順)。
  // まだあまり解いていないテーマの中は、opts.topics(読む順のトピック)があればトピック → 基礎知識の読む順
  // (はじめての人に、トピックの途中の項目から勧めないため)、なければ出た回数の多い順
  function menuOrder(opts) {
    const o = opts || {};
    const all = masteryAll();
    const I = window.AppIndex;
    const group = (m) => (m.answered >= MIN_ANSWERED ? (m.rate < GOOD_RATE ? 0 : 2) : 1);
    const topics = Array.isArray(o.topics) ? o.topics : null;
    const pos = (t) => {
      const ti = topics.indexOf(t.topicId);
      const order = I && I.topicBasicOrder && Array.isArray(I.topicBasicOrder[t.topicId]) ? I.topicBasicOrder[t.topicId] : [];
      const bi = Math.min.apply(null, (Array.isArray(t.basicIds) ? t.basicIds : []).map((b) => order.indexOf(b)).filter((x) => x >= 0).concat([1e6]));
      return (ti < 0 ? 1e3 : ti) * 1e7 + bi;
    };
    const fresh = (a, b) => (topics ? pos(a) - pos(b) : 0) || byRank(a, b);
    return themes()
      .filter((t) => t.rank === `A`)
      .map((t, i) => ({ t, m: all[t.id] || blank(), i }))
      .sort((a, b) => ((o.cat ? (a.t.cat === o.cat ? 0 : 1) - (b.t.cat === o.cat ? 0 : 1) : 0))
        || (group(a.m) - group(b.m))
        || (group(a.m) === 1 ? fresh(a.t, b.t) : a.m.rate - b.m.rate)
        || (a.i - b.i));
  }

  function isLearned(bp, id) {
    return !!(plain(bp[id]) && bp[id].learned);
  }

  function menuPick(kind, opts) {
    if (!ready()) return null;
    const o = opts || {};
    // v15: 月ごとの範囲がオンなら、今月の範囲のテーマだけ(プランの並び順。基礎知識は読み終えていないものから)
    const mc = monthCurrent();
    const all0 = mc ? masteryAll() : null;
    const order = mc ? mc.themes.map((t, i) => ({ t, m: all0[t.id] || blank(), i })) : menuOrder(o);
    if (mc && kind === `ox`) {
      const min = Number(o.min) || 1;
      return statementCountOf(MONTH_ID) >= min ? { nav: `#ox/freq/${MONTH_ID}/${o.count || 10}`, name: `今月の範囲`, theme: monthTheme() } : null;
    }
    if (kind === `basic`) {
      let bp = {};
      try { bp = Storage.get(`basicsProgress`, {}); } catch (e) { bp = {}; }
      if (!plain(bp)) bp = {};
      const I = window.AppIndex;
      for (const x of order) {
        const t = x.t;
        const ids = Array.isArray(t.basicIds) ? t.basicIds : [];
        // トピックの読む順(小見出しの順)にそろえる
        const topicOrder = I && I.topicBasicOrder && Array.isArray(I.topicBasicOrder[t.topicId]) ? I.topicBasicOrder[t.topicId] : [];
        const sorted = ids.slice().sort((a, b) => {
          const ia = topicOrder.indexOf(a);
          const ib = topicOrder.indexOf(b);
          return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
        });
        const next = sorted.find((id) => !isLearned(bp, id) && I && I.termsById && I.termsById[id] && I.topicsById && I.topicsById[t.topicId]);
        if (next) return { topicId: t.topicId, basicId: next, theme: t };
      }
      return null;
    }
    if (kind === `ox`) {
      const min = Number(o.min) || 1;
      const x = order.find((y) => statementCountOf(y.t.id) >= min);
      return x ? { nav: `#ox/freq/${encodeURIComponent(x.t.id)}/${o.count || 10}`, name: x.t.name, theme: x.t } : null;
    }
    return null;
  }

  return {
    RANKS, CATS, LEVELS, LEVEL_LABELS, MIN_ANSWERED,
    ready, info, total, minHits, examLabel, themes, theme, themeOfQuiz, rankOfQuiz, themeOfBasic, rankOfBasic, themesBySection, sectionBest, byRank,
    chipHtml, chipFor, quizIdsOf, statementCountOf, matchLevel, mastery, masteryAll, weakThemes, freshThemes, forTakken, menuPick,
    pastExams, pastTheme, logKakomon, unlogKakomon, kakomonRecent, kakomonCount: () => Object.keys(kakomonLog()).length,
    MONTH_ID, MONTH_PLANS, MONTH_GOAL, monthPlan, monthOn, setMonthOn, monthCurrent, monthStatus, monthTermIds, monthTheme, inTheme,
  };
})();
