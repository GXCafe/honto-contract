# honto-contract

**Did it actually work?**

A contract checker for LLM and agent output. You declare what a valid answer must look like; `honto` rejects everything else.

Zero dependencies. Synchronous. Works on any string.

## The problem

Monitoring tells you the call succeeded. It does not tell you the answer was wrong.

These all return HTTP 200, have plausible length, and raise no error:

```
"I'm sorry, but I can't help with that."        → recorded as a completed deliverable
"This is just a sample, not a real plan."       → passed a 200-character minimum
{"score": 85, "action": "watch"}                → returned for a request that asked for prose
"productivityですのためにをreferencingularや the" → fluent-looking, meaningless
"Fields: `agent_id`, `automation_id`..."        → invented; no such fields exist
```

We ran an autonomous agent organisation for 43 recorded days. **525 failures. 433 of them (82%) were of this kind** — the run reported success and the output was wrong. Utilisation showed 97–100%. Deliverables shipped: zero.

`honto` is the check that closes that gap.

## Install

```bash
npm install honto-contract
```

## Use

```js
const { check } = require('honto-contract');

const problems = check(output, {
  minChars: 200,
  lang: 'en',
  must: [/^Verdict:/m],
  mustNot: [/^DATE:/m],        // signature of a different job in your pipeline
  groundedIn: sourceMaterial,  // reject specifics that are not in the source
});

if (problems.length) throw new Error(problems.join(' / '));
```

Or let it throw:

```js
const { assertContract } = require('honto-contract');
assertContract(output, { minChars: 200, lang: 'en' });
```

## What it checks

| Option | Rejects |
|---|---|
| `minChars` | Output shorter than the minimum |
| `must` | Missing required markers (strings or RegExp) |
| `mustNot` | Present forbidden markers — use this to catch **answers to a different question** |
| `shape: 'prose' \| 'json'` | Prose requests answered with scoring JSON, and vice versa |
| `lang: 'ja' \| 'en' \| 'any'` | Wrong language, Chinese leaking into Japanese, Japanese/English mixed into nonsense |
| `groundedIn` | Identifiers and licence names asserted but absent from the source material |
| (always) | Refusals and hedges recorded as deliverables |
| (always) | Claims of customers, downloads, or track record the caller does not have |

## Why `mustNot` matters

Prompt caches and slot reuse make a model answer *the previous* question. The response is fluent and well-formed — it just belongs to a different job.

Declare the signature of your other job types and they get caught:

```js
mustNot: [/^DATE:/m, /^CASE_NAME:/m, /"score"\s*:/]
```

We lost most of a day to this before adding it.

## The dataset

The failures that produced these rules are published as a dataset:
**Autonomous AI Agent Failure Logs** — real production failures, one JSON object per line, with the stage that failed and the contract that was violated. It grows as the system runs.

## Licence

MIT

## What actually breaks

These are not hypothetical failure modes. They are what a running agent organisation
produced, counted from 525 recorded failures as of 2026-08-06
([the dataset](https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs), CC BY 4.0,
updated as the organisation keeps running).

Every one of them returned HTTP 200. Every one has plausible length and grammar.
None of them raise an error, and none are visible to a tracing tool — a trace shows
that the call happened, not whether the answer was usable.

**`too_short`** — Output shorter than the contract requires (146 records)  
Usually not a truncation. The model spent its whole budget on reasoning and returned an empty body — with `done_reason: length` and a successful HTTP 200.

**`missing_required`** — A required marker was absent (82 records)  
A verdict line, a heading, a field name. The text reads fine; the thing that made it machine-usable is gone.

**`other`** — Recorded, not yet classified (26 records)  
Kept rather than dropped, so the tail stays visible.

**`chinese_in_japanese`** — Chinese-only characters in Japanese output (13 records)  
Characters that exist in Chinese but not Japanese. Fluent to a glance, wrong to a reader.

**`unearned_claim`** — Customers, adoption numbers, or superlatives the company does not have (11 records)  
A model asked to write a product page will invent traction. Nothing about the sentence looks generated.

**`broken_language_mix`** — Japanese and English fused into something neither language (5 records)  
Passes a length check and a kana check. Reads as damage only to a person.

**`not_japanese`** — Japanese requested, not a single kana returned (1 record)  
Fluent English where Japanese was declared. A language check that looks for 'mostly Japanese' misses it; one that looks for kana does not.

**`reasoning_leaked`** — Internal reasoning leaked into the deliverable (1 record)  
The chain of thought arrived as the answer. Long, coherent, and unusable.

Three more are in the checker but too rare in our own logs to quote a count for:
`answer_to_other_question` (prompt cache reuse across slots — a different job's answer
comes back), `refusal` (a refusal recorded as a deliverable), and `hedge`
("this is only a sample, not a real plan").

The list grows. Each new failure we hit becomes a check, and the check stays.

## 購読（日本の法人向け）

上のデータセットは無料です。購読すると、毎週更新される版と、
AI社員が自分の持ち場について書いた契約テンプレート、
ご自身のログを型に当てる道具が付きます。

| 段 | 年額（税込） | 中身 |
|---|---|---|
| 梅 | ¥18,000 | 失敗の型データセット（毎週更新）＋型の解説 |
| 竹 | ¥70,200 | 梅 ＋ 契約テンプレート集（役割別・言語別・タスク別） |
| 松 | ¥135,000 | 竹 ＋ 自分のログを5つの型で自動判定 |

非公開のGitHubリポジトリへご招待します。更新は自動で反映され、こちらから連絡はしません。
お支払いは請求書・銀行振込です（適格請求書を発行します）。

### 申込

**sales@gxcafe.co.jp** へ、次の形でメールをお送りください。

```
購読の申込

会社名: （法人名）
担当者: （お名前）
プラン: 梅／竹／松 のいずれか
請求先メール: （請求書の送付先）
GitHub: @（招待するアカウント）
```

請求書とリポジトリへの招待をお返しします。打ち合わせも説明会もありません。
## 0.2.0

Three changes, all of them found by running this checker on our own documents.

**It no longer punishes precise writing.** A document that *describes* a failure
contains that failure's own words — `The model hedged: "this is just a sample"`,
or a style guide rejecting `"trusted by hundreds of teams"` when you have none.
0.1.0 flagged both. Quoted text and denials (`we have no customers`) now pass.

**`asserts(text, pattern)`** answers that question directly: is this pattern
actually claimed here, or merely mentioned? Exported because the same question
comes up outside this library, and a second copy of the test would drift.

**`codeOf(problem)`** turns a problem sentence into a stable name —
`too_short`, `chinese_in_japanese`, `unearned_claim`. Sentences make bad keys:
they change when the wording improves, and they differ per language. We found
this when 89% of a published failure dataset landed in one undifferentiated
bucket while the real taxonomy sat inside free text.

```js
const { check, asserts, codeOf } = require('honto-contract');

check(text, { minChars: 200, lang: 'ja' });        // sentences, for people
check(text, { minChars: 200, messages: 'ja' });    // …in Japanese
codeOf('too short (29 chars, minimum 300)');       // 'too_short' — for counting
asserts(doc, /trusted by/);                        // false if quoted or denied
```

Real failure records this was built from:
[GXCafe/ai-agent-failure-logs](https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs).
