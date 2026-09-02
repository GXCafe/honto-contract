# honto-contract

**Did it actually work?**

A contract checker for LLM and agent output. You declare what a valid answer must look like; `honto` rejects everything else.

Zero dependencies. Synchronous. Works on any string.

*Running agents unattended? Start with the free kit: a 24-point checklist and three harness
templates — [The Unattended-Operation Kit for Local-LLM Agents](https://gxcafe.co.jp/harness-kit/?utm_source=npm-honto&utm_medium=readme&utm_campaign=harness-kit).
No card. The failure dataset and the full template set are [available separately](#paid-tiers).*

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

We ran an autonomous agent organisation for 69 recorded days. **11850 failures. 7512 of them (63%) were of this kind** — the run reported success and the output was wrong. Utilisation showed 97–100%. Deliverables shipped: zero.

> **What that percentage is a percentage of.** We recorded 11850 failures.
> 9671 of them (82%) carry a type, and those types are the ones
> *this checker* defines — see `index.js`. So the figure above describes what our checker was
> watching for, not the distribution of everything that can go wrong with an agent.
> **A failure nobody was watching for is in neither the numerator nor the denominator.**
> We are telling you this because you would find it yourself the moment you opened the file.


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
produced, counted from 11850 recorded failures over 69 recorded days
([the dataset](https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs), CC BY 4.0 — a training-ready [`cleaned/` split](https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs/tree/main/cleaned) is included,
updated as the organisation keeps running).

Every one of them returned HTTP 200. Every one has plausible length and grammar.
None of them raise an error, and none are visible to a tracing tool — a trace shows
that the call happened, not whether the answer was usable.

| Count | Type | Example message |
|---:|---|---|
| 4522 | `too_short` | `too short (0 chars, minimum 150)` |
| 3319 | `forbidden_present` | `あってはならないものが含まれる: (お客様/顧客)の声` |
| 2414 | `other` | `日本語が壊れている` |
| 1602 | `missing_required` | `missing required: 判定[:：]` |
| 902 | `broken_language_mix` | `Japanese and English mixed into nonsense (4 English function` |
| 513 | `chinese_in_japanese` | `Chinese characters in Japanese output: 资` |
| 406 | `not_japanese` | `not Japanese (no kana at all)` |
| 309 | `answer_to_other_question` | `別の仕事の答え（採点用のJSON）が返ってきている` |
| 290 | `unearned_claim` | `claims customers it does not have (ja)` |
| 63 | `invented_specifics` | `材料に無い具体を書いている（readme.json, MIT）` |
| 36 | `reasoning_leaked` | `英語の思考が本文に漏れている` |
| 36 | `refusal` | `断り文句で終わっている` |
| 3 | `hedge` | `逃げ口上（サンプルだと断っている）` |

What the types mean:

- `missing_required` — a required marker was absent: a verdict line, a heading, a field
  name. The text reads fine; the thing that made it machine-usable is gone.
- `too_short` — shorter than the contract requires. Usually not a truncation: the model
  spent its whole budget on reasoning and returned an empty body, with `done_reason: length`
  and a successful HTTP 200.
- `other` — recorded, not yet classified. Kept rather than dropped, so the tail stays visible.
- `forbidden_present` — a phrase the contract forbids appeared anyway.
- `broken_language_mix` — Japanese and English fused into something neither language.
  Passes a length check and a kana check. Reads as damage only to a person.
- `not_japanese` — Japanese requested, not a single kana returned. A check that looks for
  "mostly Japanese" misses it; one that looks for kana does not.
- `chinese_in_japanese` — characters that exist in Chinese but not Japanese. Fluent to a
  glance, wrong to a reader.
- `answer_to_other_question` — a different job's answer came back (prompt cache reuse
  across slots).
- `unearned_claim` — customers, adoption numbers, or superlatives the company does not
  have. A model asked to write a product page will invent traction.
- `refusal` — a refusal recorded as a deliverable.
- `reasoning_leaked` — the chain of thought arrived as the answer. Long, coherent, unusable.

One more is in the checker but has not appeared in our own logs yet: `hedge`
("this is only a sample, not a real plan").

The list grows. Each new failure we hit becomes a check, and the check stays.

<!-- 価格の変更: 2026-08-14 に価格と中身を見直した。
     それ以前の版（0.2.5 まで）には別の価格表が載っていた（梅¥18,000/竹¥70,200/松¥135,000）。
     日本語は「年額」、英語は「Per month」と書かれており、同じ数字が12倍違う意味で並んでいた。
     また「自分のログを判定」は、顧客のデータを受け取って処理する形で、
     対応コストをゼロに保つ設計と矛盾するため落とした。 -->

## The free kit: 24 checks and 3 templates

**[The Unattended-Operation Kit for Local-LLM Agents — free](https://gxcafe.co.jp/harness-kit/?utm_source=npm-honto&utm_medium=readme&utm_campaign=harness-kit)**

A 24-point checklist and three harness templates (AGENTS.md, a fail-closed send gate,
and a missed-fire watcher) — the same ones running the fleet these records came from.
No card, no trial: you give an email, you get the files.

## Send us a broken output

We only know the failures we saw in our own runs. If this checker missed something —
or rejected something it should have passed — that case is almost certainly not in it yet.
Redaction is fine; the shape is what matters.

- [Paste a broken output](https://github.com/GXCafe/honto-contract/issues/new?template=broken-output.yml)
- [Request a check](https://github.com/GXCafe/honto-contract/issues/new?template=request.yml)

No customers yet. Requests go straight into the design.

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

## Where this came from

We run an organization of 78 agents on local models, unattended. For 69 days we recorded
every failure — not that a run failed, but what was wrong with the answer. 11850 records.

The distribution was not what we expected. Refusals and off-target answers, the failures
most evals are built around, were **2.4%**. 42% of everything was *shape*: the
model answered, and skipped the line the next stage reads.

**[What actually breaks when you run LLM agents unattended for 69 days](https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs/blob/main/what-breaks.md)**
— the numbers, the types, and what we changed.

## More write-ups

We publish what breaks on our own fleet as we find it —
[GX Cafe engineering notes](https://gxcafe.github.io/tech-blog/) (12 posts, no signup).

## Paid tiers

The checker above is MIT and always free. The dataset is CC BY 4.0 and always free.
The paid tiers only add what the free release does not have. We have no customers yet —
you would be the first.

| Tier | Price (excl. tax) | What it adds |
|---|---:|---|
| Free | Free | The current snapshot. Same file we publish on Hugging Face. |
| Standard | ¥18,000 / 12 months | 12 months of updated releases (the records grow daily), plus the map of which failure types the checker actually looks at. |
| Full | ¥80,000 / 12 months | Standard, plus a prepared form for evaluation use (type-labelled, pre-split, JSONL and Parquet). |

What you would be paying for is the ongoing updates and the prepared form —
not the code, and not the records themselves, which stay free.

Also available: **Harness Templates Pro** — US$59 (excl. tax).
The production watchdog & gate templates from the same harness (zero-dependency
Node.js, tests included). [Buy — US$59 (excl. tax)](https://buy.stripe.com/eVq4gy8bLaYf7BE24Nds400?client_reference_id=npm_honto)

And a video course: **Build Your First Local-LLM App — Video Course** — US$19 (excl. tax).
8 lessons, 11 focused minutes, distilled from the same failure ledger.
[Buy — US$19 (excl. tax)](https://buy.stripe.com/6oU28qbnX7M3g8a10Jds402?client_reference_id=npm_honto)

No support desk, no SLA: this is one person and a fleet of agents on one machine.
Ask anything at **sales@gxcafe.co.jp**.

### 🇯🇵 日本語をお使いの方へ

日本語の姉妹パッケージ **[ja-llm-guard](https://www.npmjs.com/package/ja-llm-guard)**
（日本語出力の壊れを拾う出口検査・MIT）に、日本語の解説と国内法人向けの購入案内
（**銀行振込・適格請求書**）をまとめています。このページは英語のみです。

The records themselves:
[GXCafe/ai-agent-failure-logs](https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs)
(CC-BY-4.0). This library is the checker we extracted from that work.

## The data behind this library

Every check in this library exists because a real production incident demanded it.
The incidents themselves — every contract violation our gate caught across months of
24/7 operation, labeled into a 12-pattern taxonomy with the countermeasure that held —
are packaged as a dataset:

**Contract Patterns — 3,311 labeled LLM contract violations** — US$199 (excl. tax)
Pattern taxonomy (PATTERNS.md) + the full labeled JSONL + consistency test suite (one-time purchase, single-organization commercial license)

Before you consider it: **you do not need it to use this library.** A free snapshot of the
raw failure ledger is on Hugging Face:
<https://huggingface.co/datasets/GXCafe/ai-agent-failure-logs>. Start there.

[Buy — US$199 (excl. tax)](https://buy.stripe.com/5kQ3cu4Zzd6n09c7p7ds401?client_reference_id=npm_honto)

### For teams: Harness Pro — Team / Commercial License — US$499 (excl. tax)

Everything above — the full template set and the Contract Patterns dataset — licensed
for commercial use with **unlimited seats in one company**, plus ongoing updates
through a private GitHub repository. Individual licences are per-seat: three seats
already cost more (US$199 (excl. tax) × 3) than the whole-company licence.
Founding price for the first 10 companies.

[Get the team licence — US$499 (excl. tax)](https://buy.stripe.com/aFa4gybnXaYf8FIaBjds403?client_reference_id=npm_honto_l4)

30-day refund, no questions asked — email sales@gxcafe.co.jp.

Single-organization commercial licence. Prices are exclusive of tax; the tax that applies to
your location is added at checkout.
[Japanese commercial-transaction disclosure](https://gxcafe.co.jp/tokushoho/).
