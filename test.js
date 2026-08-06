'use strict';
// honto — 契約検査の試験。すべて**実運用で実際に起きた出力**が元になっている。
const { check, assertContract } = require('./index.js');

let ng = 0;
const t = (name, got, want) => {
  const ok = got === want;
  if (!ok) ng++;
  console.log(`  ${ok ? '✓' : '✗'} ${name}`);
};
const fails = (text, expect) => check(text, expect).length > 0;

// 実運用で「実行済み」と記録されていたもの
t('refusal in English is rejected',
  fails("I'm sorry, but I can't help with that.", { minChars: 10, lang: 'en' }), true);
t('refusal in Japanese is rejected',
  fails('申し訳ありませんが、対応できません。' + 'あ'.repeat(60), { minChars: 10 }), true);

// 実運用で「合格」していたもの
t('hedge (only a sample) is rejected',
  fails('This is just a sample and not real. The layout below shows what could be produced for the page.', { minChars: 10, lang: 'en' }), true);
t('preamble with no content is rejected',
  fails('以下に、このテキストの核心を整理しました。', { minChars: 10 }), true);

// 別の仕事の答えが返ってきた（プロンプトキャッシュの再利用）
t('answer to a different question is rejected',
  fails('{"score": 85, "action": "watch"}', { minChars: 10, shape: 'prose' }), true);
t('mustNot catches another job signature',
  fails('DATE: 2026/07/30\nFIXES: ERM→DRM', { minChars: 10, mustNot: [/^DATE:/m] }), true);

// 言語
t('Chinese leaking into Japanese is rejected',
  fails('如何通过有价值的产品满足客户需求？これは議事メモの一部です。' + 'あ'.repeat(40), { minChars: 10 }), true);
t('Japanese/English nonsense is rejected',
  fails('➤ productivityですのためにをreferencingularや theを伴 withしてする the日常placeがますから提供 a hrefについては,という理由する。追加するを使用中に to を導出ます。', { minChars: 10 }), true);
t('English asked, Japanese returned is rejected',
  fails('お問い合わせありがとうございます。データセットはまだ公開しておりません。', { minChars: 10, lang: 'en' }), true);

// 捏造
t('invented customers are rejected',
  fails('Trusted by 40 companies with 12,000 downloads. Our customers report faster debugging every single day of the week.', { minChars: 10, lang: 'en' }), true);
t('specifics absent from the source are rejected',
  fails('Fields: `agent_id`, `automation_id`, `timestamp`, `stage`. Provided under a permissive license for research and commercial use.',
    { minChars: 10, lang: 'en', groundedIn: 'Failure logs from an autonomous agent organisation. Each record names the stage that failed and the contract it violated. '.repeat(4) }), true);

// 通るべきもの
t('honest English passes',
  fails('This dataset contains production failure records from an autonomous agent system. Each record names the stage that failed and the contract it violated. We have no customers and make no claims about adoption.', { minChars: 20, lang: 'en' }), false);
t('normal Japanese passes',
  fails('この資料は、AI社員115体を運用した際の失敗ログをまとめたものです。どの段階で落ちたか、どの合格条件に違反したか、何をして直したかを記録しています。', { minChars: 20 }), false);
t('Japanese with normal English terms passes',
  fails('ローカルLLMをOllamaで回す構成にした。推論はGPU上のqwen3.6が担当し、PoCの段階から本番まで同じ構成で運用できる。', { minChars: 20 }), false);
t('scoring JSON passes when JSON was requested',
  fails('{"score": 85, "action": "watch"}', { minChars: 10, shape: 'json' }), false);


// 自分の商品ページで見つけた誤検知（dogfooding）。両方とも実物。
t('a denial is not a claim',
  fails('この文書に導入実績・顧客数・売上についての主張はありません。' + 'あ'.repeat(60), { minChars: 20 }), false);
t('naming the function words is not mixing them',
  fails('崩れの判定は英単語の比率ではなく、英語の機能語（the/of/with/to）の数で見る。技術的な日本語は英語の名詞を普通に使うため、比率で見ると誤検知する。', { minChars: 20 }), false);
t('a real claim is still rejected',
  fails('当社の導入実績は50社を超えています。お客様の声も多数いただいております。' + 'あ'.repeat(40), { minChars: 20 }), true);

// throw する形
try { assertContract('short', { minChars: 100 }); t('assertContract throws', false, true); }
catch (e) { t('assertContract throws', Array.isArray(e.problems), true); }

console.log(ng ? `\n✗ ${ng} failed` : `\n✓ all passed`);
process.exit(ng ? 1 : 0);
