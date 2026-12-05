<div align="center">

<img src="docs/banner.png" alt="Confidant" width="100%"/>

**Understand your bank statements without handing them to anyone.**

Drop in the statement file your bank already gives you, whether CSV, OFX, QIF, CAMT.053 or MT940. Confidant categorizes every transaction with on-device machine
learning, finds your subscriptions, flags charges worth a second look and tracks budgets. It has no accounts, no
bank logins and no server. Your data never leaves your browser.

**[Open Confidant at confidant-green.vercel.app](https://confidant-green.vercel.app)**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/I-can-do-everything/confidant)
[![Deploy to Cloudflare Pages](https://img.shields.io/badge/Deploy-Cloudflare%20Pages-f38020?logo=cloudflare&logoColor=white)](https://dash.cloudflare.com/?to=/:account/pages/new/provider/github)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

![Confidant dashboard](docs/dashboard.png)

</div>

## Why the name

A confidant is the one person you tell everything to, because they never repeat it. That's the deal here: you
hand Confidant your full bank history and it tells you what it sees (where the money goes, which subscriptions
crept up, which charge looks wrong), but it has no one to tell. There's no server to send your data to, and the
Content-Security-Policy stops the page from contacting one.

## The problem

Budgeting apps want your bank password, sometimes through a third-party aggregator, and they monetize what they
learn. Spreadsheets are private but you end up categorizing 600 rows by hand.

Confidant sits in between. It's a static web page that does the analysis an aggregator app would do, using only
the CSV export every bank already offers, and it keeps everything in your browser's local storage.

## Features

| | |
|---|---|
| **Universal CSV import** | Auto-detects the delimiter (`,` `;` tab `\|`), preamble rows above the header, headerless files, date format (ISO, US, EU, `12 Mar 2025`; ambiguous dates are resolved from the file's own ordering, and files with decimal commas or semicolons lean day-first), European decimals (`1.234,56`), currency symbols, `(45.00)` and `45.00-` negatives, `DR`/`CR` markers, separate debit and credit columns (also in headerless files, where running balances are told apart from amounts), type columns, payer and payee columns, reverted or declined rows, the currency a file states, and card statements that list purchases as positive. A corpus of 48 layouts from 44 banks in the US, UK, euro area, India, Pakistan and Australia is read correctly with no manual mapping, and so were 10 held-out layouts written afterwards (see [docs/EVALUATION.md](docs/EVALUATION.md#import-coverage)). You get a preview with editable column mapping before anything is imported. |
| **OFX, QFX, CAMT.053, MT940 and QIF too** | The Quicken/Money formats most banks offer next to CSV: OFX 1.x (SGML) and 2.x (XML) and QIF bank, cash and card accounts. The ISO 20022 CAMT.053 XML statement (and the CAMT.052 and CAMT.054 reports) and SWIFT MT940, which most European banks offer, including structured German and slash-keyed Dutch `:86:` details. Amounts arrive correctly signed, in the currency the file states. |
| **Several currencies** | Each transaction keeps the currency it was imported in, read from the file when it says (a currency column, `Amount (GBP)`, `€` or `PKR` in the amounts, CAMT, MT940 and OFX currency fields) or chosen per file in the preview. Totals, charts and alerts are shown in one display currency, using exchange rates you type in or load from a file (the ECB's daily XML or CSV, a JSON `{base, rates}` list, or `CODE,rate` lines). Confidant never fetches rates, and transactions without a rate are named in a notice and left out of totals rather than guessed. Every ISO 4217 currency is recognised, and a row in a code the app does not know (such as BTC in a Revolut export) keeps that code and waits for a rate. When a file names no currency, the display currency is assumed and marked as such, so if you later change the display currency the notice offers to record those transactions in the new one. The CSV export keeps each amount in its own currency. |
| **On-device ML categorization** | A multinomial Naive Bayes classifier over description words, the cleaned merchant name and its character trigrams, amount size and direction sorts transactions into 20 categories. It's trained in the browser on a built-in merchant list plus about 1,900 labelled bank lines and keywords from public datasets in several countries. On a held-out test of 259 bank lines and short narrations from 111 merchants it never saw, it picks the right category 73% of the time (version 1.0: 47%; always answering Income scores 20%), and 89% when well-known merchants are on its lists. On the test lines printed the way bank statements print them it scores 61% for unseen merchants. Confidence is calibrated on held-out data, so uncertain rows land in a **To check** list on the Transactions page. See [docs/EVALUATION.md](docs/EVALUATION.md). |
| **Learns from you** | Fix one transaction and Confidant learns that merchant: every past and future transaction from it follows your choice. Corrections also re-weight the model. |
| **Merchant normalization** | `POS DEBIT 0412 SQ *BLUE BOTTLE COF #123 OAKLAND CA` becomes `BLUE BOTTLE COF`, and `AMZN Mktp US*2K4L83JX2` becomes `AMAZON`. It strips processor prefixes, store numbers, phone numbers, reference codes and locations. |
| **Subscription and bill detection** | Finds weekly, biweekly, monthly, quarterly, semiannual and yearly charges with no setup. Shows the typical amount, yearly cost and next expected date, separates subscriptions from bills, and detects **price increases** and subscriptions that have **stopped**. |
| **Unusual-activity alerts** | Possible duplicate charges, overdraft and foreign-transaction fees, charges far above what you usually pay a merchant, category outliers (robust z-score on log amounts), and large first-time charges from new merchants. Every alert explains why it fired. |
| **Budgets** | Suggested from your real monthly averages, tracked per month, with a pace projection that warns before you overspend. |
| **Search with filters** | Type `cat:dining >20 -doordash` or `acct:visa 2026-03` and get the matching rows with their net total. Amount comparisons and ranges (`>100`, `50..200`), categories, accounts, years, months, days, `after:`/`before:`, exact phrases and exclusions all combine. |
| **Multi-account** | Import several files (checking, savings, cards). Rows you have already imported are recognized and skipped, so overlapping exports are safe. Transfers and card payments are excluded from spending. |
| **Encrypted backups** | Move everything to another device, or keep a safe copy, without a server: one file encrypted with AES-256-GCM under a key derived from your passphrase (PBKDF2-SHA-256, 600,000 iterations, random salt). A wrong passphrase or a modified file is rejected. |
| **Yours to keep** | Export everything as a categorized CSV from **Data and settings**, where **Delete all data in this browser** removes it all after a confirmation. Sample data is clearly labelled as synthetic. |

<table>
<tr>
<td><img src="docs/recurring.png" alt="Recurring payments and subscriptions"/></td>
<td><img src="docs/alerts.png" alt="Unusual activity alerts"/></td>
</tr>
</table>

## Quick start

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # importers and the statement corpus, classifier, recurring and anomaly tests
npm run build   # static site in dist/
npm run eval    # measure the categorizer on public labelled bank data (docs/EVALUATION.md)
npm run eval:detect   # measure recurring and alert detection on generated ledgers
npm run eval:import   # measure import coverage on the statement corpus
```

The dev server serves two pages: the landing page at `/` and the analyzer itself at `/app/`. On the landing page,
**Explore a sample year** opens the app with 12 months of a fictional person's synthetic checking account (the
same thing `/app/#demo` does), and **Open the app** takes you straight to the importer. In online banking, look
for *Download*, *Export* or *Statements*, then choose CSV, OFX, QFX or QIF (sometimes called *Quicken* or *Money*), or CAMT.053 or MT940 at many European banks.

Inside the app, each section has its own address (`/app/#transactions`, `/app/#recurring`, `/app/#alerts` and so
on), so the back button and bookmarks work. Links from before the landing page existed, which pointed at `/` with
app state in the hash or query string, are forwarded to `/app/` with that state intact by `public/legacy-redirect.js`
before anything is drawn.

## Deploy for free

Confidant is a pure static site, with no functions and no environment variables. The build produces two pages,
`dist/index.html` (the landing page) and `dist/app/index.html` (the analyzer), and every static host serves those
directory index files without any rewrite rules.

- **Vercel:** import the repo. Vite is auto-detected, and `vercel.json` adds the security headers to every path, including `/app/`.
- **Cloudflare Pages:** build command `npm run build`, output directory `dist`. `public/_headers` sets the same strict CSP and the same `Strict-Transport-Security` header for every path, which matters on a custom domain (Vercel and `*.pages.dev` already enforce HTTPS). You can also run `npm run build && npx wrangler pages deploy`.
- **Anywhere else:** GitHub Pages, Netlify, S3, or `dist/` served from any web server. Copy the headers from `public/_headers` if your host supports them.

The Content-Security-Policy sets `connect-src 'self'`, so the deployed page *cannot* send your data anywhere,
even if a dependency tried to.

## How it works

```
src/core/           framework-free TypeScript, unit-tested
  csv.ts            universal importer (dialect, header, date/number/sign inference)
  ofx.ts            OFX/QFX statements (SGML and XML)
  formats.ts        CAMT.053/052/054, MT940 and QIF statements
  currency.ts       currency detection, exchange-rate tables and rate files
  merchant.ts       description -> merchant normalization + ML feature extraction
  seed.ts           built-in labelled training set (generic merchant strings)
  corpus.json       labelled lines and keywords from public datasets (built by npm run eval:corpus)
  classifier.ts     Naive Bayes with tempered, calibrated posteriors and merchant rules
  recurring.ts      cadence detection, price changes, stopped subscriptions
  anomalies.ts      duplicates, fees, merchant spikes, robust outliers, new merchants
  insights.ts       monthly summaries, category totals, budgets
  pipeline.ts       import -> categorize -> merge (stable ids) -> export
  backup.ts         encrypted backup files (Web Crypto: PBKDF2 + AES-GCM)
  search.ts         search filter language for the transactions view
  demo.ts           synthetic sample statement generator
src/components/     React UI for the analyzer at /app/
src/landing/        the landing page at /
src/lib/theme.ts    light and dark theme state (the tokens and chart palette live in src/index.css)
public/theme.js     applies a saved theme before first paint (the CSP allows no inline scripts)
public/legacy-redirect.js  forwards old links on / to /app/
```

**The categorizer.** Each transaction becomes a sparse bag of weighted features: words from the description
once bank wrappers such as `PURCHASE AUTHORIZED ON 07/19` are removed (words like payment or card that appear
everywhere count for less), the normalized merchant and its character trigrams (robust to `WHOLEFDS` vs
`WHOLE FOODS`), an amount bucket and the direction of money. Multinomial Naive Bayes is fast enough to retrain
from scratch in about 50 ms whenever you make a correction, which keeps the code simple and the model fully
inspectable. Naive Bayes is overconfident because features are correlated, so evidence is tempered by
`1/sqrt(feature weight)` and the top probability is then calibrated with a logistic map fitted on held-out
predictions. That calibrated confidence drives the review queue. User corrections act as exact merchant rules
and as heavily weighted training examples. `npm run eval` measures all of this on public, licensed datasets with
a split by merchant, so no merchant is in both training and test; the method, the data sources and their
licences, and the results are in [docs/EVALUATION.md](docs/EVALUATION.md).

**Recurring detection.** For each merchant and direction, it looks at the gaps between charges and picks the
cadence that explains at least 75% of them within a tolerance. Amount stability decides between a fixed
subscription and a variable bill. A run of identical amounts that replaced a different stable amount is reported
as a price change. A cadence inferred from only two charges must have identical amounts to count.

The core has no UI dependencies:

```ts
import { analyzeFile, extractTransactions } from './src/core/csv';
import { Categorizer } from './src/core/classifier';
import { buildTxns } from './src/core/pipeline';
import { detectRecurring } from './src/core/recurring';

const file = analyzeFile(csvText);
const { txns: raw } = extractTransactions(file.rows, file.mapping);
const txns = buildTxns(raw, new Categorizer());
console.log(detectRecurring(txns));
```

## Design and accessibility

Confidant is dressed like a private bank's correspondence: warm paper, deep aubergine, champagne for the few
things that matter on dark ground, and a rose wax seal as its mark. Headlines and large figures are set in
Newsreader, always upright, text in Public Sans and amounts in Spline Sans Mono, all three self-hosted through
Fontsource so the page never contacts a font service. Colours, type sizes, radii and shadows are tokens in the
Tailwind theme in `src/index.css`, each colour with a light and a dark value; the page follows your system
setting by default, and the switch in the sidebar or in Data and settings remembers your choice in this browser.

Charts are drawn directly in SVG. The five largest spending categories keep the same chart colour whatever period you
look at, and everything else is grey. The eight-colour order was checked with a palette validator for
colour-vision deficiencies and for 3:1 contrast against every surface a chart sits on, in both themes, and
every chart also offers a table view or a written summary.

The aim is WCAG 2.2 AA throughout: text contrast of at least 4.5:1 in both themes, full keyboard use with a
visible focus ring, a skip link, labelled controls, status messages announced to screen readers, dialogs that
keep focus inside and hand it back when they close, no information carried by colour alone, and layouts that
reflow down to 320 pixels wide and at 200% zoom. Motion is kept short and switched off when your system asks
for reduced motion.

## Privacy

- All parsing, learning and analysis happen in your browser tab.
- Data is stored in `localStorage` on your device only, and **Delete all data in this browser** (under **Data and settings**) removes it.
- Backups are encrypted before they leave the page. The passphrase is never stored, so nobody can open a
  backup without it (and nobody can reset it for you).
- There are no analytics, cookies or third-party requests, and the CSP blocks outbound connections.
- The CSV export writes every text cell in quotes, and a cell that starts with `=`, `+`, `-`, `@`, a tab or a
  carriage return gets a leading apostrophe, so a hostile merchant descriptor cannot run as a spreadsheet formula
  when you open the file in Excel, LibreOffice or Google Sheets.
- Files and backups are treated as untrusted input: descriptions are capped at 256 characters, statement files at
  20 MB, backups are checked for a sane key-derivation cost (at most 2,000,000 PBKDF2 iterations) and unpacked size
  before any slow work, and restored data is rebuilt field by field so a malformed backup cannot break the app.
  If a view still fails to draw, a recovery page offers an encrypted backup, a reset and a reload instead of a blank screen.

## Roadmap ideas

- PDF statement import
- Split transactions and custom categories

Contributions are welcome. Please add tests for anything in `src/core`. Improving `seed.ts` with more generic
merchant patterns (especially non-US ones) is an easy, high-impact first contribution.

## Disclaimer

Confidant is an analysis tool, not financial advice. Categorization and detection are automated and can be
wrong, so check anything important against your bank.

## License

[MIT](LICENSE). The categorizer's training corpus is derived from public datasets under MIT, Apache 2.0 and
CC BY 4.0 licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Author

Confidant is built by Murtaza Qureshi, a software solutions developer who works across full-stack development, AI
and machine learning engineering, and creative design. Other projects are on [GitHub](https://github.com/I-can-do-everything), and you
can get in touch through [LinkedIn](https://www.linkedin.com/in/murtaza-qureshi/) or the personal site at
[murtaza-qureshi.vercel.app](https://murtaza-qureshi.vercel.app/).
