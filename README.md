<div align="center">

<img src="docs/banner.png" alt="Confidant" width="100%"/>

**Understand your bank statements without handing them to anyone.**

Drop in the CSV your bank already gives you. Confidant categorizes every transaction with on-device machine
learning, finds your subscriptions, flags charges worth a second look and tracks budgets. It has no accounts, no
bank logins and no server. Your data never leaves your browser.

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
| **Universal CSV import** | Auto-detects the delimiter (`,` `;` tab `\|`), preamble rows above the header, headerless files, date format (ISO, US, EU, `12 Mar 2025`; ambiguous dates are resolved from the file's own ordering, and files with decimal commas or semicolons lean day-first), European decimals (`1.234,56`), currency symbols, `(45.00)` and `45.00-` negatives, `DR`/`CR` markers, separate debit and credit columns, type columns, and card statements that list purchases as positive. You get a preview with editable column mapping before anything is imported. |
| **OFX and QFX too** | The Quicken/Money formats most banks offer next to CSV. Both OFX 1.x (SGML) and 2.x (XML), bank and credit-card statements; amounts arrive correctly signed and long descriptions are rebuilt from `NAME` and `MEMO`. |
| **On-device ML categorization** | A multinomial Naive Bayes classifier over description words, merchant character trigrams, amount bucket and direction sorts transactions into 20 categories. It's trained in the browser on a built-in labelled set and reaches about 64% accuracy on merchant names it has never seen (5-fold cross-validated; chance is 5%). Confidence is calibrated, so uncertain rows land in a **To check** list on the Transactions page. |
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
npm test        # importer, OFX, classifier, recurring and anomaly tests
npm run build   # static site in dist/
```

The dev server serves two pages: the landing page at `/` and the analyzer itself at `/app/`. On the landing page,
**Explore a sample year** opens the app with 12 months of a fictional person's synthetic checking account (the
same thing `/app/#demo` does), and **Open the app** takes you straight to the importer. In online banking, look
for *Download*, *Export* or *Statements*, then choose CSV, OFX or QFX (sometimes called *Quicken* or *Money*).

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
  merchant.ts       description -> merchant normalization + ML feature extraction
  seed.ts           built-in labelled training set (generic merchant strings)
  classifier.ts     Naive Bayes with tempered posteriors, merchant rules, cross-validation
  recurring.ts      cadence detection, price changes, stopped subscriptions
  anomalies.ts      duplicates, fees, merchant spikes, robust outliers, new merchants
  insights.ts       monthly summaries, category totals, budgets
  pipeline.ts       import -> categorize -> merge (stable ids) -> export
  backup.ts         encrypted backup files (Web Crypto: PBKDF2 + AES-GCM)
  search.ts         search filter language for the transactions view
  demo.ts           synthetic sample statement generator
src/components/     React UI for the analyzer at /app/
src/landing/        the landing page at /
src/lib/theme.ts    light and dark theme state and the validated chart palette
public/theme.js     applies a saved theme before first paint (the CSP allows no inline scripts)
public/legacy-redirect.js  forwards old links on / to /app/
```

**The categorizer.** Each transaction becomes a sparse bag of features: words from the description, character
trigrams of the normalized merchant (robust to `WHOLEFDS` vs `WHOLE FOODS`), an amount bucket and the direction
of money. Multinomial Naive Bayes is fast enough to retrain from scratch in milliseconds whenever you make a
correction, which keeps the code simple and the model fully inspectable. Naive Bayes is overconfident because
features are correlated, so evidence is tempered by `1/sqrt(feature weight)` before the softmax. That makes the
confidence meaningful enough to drive the review queue. User corrections act as exact merchant rules and as
heavily weighted training examples.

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

The interface uses Public Sans for text and Spline Sans Mono for amounts, both self-hosted through Fontsource so
the page never contacts a font service. Colours are semantic tokens in `src/index.css`, each with a light and a
dark value; the page follows your system setting by default, and the switch in the header (System, Light, Dark)
remembers your choice in this browser. The chart colours were checked for colour-vision deficiencies and for
contrast against both card surfaces, and every chart also offers a table view or a written summary.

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
- Multi-currency accounts

Contributions are welcome. Please add tests for anything in `src/core`. Improving `seed.ts` with more generic
merchant patterns (especially non-US ones) is an easy, high-impact first contribution.

## Disclaimer

Confidant is an analysis tool, not financial advice. Categorization and detection are automated and can be
wrong, so check anything important against your bank.

## License

[MIT](LICENSE)

## Author

Confidant is built by Murtaza Qureshi, a software solutions developer who works across full-stack development, AI
and machine learning engineering, and creative design. Other projects are on [GitHub](https://github.com/I-can-do-everything), and you
can get in touch through [LinkedIn](https://www.linkedin.com/in/murtaza-qureshi/) or the personal site at
[murtaza-qureshi.vercel.app](https://murtaza-qureshi.vercel.app/).
