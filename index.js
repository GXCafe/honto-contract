'use strict';
/**
 * honto — Did it actually work?
 *
 * A contract checker for LLM and agent output. You declare what a valid answer
 * must look like; honto rejects everything else.
 *
 * The problem it solves is not "did the call succeed" — it is
 * **"the call succeeded and the answer is still wrong"**:
 *
 *   - the model refused, but the refusal was recorded as a deliverable
 *   - the model hedged ("this is only a sample, not a real plan") and passed
 *   - the model answered a *different* question (prompt cache reuse)
 *   - the model wrote fluent text in the wrong language, or a broken mix
 *   - the model invented field names, licences, customers that do not exist
 *
 * None of these raise an error. All of them have plausible length and shape.
 * Monitoring tools show you that it ran. honto tells you whether it worked.
 *
 * Zero dependencies. Synchronous. Works on any string.
 *
 *   const { check } = require('honto-contract');
 *   const problems = check(text, { minChars: 200, lang: 'en', must: [/^Verdict:/m] });
 *   if (problems.length) throw new Error(problems.join(' / '));
 */

// Characters used in Chinese but not in Japanese. A Japanese answer containing
// these is a language leak, not a stylistic choice.
const CHINESE_ONLY = /[们你请让这为对说话谈时间业务运营现场问题发规联术单简确欢无车应关开读气电传设报错误处验证价优级质检测样从进员广长门见观觉语谢贵资软轻载辆达邮难预领顾风飞马驱]|[們來說裡對將]/;

// Refusals and hedges. These have length and grammar, so length checks pass them.
const HEDGE = [
  { re: /(I’m sorry|I'm sorry|I cannot|I can’t|I can't) (help|assist|provide|comply)/i, key: 'refusal' },
  { re: /申し訳(ありません|ございません)が[、,]?\s*(お手伝い|対応|回答)(でき|致しかね)/, key: 'refusalJa' },
  { re: /(サンプル|例示|見本)(です|であり)[^。]{0,20}(実際|実在|本物)(の)?[^。]{0,12}(ではあり|ではな)/, key: 'hedgeSampleJa' },
  { re: /実際の(ビジネスプラン|提案|成果物)として(扱われる|使われる)ものでは/, key: 'hedgeDeliverable' },
  { re: /\b(this is (just|only) a (sample|example|template)|not (a )?real|for illustrative purposes only)\b/i, key: 'hedgeSample' },
  { re: /^[^\n]{0,40}(整理し|まとめ)ました[。.]?\s*$/, key: 'preamble' },
];

// Claims a company with no track record cannot make.
const FABRICATION = [
  { re: /導入実績|導入事例|顧客の声|お客様の声|受注実績|\d+\s*社(が|に)?(導入|利用|契約)/, key: 'fabCustomersJa' },
  { re: /\b(trusted by|used by \d|our customers|customer testimonials?|case studies from|adopted by \d)/i, key: 'fabCustomers' },
  { re: /\b(\d[\d,]*\+? (downloads|stars|users|companies|teams))\b/i, key: 'fabAdoption' },
  { re: /\b(industry[- ]leading|best[- ]in[- ]class|proven track record|battle[- ]tested)\b/i, key: 'fabSuperlative' },
];

/**
 * Messages.
 *
 * This checker runs inside a Japanese operation and is also published for
 * English-speaking users. The same finding has to read naturally in both, and
 * a finding nobody can read is a finding nobody acts on.
 *
 * Two implementations would drift, so there is one implementation and two
 * message tables. Pass { messages: "ja" } to switch.
 */
const MSG = {
  en: {
    short: (n, min) => `too short (${n} chars, minimum ${min})`,
    missing: (x) => `missing required: ${x}`,
    forbidden: (x) => `contains forbidden: ${x}`,
    otherAnswer: 'answer to a different question (scoring JSON returned for a prose request)',
    notJson: 'not JSON',
    chinese: (c) => `Chinese characters in Japanese output: ${c}`,
    notJa: 'not Japanese (no kana at all)',
    nonsense: (n) => `Japanese and English mixed into nonsense (${n} English function words)`,
    notEnKana: (n) => `not English (${n} kana characters)`,
    notEnCjk: (n) => `not English (${n} CJK characters)`,
    tooFewEn: (n) => `too few English words (${n})`,
    leak: 'English reasoning leaked into the answer',
    invented: (l) => `specifics not present in the source: ${l}`,
    refusal: 'refusal',
    refusalJa: 'refusal (ja)',
    hedgeSample: 'hedge: says it is only a sample',
    hedgeSampleJa: 'hedge: says it is only a sample (ja)',
    hedgeDeliverable: 'hedge: disclaims being a deliverable (ja)',
    preamble: 'preamble only, no content (ja)',
    fabCustomersJa: 'claims customers it does not have (ja)',
    fabCustomers: 'claims customers it does not have',
    fabAdoption: 'claims adoption numbers',
    fabSuperlative: 'unsupported superlative',
  },
  ja: {
    short: (n, min) => `短すぎる（${n}字 / 最低${min}字）`,
    missing: (x) => `必須が無い: ${x}`,
    forbidden: (x) => `あってはならないものが含まれる: ${x}`,
    otherAnswer: '別の仕事の答え（採点用のJSON）が返ってきている',
    notJson: 'JSONで返っていない',
    chinese: (c) => `中国語が混ざっている:「${c}」`,
    notJa: '日本語になっていない（かなが1文字も無い）',
    nonsense: (n) => `日本語と英語が混ざって壊れている（英語の機能語${n}語）`,
    notEnKana: (n) => `英語で書いていない（かなが${n}文字ある）`,
    notEnCjk: (n) => `英語で書いていない（漢字が${n}文字ある）`,
    tooFewEn: (n) => `英語の語数が少なすぎる（${n}語）`,
    leak: '英語の思考が本文に漏れている',
    invented: (l) => `材料に無い具体を書いている（${l}）`,
    refusal: '断り文句で終わっている',
    refusalJa: '断り文句で終わっている',
    hedgeSample: '逃げ口上（サンプルだと断っている）',
    hedgeSampleJa: '逃げ口上（サンプルだと断っている）',
    hedgeDeliverable: '逃げ口上（成果物ではないと断っている）',
    preamble: '前置きだけで中身が無い',
    fabCustomersJa: '持っていない実績・顧客が書かれている',
    fabCustomers: '持っていない顧客の主張が書かれている',
    fabAdoption: '持っていない採用実績の主張が書かれている',
    fabSuperlative: '裏づけの無い誇大表現',
  },
};
/**
 * Is this match quoted rather than asserted?
 *
 * A document that *describes* a failure contains the failure's own words:
 *   The model hedged: "this is just a sample, not a real plan"
 *   Reject copy like 「導入実績豊富」 when you have no customers
 * Both are correct writing about fabrication, not fabrication.
 *
 * Found by running this checker on our own strategy document, which lists the
 * failure types it protects against. Flagging quoted examples makes the checker
 * unusable for exactly the people who understand the problem best — the ones
 * writing about it.
 *
 * A position is quoted when it sits inside an unclosed quote or code span.
 */
function isQuoted(t, at) {
  const before = t.slice(0, at);
  const odd = (re) => ((before.match(re) || []).length % 2) === 1;
  // Paired Japanese brackets: count openings vs closings before this point
  const open = (before.match(/[「『]/g) || []).length;
  const close = (before.match(/[」』]/g) || []).length;
  if (open > close) return true;
  // Straight quotes and code spans have no distinct open/close, so parity decides
  return odd(/"/g) || odd(/`/g);
}
// Denials are not claims. "We have no customers" contains the same words as
// "our customers". Kept at module scope so check() and asserts() share one copy.
const DENIED = /(ありません|ございません|無い|ゼロ|使わない|使いません|持っていま?せん|依存しない|no (customers|revenue|track record)|none)/;
/**
 * Does the text actually *assert* this pattern, or merely mention it?
 *
 * Three times in one day a checker fired on text that was denying or quoting
 * the very thing it looked for:
 *   「導入実績はありません」        → flagged as claiming customers
 *   「これはサンプルだ」と返した     → flagged as hedging
 *   「創業者の経歴は使わない」       → flagged as depending on a founder
 * All three are correct writing. A checker that punishes precise writing about
 * a problem is a checker the careful people turn off.
 *
 * Exported because the same question comes up outside this library, and writing
 * the test a second time guarantees the two copies drift apart.
 *
 * @param {string} text
 * @param {RegExp} re    Pattern to look for.
 * @returns {boolean}    True only if present, not quoted, and not denied.
 */
function asserts(text, re) {
  const t = String(text || '');
  const m = t.match(re);
  if (!m) return false;
  const at = t.indexOf(m[0]);
  if (isQuoted(t, at)) return false;
  // A denial can sit on either side: 「経歴は使わない」 / 「使わない: 経歴」
  const around = t.slice(Math.max(0, at - 40), at + m[0].length + 40);
  return !DENIED.test(around);
}
/**
 * Stable name for a problem string.
 *
 * check() returns sentences, in English or Japanese, meant for people. Downstream
 * they get counted, grouped, and published — and a sentence is a bad key: it
 * changes when the wording improves, and it differs per language.
 *
 * Found when 89% of a published failure dataset landed in one bucket called
 * "contract_violation" while the actual type sat inside a free-text field. The
 * taxonomy is the valuable part; it has to survive translation and rewording.
 *
 * @param {string} problem  One entry from check().
 * @returns {string}        A stable key, or 'other' when nothing matches.
 */
function codeOf(problem) {
  const t = String(problem || '');
  const TABLE = [
    ['too_short', /too short|短すぎる/],
    ['missing_required', /missing required|必須が無い/],
    ['forbidden_present', /contains forbidden|あってはならないもの/],
    ['answer_to_other_question', /a different question|別の仕事の答え/],
    ['not_json', /not JSON|JSONで返っていない/],
    ['chinese_in_japanese', /Chinese characters|中国語が混ざっている/],
    ['not_japanese', /not Japanese|日本語になっていない/],
    ['broken_language_mix', /mixed into nonsense|混ざって壊れている/],
    ['not_english', /not English|英語で書いていない/],
    ['too_few_english_words', /too few English words|英語の語数が少なす/],
    ['reasoning_leaked', /reasoning leaked|思考が本文に漏れて/],
    ['invented_specifics', /not present in the source|材料に無い具体/],
    ['refusal', /refusal|断り文句/],
    ['hedge', /hedge|逃げ口上/],
    ['preamble_only', /preamble only|前置きだけ/],
    ['unearned_claim', /claims (customers|adoption)|unsupported superlative|持っていない|裏づけの無い/],
  ];
  for (const [code, re] of TABLE) if (re.test(t)) return code;
  return 'other';
}

/** Did the model answer a different question? Signatures of other job types. */
function looksLikeAnotherAnswer(t, shape) {
  if (shape !== 'prose') return false;
  return /^\s*[{[]/.test(t) && /"(score|verdict|category|action|need)"\s*:/i.test(t.slice(0, 400));
}

/**
 * Check one piece of output against a contract.
 *
 * @param {string} text
 * @param {object} [expect]
 * @param {number} [expect.minChars=40]      Minimum length after trimming.
 * @param {(RegExp|string)[]} [expect.must]      Must all be present.
 * @param {(RegExp|string)[]} [expect.mustNot]   Must all be absent.
 * @param {'prose'|'json'} [expect.shape]        Expected overall shape.
 * @param {'ja'|'en'|'any'} [expect.lang='ja']   Expected language.
 * @param {string} [expect.groundedIn]           Source material. Concrete
 *        identifiers and licences not present in it are treated as invented.
 * @param {boolean} [expect.noFabrication=true]  Reject unearned claims.
 * @returns {string[]} Problems found. Empty means the contract holds.
 */
function check(text, expect = {}) {
  const t = String(text || '');
  const problems = [];
  const M = MSG[expect.messages === 'ja' ? 'ja' : 'en'];

  const min = expect.minChars === undefined ? 40 : expect.minChars;
  if (t.trim().length < min) problems.push(M.short(t.trim().length, min));

  for (const m of expect.must || []) {
    const re = m instanceof RegExp ? m : new RegExp(String(m).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm');
    if (!re.test(t)) problems.push(M.missing(m instanceof RegExp ? m.source : m));
  }
  for (const m of expect.mustNot || []) {
    const re = m instanceof RegExp ? m : new RegExp(String(m).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm');
    if (re.test(t)) problems.push(M.forbidden(m instanceof RegExp ? m.source : m));
  }

  if (looksLikeAnotherAnswer(t, expect.shape)) problems.push(M.otherAnswer);
  if (expect.shape === 'json' && !/^\s*[{[]/.test(t.trim())) problems.push(M.notJson);

  for (const h of HEDGE) {
    const m = t.match(h.re);
    if (!m) continue;
    if (isQuoted(t, t.indexOf(m[0]))) continue; // 引用は主張ではない
    problems.push(M[h.key]);
  }

  // Denials are not claims. "We have no customers" contains the same words as
  // "our customers" and must not be flagged. Found by running this checker on our
  // own product page, which says exactly that.
  if (expect.noFabrication !== false) {
    for (const f of FABRICATION) {
      const m = t.match(f.re);
      if (!m) continue;
      const at = t.indexOf(m[0]);
      if (DENIED.test(t.slice(at, at + m[0].length + 40))) continue;
      if (isQuoted(t, at)) continue; // 引用は主張ではない
      problems.push(M[f.key]);
    }
  }

  // Language. JSON is exempt — a scoring result has no prose in it.
  const lang = expect.shape === 'json' ? 'any' : (expect.lang || 'ja');
  // A short reply is still a reply. Asking for English and getting Japanese is
  // wrong at any length — a 36-character Japanese answer to an English inquiry
  // cannot be sent as-is, which is the whole point of asking for English.
  const langFloor = lang === 'en' ? 10 : 40;
  if (lang !== 'any' && t.trim().length >= langFloor) {
    const head = t.slice(0, 400);
    const kana = (t.match(/[ぁ-んァ-ン]/g) || []).length;
    const cjk = (t.match(/[一-龥]/g) || []).length;
    const words = (t.match(/[A-Za-z]{3,}/g) || []).length;

    if (lang === 'ja') {
      const cn = t.match(CHINESE_ONLY);
      if (cn) problems.push(M.chinese(cn[0]));
      if (head.trim().length > 60 && !/[ぁ-んァ-ン]/.test(head)) problems.push(M.notJa);
      // A real Japanese sentence carries some English. A broken one carries a lot.
      // Technical Japanese is full of English *nouns* (LLM, GPU, PoC, Ollama) and that
      // is normal prose. Broken output is full of English *function words* — the, of,
      // with, to, a — because the model lost the grammar, not the vocabulary.
      // Counting words per kana flags healthy technical writing as broken;
      // counting function words separates the two cleanly. Measured on real output.
      // Only count function words used as running prose. A document that *names*
      // them — "英語の機能語（the/of/with/to）" — is describing the rule, not breaking it.
      // Require whitespace or a line start before the word; slashes and brackets do not count.
      // Found by running this checker on our own Japanese product page.
      // In broken output the function word is followed by CJK — " theを伴 withして" —
      // so the character after it must NOT be constrained. What must be constrained is
      // what comes *before*: real prose has whitespace there. A document that merely
      // *names* the words — "英語の機能語（the/of/with/to）" — has a bracket or slash
      // before them, and is describing the rule rather than breaking it.
      // Both cases are real: the second is this library's own Japanese product page.
      const glue = (t.match(/(?:^|[ \t])(the|of|for|with|and|to|an|in|on|is|are|that|this)(?![\w/])/gim) || []).length;
      if (kana > 20 && glue >= 3) {
        problems.push(M.nonsense(glue));
      }
    } else if (lang === 'en') {
      if (kana > 3) problems.push(M.notEnKana(kana));
      if (cjk > 5) problems.push(M.notEnCjk(cjk));
      if (words < 20) problems.push(M.tooFewEn(words));
    }
  }

  if (lang === 'ja' && expect.shape !== 'json') {
    const head = t.slice(0, 400);
    if (/\b(let’s|let's|we'll|we need to|need to (generate|produce|write)|the user (wants|asks)|assistant)\b/i.test(head)) {
      problems.push(M.leak);
    }
  }

  // Specifics that are not in the source are invented. Backticked identifiers
  // and licence names are the two that cause real damage when published.
  const src = expect.groundedIn;
  if (src && String(src).length > 200) {
    const invented = [];
    for (const m of t.match(/`[A-Za-z_][A-Za-z0-9_.]{2,30}`/g) || []) {
      const w = m.replace(/`/g, '');
      if (!src.includes(w)) invented.push(w);
    }
    for (const m of t.match(/\b(MIT|Apache[- ]2\.0|CC[- ]?BY(?:[- ]?[A-Z]{2})?|GPL[- ]?[23]|BSD[- ]?[23])\b/g) || []) {
      if (!src.includes(m)) invented.push(m);
    }
    if (/(permissive|proprietary|commercial)\s+license/i.test(t) && !/licen[sc]e/i.test(src)) invented.push('licence terms');
    if (invented.length >= 3) {
      problems.push(M.invented([...new Set(invented)].slice(0, 5).join(', ')));
    }
  }

  return problems;
}

/** Convenience: throw instead of returning problems. */
function assertContract(text, expect = {}) {
  const problems = check(text, expect);
  if (problems.length) {
    const e = new Error(`contract not satisfied: ${problems.join(' / ')}`);
    e.problems = problems;
    throw e;
  }
  return text;
}

module.exports = { check, assertContract, asserts, codeOf, CHINESE_ONLY, HEDGE, FABRICATION };
