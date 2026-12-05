# How well Confidant categorizes, detects and imports

This document covers three measurements: the categorizer (below), the recurring-payment and alert detectors ([Recurring payments and alerts](#recurring-payments-and-alerts)) and the importers ([Import coverage](#import-coverage)).

The first part describes how Confidant's categorizer was measured on public, labelled bank data, what the baseline (version 1.0) scored, what changed in version 2 and what it scores now. Every number here is produced by `npm run eval` and is written to `scripts/eval/results/`; the full set of tables, including both confusion matrices for both protocols, is in [scripts/eval/results/report.md](../scripts/eval/results/report.md).

## Summary

On 259 held-out bank lines and short narrations from 111 merchants that never appeared in training, the new model picks the right one of Confidant's 20 categories 73.0% of the time, against 46.7% for version 1.0 on the same rows. For scale, guessing scores 5%, but always answering Income, the most common category in the development data, already scores 20.1% on these rows. Macro-F1, which counts every category equally, rose from 0.336 to 0.571. When the built-in merchant lists are left whole, as they are in the app, accuracy is 88.8% against 76.4% before. The test set is small, so the 95% intervals are wide (shown in the tables below), but in both protocols the lower end of the new model's interval is above the baseline's own score.

The average hides a large difference between sources. On the 111 test lines from ZeraBooks, which are printed the way bank statements print them (`CHECKCARD 0402 HENRY SCHEIN INC 686038`), the model is right 61.3% of the time (version 1.0: 44.1%). On the 118 short narrations from AlwaysAditya it is right 80.5% of the time, helped by the fact that 66 of them contain the category word itself (`SAFEWAY GROCERY BILL`, `SALARY CREDIT`). The 61% figure is the closer guide to what a real statement will get for merchants the model does not know; for well-known chains on its built-in lists, the ZeraBooks lines score 90.1%.

Confidence is now calibrated. The expected calibration error on the strict test fell from 0.184 to 0.087, and the review list became more useful: it holds 39% of lines instead of 45%, and the lines it leaves alone are right 96% of the time instead of 75%.

The model is still a Naive Bayes classifier that trains in the browser. The shipped version has 7,413 features, trains in well under a tenth of a second and takes a few tens of microseconds per line on a laptop (each run of `npm run eval` writes its own timings to a gitignored file, `scripts/eval/results/timings.local.json`, so rerunning it leaves the repository unchanged), and its training corpus adds 63 KB (18 KB gzipped) to the app. Nothing is sent anywhere.

## Data sources (DATA_SOURCES)

No large, openly licensed set of real personal bank transactions exists, because real statements are private. The sources below are the public, licensed ones that could be reached. They are a mix of realistic bank lines with real merchant names, synthetic lines and merchant keyword lists. The raw files are downloaded by `npm run eval:fetch` into `.cache/datasets` (gitignored) and checked against pinned SHA-256 hashes in `scripts/eval/sources.ts`.

| Source | Licence | What it is | Used for |
|---|---|---|---|
| [ZeraBooks transaction-categorization-benchmark](https://github.com/ZeraBooks/transaction-categorization-benchmark), files `data/transactions.csv` and `data/labels.csv` | CC BY 4.0 (data) | 3,170 fictional small-business bank lines from 12 US businesses, with real merchant names wrapped the way three bank styles print them (for example `CHECKCARD 0402 HENRY SCHEIN INC 686038`), labelled with a 34-account chart of accounts. | Training and test |
| [AlwaysAditya Bank-Statement-Processing-and-Classification-System](https://github.com/AlwaysAditya/Bank-Statement-Processing-and-Classification-System), files `data/*_transactions.csv` | MIT | About 650 labelled narrations from India, the UK, Canada, Australia and the US, such as `BIGBASKET ORDER 5821` or `TESCO`, in 12 categories, without amounts. | Training and test |
| [DeepamRor Banking-Transaction-Text-Categorization-Dataset](https://github.com/DeepamRor/Banking-Transaction-Text-Categorization-Dataset) | Apache 2.0 | 11,000 synthetic Indian narrations in 5 categories. They come from only 25 templates with random reference numbers, so one line per template is kept. | Training and test |
| [mar1boroman ExpenseFlow](https://github.com/mar1boroman/ExpenseFlow), file `data/train.csv` | MIT | 180 synthetic card and transfer lines with signed amounts in 34 personal categories. | Training and test |
| [zedensix opencount](https://github.com/zedensix/opencount), file `src/lib/category-keywords.json` | MIT | Category keywords in English, French, German, Spanish, Italian, Dutch and Portuguese. | Training only |
| [wa1939 athar](https://github.com/wa1939/athar), file `core/data/src/main/assets/seed_merchant_catalog.json` | Apache 2.0 | Merchant patterns for Saudi Arabia and the Gulf, plus common UK and European chains. | Training only |
| [SpiritSLO-UK HomeAssistant-expenses-analytics](https://github.com/SpiritSLO-UK/HomeAssistant-expenses-analytics), file `backend/app/category_library/defaults.json` | Apache 2.0 | A UK category library with merchant keywords. | Training only |
| [mahdi1190 opendash](https://github.com/mahdi1190/opendash), file `lib/finance/default-rules.json` | MIT | UK merchant keyword rules. | Training only |

Copyright lines and licence notices are collected in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). Hugging Face, Kaggle and Zenodo, where most larger transaction datasets live, could not be reached from the build machine, so their datasets were not used. Several promising GitHub datasets were skipped because they carry no licence, and a GPL-licensed merchant list was skipped to keep the app's MIT licence simple.

The recurring-payment, alert and import benchmarks use no downloaded data. Their ledgers and statement files are generated by scripts in this repository (`scripts/eval/detection/` and `scripts/eval/import/`), every name and number in them is invented, and they are released under the project's MIT licence. Two kinds of public reference shaped the statement layouts without any of their content being copied. The first is the [Firefly III import-configurations](https://github.com/firefly-iii/import-configurations) project (CC BY-SA 4.0), whose per-bank configurations were read, through the jsDelivr mirror of the GitHub repository, to check column order, delimiters and date formats for the banks it covers. The second is the format documentation: the ISO 20022 camt.053 message definitions published by ISO, the SWIFT MT940 field layout, the German banking industry's description of the structured :86: field (DFÜ-Abkommen, Anlage 3) and Quicken's QIF field list.

### Mapping to Confidant's categories

Each source has its own labels, so each has a mapping in `scripts/eval/mappings.ts`. A label with no honest personal equivalent is dropped rather than forced into a category. From ZeraBooks, wages paid to staff, payroll taxes, cost of goods, subcontractors, advertising, repairs, professional fees, dues, loan payments, refunds to customers and clinical supplies are dropped; rent maps to Housing, utilities and phone to Utilities, software to Subscriptions, meals to Dining, fuel and vehicle costs to Transport, office supplies and equipment to Shopping, bank fees to Fees, sales tax and licences to Taxes, shipping to Other (where Confidant already files the post office), revenue and interest to Income, and transfers, card payments and owner money to Transfers. Travel maps to Travel except rideshare lines, which go to Transport as they do in Confidant. Of the rows the benchmark labels "ask the client", ATM withdrawals map to Cash and Venmo or Zelle payments to Transfers, and the rest are dropped.

From the other sources, investments map to Transfers (Confidant files brokerage purchases that way), cashback maps to Income, merchant refunds are dropped because a refund belongs to the merchant's category, streaming lines labelled Entertainment map to Subscriptions when the line says so (subscription, premium, plan, or a streaming brand), a home loan instalment maps to Housing and a bike loan to Transport, and the remaining loan instalments are dropped. Keyword lists are mapped group by group, with a short list of keyword-level exceptions: in opencount, for example, flights and car rental move from transport to Travel, insurance moves from bills to Insurance, and the mixed "finance" group is split into Fees, Cash, Transfers and Housing by keyword. Very short or generic fragments (such as `BP`, `EE` or `PAYPAL`) are dropped because they would teach the model the wrong thing on their own.

## Protocol

The unit of splitting is the merchant, not the line. Every line gets a merchant group: the first distinctive word of the description once bank wrappers, processor prefixes and anything containing a digit are removed, so all `UBER ...` lines, all `STARBUCKS ...` lines and all `RESTAURANT ...` lines each form one group. The rule lives in `scripts/eval/dataset.ts` and deliberately does not use the app's merchant cleaner, so improving the cleaner can never move a line between train and test. Groups are hashed (FNV-1a with a fixed salt) into six folds. Folds 0 to 3 are for development and folds 4 and 5, a third of all merchant groups, are the held-out test set. To stop recurring bills from dominating, at most 8 lines are kept per source, merchant group and label.

Every model is trained only on lines, seed names and keywords whose merchant group does not appear among the lines being scored. This applies to the built-in seed list too, so the baseline is retrained without the test merchants for the strict protocol. Hyperparameters and the calibration map were chosen from grouped four-fold cross-validation on the development folds; the test folds were scored once per model, at the end, and nothing was changed afterwards.

The test is reported under two protocols. The strict protocol is the honest measure of how the model does on a merchant it has never seen: test merchants are removed from everything it learns from. The lists protocol leaves the seed list and keyword lists whole, as they are in the app, while still keeping development bank lines away from test merchants; it shows what a user sees when a well-known chain is on a built-in list. For sources without amounts, the models get no amount or direction evidence.

Accuracy is the share of lines with the right category. Macro-F1 is the mean F1 over every category that appears as truth or prediction (the scikit-learn convention). The 95% intervals come from a bootstrap over merchant groups (1,000 resamples, fixed seed), because lines from one merchant are not independent. Expected calibration error (ECE) uses ten equal-width bins of top-class confidence. The review columns use the app's 60% line: "sent to check" is the share below it, "right among the rest" is the accuracy of the lines above it and "errors caught" is the share of all mistakes that land in the list.

## Baseline and candidates

The baseline is Confidant 1.0 exactly as shipped, kept frozen in `scripts/eval/baseline/`: multinomial Naive Bayes on 572 hand-written merchant names, with description words, merchant trigrams, amount bucket and direction as features.

Four candidates were compared by cross-validation on the development folds. The second row shows how much the new data alone is worth with the old model; the third is the shipped version 2; the fourth is a compact multinomial logistic regression on the same features plus character 4-grams of each word. Earlier exploratory runs of complement Naive Bayes with TF-IDF weighting and of logistic regression on character 3-to-5-grams scored lower (between 52% and 57% cross-validated accuracy, with the version 1 features) and were not kept.

| Candidate | Accuracy (95% CI) | Macro-F1 | ECE raw | ECE calibrated | Sent to check (calibrated) | Right among the rest |
|---|---|---:|---:|---:|---:|---:|
| v1: Naive Bayes, seed list only (shipped baseline) | 54.1% (47.1% to 62.1%) | 0.448 | 0.148 | 0.081 | 59.3% | 86.6% |
| v1 model + new training data | 63.6% (56.6% to 70.6%) | 0.542 | 0.185 | 0.062 | 47.2% | 87.7% |
| v2: Naive Bayes, new features and data (raw confidence) | 68.3% (61.0% to 76.0%) | 0.587 | 0.070 | 0.051 | 38.0% | 85.4% |
| logistic regression, same features + word 4-grams | 69.2% (61.7% to 76.7%) | 0.599 | 0.137 | 0.076 | 38.2% | 90.8% |

The logistic regression was slightly more accurate than version 2 in cross-validation (by less than one point, well inside the interval) and ranked its own confidence a little better, but it takes about ten times longer to train. The app retrains its model each time you correct a category so that the correction spreads to similar merchants at once, and at that cost it would stall the page for most of a second on every correction or need precomputed weights several hundred kilobytes in size. Naive Bayes was kept.

## What changed in version 2

The training data grew from 572 seed names to those plus about 1,900 labelled lines and keywords from the sources above, in several countries and languages; real-format bank lines count double a seed name or keyword. The features changed: bank wrappers such as `PURCHASE AUTHORIZED ON 07/19`, `CHECKCARD 0402` or `SIGNATURE POS DEBIT` are removed before words are read, words such as payment, purchase, card or store that appear in every category count for less, and each feature carries its own weight. The merchant cleaner also learned those wrappers and drops reference codes after an asterisk, so `CARD PURCHASE 08/03 CANVA* QEZ437QU CARD 8919` and `CANVA* DDPAZXFZ` both become `CANVA`, which also helps subscription detection group charges. The direction of money is now a soft rule: money in makes everything but income and transfers twenty times less likely unless the line mentions a refund, return, reversal or cashback, and money out makes income fifty times less likely. Finally, the top probability goes through a logistic calibration (Platt scaling, a = 0.6453, b = -0.1916) fitted on the out-of-fold predictions from the development folds, and that calibrated value is what the app shows and compares with its 60% line.

The hyperparameters (token weights, smoothing, prior flattening, tempering) were chosen by a small grid on cross-validation; the ten best of 36 settings were within about one point of each other, so the result does not hinge on a lucky setting.

## Results on the held-out test

Strict protocol, every test merchant unseen in training:

| Model | Rows | Merchants | Accuracy (95% CI) | Macro-F1 (95% CI) | ECE | Sent to check | Right among the rest | Errors caught by the list |
|---|---:|---:|---|---|---:|---:|---:|---:|
| Baseline (v1) | 259 | 111 | 46.7% (34.7% to 59.1%) | 0.336 (0.240 to 0.425) | 0.184 | 45.2% | 74.7% | 73.9% |
| Model (v2) | 259 | 111 | 73.0% (61.2% to 83.1%) | 0.571 (0.460 to 0.704) | 0.087 | 38.6% | 96.2% | 91.4% |

Strict protocol by source (rows and accuracy):

| Source | Rows | Baseline (v1) | Model (v2) | Model, lists whole |
|---|---:|---:|---:|---:|
| ZeraBooks (bank-format lines) | 111 | 44.1% | 61.3% | 90.1% |
| AlwaysAditya (short narrations) | 118 | 45.8% | 80.5% | 87.3% |
| ExpenseFlow | 22 | 63.6% | 100.0% | 100.0% |
| deepamror | 8 | 50.0% | 50.0% | 62.5% |

Always answering Income, the most common development category, scores 20.1% on the test rows; guessing scores 5%.

Lists protocol, built-in lists left whole:

| Model | Rows | Merchants | Accuracy (95% CI) | Macro-F1 (95% CI) | ECE | Sent to check | Right among the rest | Errors caught by the list |
|---|---:|---:|---|---|---:|---:|---:|---:|
| Baseline (v1) | 259 | 111 | 76.4% (67.3% to 84.0%) | 0.640 (0.521 to 0.704) | 0.077 | 21.6% | 90.1% | 67.2% |
| Model (v2) | 259 | 111 | 88.8% (80.8% to 94.7%) | 0.853 (0.723 to 0.906) | 0.065 | 17.4% | 97.2% | 79.3% |

Per category, strict protocol (precision P, recall R; support is the number of test lines):

| Category | Support | Baseline P | Baseline R | Baseline F1 | Model P | Model R | Model F1 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Cash & ATM | 1 | 0.250 | 1.000 | 0.400 | 0.333 | 1.000 | 0.500 |
| Dining & coffee | 22 | 0.167 | 0.136 | 0.150 | 0.571 | 0.727 | 0.640 |
| Education | 0 | 0.000 | 0.000 | 0.000 | n/a | n/a | n/a |
| Entertainment | 6 | 0.077 | 0.167 | 0.105 | 0.200 | 0.167 | 0.182 |
| Fees & interest | 0 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| Gifts & donations | 0 | 0.000 | 0.000 | 0.000 | n/a | n/a | n/a |
| Groceries | 10 | 0.391 | 0.900 | 0.545 | 0.727 | 0.800 | 0.762 |
| Health & fitness | 8 | 0.750 | 0.375 | 0.500 | 0.833 | 0.625 | 0.714 |
| Housing | 0 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| Income | 52 | 0.764 | 0.808 | 0.785 | 0.911 | 0.981 | 0.944 |
| Insurance | 17 | 0.769 | 0.588 | 0.667 | 0.941 | 0.941 | 0.941 |
| Other | 9 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |
| Shopping | 20 | 0.250 | 0.100 | 0.143 | 0.379 | 0.550 | 0.449 |
| Subscriptions | 19 | 0.889 | 0.421 | 0.571 | 0.929 | 0.684 | 0.788 |
| Taxes | 8 | 0.889 | 1.000 | 0.941 | 1.000 | 1.000 | 1.000 |
| Transfers | 20 | 0.486 | 0.850 | 0.618 | 0.645 | 1.000 | 0.784 |
| Transport & fuel | 25 | 0.500 | 0.200 | 0.286 | 0.692 | 0.360 | 0.474 |
| Travel | 19 | 0.278 | 0.263 | 0.270 | 0.833 | 0.526 | 0.645 |
| Utilities & phone | 23 | 0.583 | 0.304 | 0.400 | 0.909 | 0.870 | 0.889 |

Categories with no test lines (Education, Gifts, Housing, Fees, Personal care) cannot be judged from this test; the rows that appear there come from predictions only.

Reliability, strict protocol. A well-calibrated model has accuracy close to its mean confidence in each bin:

| Confidence bin | Baseline rows | Baseline mean confidence | Baseline accuracy | Model rows | Model mean confidence | Model accuracy |
|---|---:|---:|---:|---:|---:|---:|
| 0.0 to 0.1 | 1 | 9.7% | 0.0% | 0 | n/a | n/a |
| 0.1 to 0.2 | 10 | 14.6% | 0.0% | 0 | n/a | n/a |
| 0.2 to 0.3 | 38 | 24.9% | 10.5% | 20 | 24.1% | 25.0% |
| 0.3 to 0.4 | 32 | 33.3% | 9.4% | 50 | 34.6% | 28.0% |
| 0.4 to 0.5 | 21 | 45.7% | 28.6% | 15 | 46.0% | 66.7% |
| 0.5 to 0.6 | 15 | 54.7% | 13.3% | 15 | 55.7% | 46.7% |
| 0.6 to 0.7 | 15 | 63.6% | 20.0% | 20 | 63.3% | 80.0% |
| 0.7 to 0.8 | 9 | 75.3% | 66.7% | 22 | 74.8% | 100.0% |
| 0.8 to 0.9 | 21 | 85.4% | 42.9% | 32 | 85.3% | 96.9% |
| 0.9 to 1.0 | 97 | 97.8% | 90.7% | 85 | 96.5% | 98.8% |

On the test set the new model is, if anything, cautious between 60% and 90%: lines in those bins were right more often than the confidence says. The baseline was overconfident nearly everywhere.

Confusion matrix of the new model, strict protocol (rows are the true category, columns the prediction; dots are zero):

| true \ predicted | cash | dine | ent | fees | groc | hlth | home | inc | ins | oth | shop | subs | tax | xfer | trnsp | trvl | util |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Cash & ATM | 1 | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . |
| Dining & coffee | . | 16 | . | . | . | . | . | 1 | . | . | . | . | . | 4 | 1 | . | . |
| Entertainment | . | . | 1 | 1 | . | . | . | 1 | . | . | . | . | . | . | . | 2 | 1 |
| Fees & interest | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . |
| Groceries | . | . | . | . | 8 | . | . | . | . | . | 2 | . | . | . | . | . | . |
| Health & fitness | . | 1 | . | . | . | 5 | . | . | 1 | . | . | . | . | 1 | . | . | . |
| Housing | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . | . |
| Income | . | . | . | . | . | . | . | 51 | . | . | . | . | . | 1 | . | . | . |
| Insurance | . | . | . | . | . | . | . | 1 | 16 | . | . | . | . | . | . | . | . |
| Other | . | 7 | . | . | . | . | . | . | . | . | 1 | 1 | . | . | . | . | . |
| Shopping | . | 3 | . | . | 1 | . | . | . | . | . | 11 | . | . | 5 | . | . | . |
| Subscriptions | . | . | 4 | 1 | . | . | . | 1 | . | . | . | 13 | . | . | . | . | . |
| Taxes | . | . | . | . | . | . | . | . | . | . | . | . | 8 | . | . | . | . |
| Transfers | . | . | . | . | . | . | . | . | . | . | . | . | . | 20 | . | . | . |
| Transport & fuel | . | 1 | . | . | . | . | . | . | . | . | 15 | . | . | . | 9 | . | . |
| Travel | 2 | . | . | . | 2 | . | 1 | . | . | . | . | . | . | . | 3 | 10 | 1 |
| Utilities & phone | . | . | . | 1 | . | 1 | . | 1 | . | . | . | . | . | . | . | . | 20 |

The largest remaining confusions are unseen fuel brands filed as Shopping, shipping lines (Other) taken for Dining or Shopping, streaming services split between Subscriptions and Entertainment, and some shopping lines taken for transfers. The baseline's confusion matrix is in the [full report](../scripts/eval/results/report.md).

## Limitations

The test set is small (259 lines, 111 merchants), so a few points either way are within noise, as the intervals show. Most realistic lines come from one benchmark of US small-business accounts, mapped to personal categories, and a large part of the international data is short narrations without amounts, so the figures are a guide to how the model behaves rather than a promise for any one person's statement. No source had Personal care, Gifts, Education or Housing lines in the test folds. The wrapper patterns in the merchant cleaner were written after reading descriptions from the whole ZeraBooks file, including test rows (descriptions only, never their labels or the model's predictions on them). Version 2 ships trained on every source row, test folds included, because that is the most data available; the numbers above come from models that never saw the rows they were scored on.

## Recurring payments and alerts

There is no public dataset of personal bank statements labelled with which lines are subscriptions and which charges are mistakes, so this part is measured on generated ledgers where the truth is known by construction. `npm run eval:detect` builds them, runs the detectors exactly as the app does (the same importer output, merchant cleaner and categorizer), and writes [scripts/eval/results/detection.md](../scripts/eval/results/detection.md) and `detection.json`.

### The generator

`scripts/eval/detection/generate.ts` draws one fictional household per seed and writes 6 to 24 months of bank lines for it, with US or UK public holidays. Income arrives every two weeks, twice a month, every four weeks or monthly; rent, savings transfers, a car loan, utilities, phone and internet, water and HOA dues each quarter, car insurance monthly, every six months or yearly, and three to eleven subscriptions from a catalogue of thirty (weekly to yearly) follow their own schedules. The noise is the part that matters, and each kind is deliberate. Posting dates drift 0 to 3 days after the charge, and on accounts that do not post at weekends or on holidays they move to the next business day (payroll to the business day before). A charge on the 29th to 31st falls on the last day of shorter months. Recurring charges are sometimes skipped, paused for two or three periods, start part-way through with a free or cheap trial, stop part-way through, and change price once or twice, upwards and occasionally downwards. Several plans can share one merchant (two or three Apple plans, two Google plans, a Kindle plan among Amazon orders). Heating and electricity bills follow the seasons, phone bills move by small taxes and card payments vary widely. Ordinary spending has its own traps: a grocery shop on the same weekday every week, the same coffee bought several times a week, transit fares, refunds, December shopping and large legitimate one-offs such as flights or furniture.

Planted problems are duplicate charges (some refunded a few days later), a charge several times what a merchant usually takes, a large charge at a merchant never seen before, bank fees and subscription price rises. "Several times" means 4 to 9 times the merchant's median, and further out for merchants whose charges already vary a lot (exp(3.5 to 4.5 times the spread of their log amounts)), because four times the median is an ordinary basket at a shop that sells anything. Large legitimate one-offs, trial conversions and the first bill of a yearly or half-yearly plan are marked neutral: an alert on them is reasonable but is not counted as a catch.

### How it is scored

A detected recurring item is right when at least half of its lines belong to one true series and it covers at least half of that series; a second item matching the same series counts as wrong. Recall counts only series that could be found at all: at least 4 charges for weekly, 3 for every two weeks, four-weekly and monthly, 2 for quarterly and longer, and at least 3 whenever the amounts differ, since two charges of different amounts cannot be told from two purchases. Card payments, whose amounts swing widely, are optional: finding one is neither credit nor a mistake. An alert is right when the line it points at is a planted problem; a price-increase alert is right when its series rose within ten days of the date it gives. "Precision, all" counts alerts on neutral lines as wrong; "neutral left out" does not. Alerts on the badge are the medium and high ones that the app counts in its navigation. Intervals are 95% percentile intervals from 1,000 resamples of whole ledgers.

Development ledgers (seeds 1 to 150) were used to look at failures and to choose thresholds. The held-out test ledgers (seeds 100001 to 100200) were scored once, after the detectors were final. Both splits come from the same generator, so the test guards against tuning to particular households, not against the generator's own assumptions: a detector tuned to this noise model can still meet statements that behave differently. The baseline is the detector code as it shipped before this work, frozen in `scripts/eval/baseline/recurring.ts` and `anomalies.ts`.

### Results on the held-out ledgers

200 ledgers, 156,347 lines, 228.1 years of history and 3,265 true series.

| Measure | Before | After | After, 95% interval |
|---|---:|---:|---|
| Recurring: precision | 97.4% | 99.7% | 99.5% to 99.9% |
| Recurring: recall | 85.2% | 98.8% | 98.4% to 99.2% |
| Recurring: schedule right, of those found | 95.2% | 99.8% | 99.6% to 99.9% |
| Price rises: precision | 92.1% | 96.2% | 94.4% to 98.0% |
| Price rises: recall | 70.7% | 96.7% | 94.5% to 98.7% |
| Alerts: precision, all | 8.0% | 72.7% | 69.7% to 75.6% |
| Alerts: precision, neutral left out | 8.2% | 93.1% | 90.9% to 94.9% |
| Alerts: planted problems caught, any severity | 90.4% | 96.8% | 95.8% to 97.6% |
| Alerts on the badge: precision | 4.2% | 59.1% | 56.1% to 62.2% |
| False alarms per year of history | 75.4 | 0.5 | 0.4 to 0.7 |

The development ledgers gave the same picture (recurring precision 97.8% to 99.6%, recall 86.5% to 99.0%, false alarms per year 66.1 to 0.5), so the thresholds did not overfit those particular seeds. Per-schedule recall and precision, per-detector precision and the catch rate for each kind of planted problem are in [detection.md](../scripts/eval/results/detection.md). Twice-monthly and four-weekly schedules did not exist before, so every such series used to be reported with the wrong schedule; weekly recall rose from 56% to 100% and weekly precision from 40% to 100%.

### A second check on the app's own sample statements

These figures were measured on generated households, and a review found that they did not carry over in full. On the app's own sample statement generator (`src/core/demo.ts`, written separately from the benchmark generator), the first v2 detectors reported random purchases as recurring: three cinema tickets of 65.88, 81.40 and 83.07 as a monthly plan, two outdoor-shop purchases of 42.32 and 42.86 a quarter apart as a quarterly one, three hardware-store visits as a fortnightly one. Over sample seeds 1 to 60 it happened 16 times, against 4 times for the 2.0 detectors. Three rules were added after looking at seeds 1 to 30 only: two charges must have the same amount, three charges of varying size count as a series only for bills (utilities, rent, insurance, fees, taxes and income), and weekly charges may stray at most 25% from their typical amount.

The sample has no labelled series, but it is known which lines it writes on a schedule, so a reported series made only of random purchases is a false subscription. On seeds 31 to 60, scored once after the rules were fixed, the first v2 detectors reported 9 such series, the 2.0 detectors 4 and the current ones none. On seeds 1 to 30 those counts were 7, 0 and 1; the one left is six Venmo payments of varying size read as monthly. The table in [detection.md](../scripts/eval/results/detection.md) is regenerated by `npm run eval:detect`. On the held-out generated households the new rules cost a little recall (99.1% to 98.8%) and gained a little precision (99.6% to 99.7%). The sample check is small and the sample generator is simple, so it shows that the benchmark figure is not the whole story rather than giving a second precise figure.

Not everything improved. Overcharges are caught a little less often (100.0% before, 95.9% after), because "higher than usual" now allows for how much a merchant's charges vary. Duplicates are caught as often as before, but fewer of them reach the badge (86.7% before, 77.1% after): a pair at the price you always pay at a merchant is now low severity or, under $20, not mentioned, so a planted double charge of your usual coffee goes unnoticed. Most fee alerts stay low severity by design, which is why the badge catches only a tenth of planted fees in both versions. Most of the remaining "wrong" alerts are category outliers and first charges on legitimate one-offs, which is what the neutral-left-out column shows.

### What changed in the detectors

Recurring detection now splits a merchant into price tiers when several plans run side by side, checks each tier on its own and joins tiers that follow one another in time, so a price change stays one series. A gap of two or three periods counts as a missed charge rather than a broken schedule, and a stray extra charge is ignored when measuring gaps. For fixed-price series, a charge that posted a few days late is recognised from the pair of gaps around it. Twice-monthly and four-weekly schedules were added, and close schedules are told apart by the average period over the whole run rather than by whichever fits first. Weekly series must keep a steady amount, which removes the Saturday grocery shop, while monthly bills that drift with the seasons are accepted when each bill is close to the one before. A price rise is measured between the last two runs of identical amounts, so an introductory price no longer hides it, and one last charge far from a steady price is treated as a one-off rather than a new price.

Alerts skip charges that are regular instalments of a detected recurring series, which removes, for example, a car loan filed under transport being called an unusual transport charge every month. "Higher than usual" uses a threshold of exp(3.5 times the merchant's spread of log amounts) times its median, at least 2.5 times, with the spread shrunk towards 0.7 with the weight of eight charges while the history is short; these three values were chosen from a grid of 30 on the development ledgers only. Identical charges are not called duplicates when that exact amount appears at least five times at the merchant in the whole history. A fee alert needs a fee word in the description, so a membership filed under fees by the categorizer no longer raises one. A large first payment to a new payee is mentioned even when the categorizer filed it as a transfer, unless the line says it moves money between your own accounts or pays a card.

## Import coverage

Most people will only ever import a file their bank produced, so the question here is simple: how many real-world export layouts does Confidant read correctly with no manual mapping? Real statements cannot be published, so `npm run eval:import` writes one synthetic file per layout and checks the result against the transactions it wrote. A file counts as read correctly only when every row comes out with the right date, the right signed amount and a description that contains the payee, no extra rows appear (opening balances, reverted card payments and summary lines must be skipped), and, when the file states its currency, the currency is right. The full tables are in [scripts/eval/results/import.md](../scripts/eval/results/import.md), and the files themselves are in `src/core/fixtures/statements/`, where a unit test reads every one of them on each `npm test`.

### The corpus

The development corpus has 48 files from 44 banks and card issuers, plus one Quicken export. The 41 CSV and text files come from 40 of them, in the United States (Chase checking and card, Bank of America, Wells Fargo, Citi, Capital One, American Express, Discover, U.S. Bank), the United Kingdom (Barclays, Barclaycard, HSBC, Lloyds, Nationwide, NatWest, Monzo, Starling, Revolut), the euro area (ING, Rabobank and ABN AMRO in the Netherlands, Deutsche Bank, Sparkasse, N26 and DKB in Germany, BNP Paribas Fortis, BBVA, Boursorama), India (HDFC, ICICI, SBI, Axis, Kotak), Pakistan (HBL, Meezan, UBL, Bank Alfalah) and Australia (CommBank, ANZ, Westpac, NAB). Each one copies the shape of that bank's export as published or commonly seen: preambles and title blocks, headerless files, newest-first order, tab and semicolon delimiters, day-first, month-first, text-month and eight-digit dates, decimal commas, Indian digit grouping, currency symbols or codes inside the amounts, separate debit and credit columns, type columns such as "Dr / Cr" or "Af Bij", payer and payee columns, a status column and a value-date column next to the transaction date. The other 7 files are structured formats: CAMT.053 versions 2 and 8 (one with a namespace prefix and a card payment described only in free text), MT940 in the Dutch slash-keyed style and the German ?20 style inside a SWIFT envelope, and QIF from Quicken (with dates such as 1/ 5'25), CommBank and a credit card account.

The layouts are written from documentation and published examples, not from real files, so a bank that has changed its export, or a column this corpus does not have, can still trip the importer. To estimate that, 10 more layouts (PNC, Ally, TSB, ING Deutschland, comdirect, Crédit Agricole, bunq, IDFC FIRST Bank, MCB Bank and Up) were written only after the importer changes were finished and were scored once, with nothing changed for them afterwards.

### Results

| Files | Importer | Read correctly | Read correctly apart from currency | Stated currency found |
|---|---|---:|---:|---:|
| Development, 41 CSV | Before | 20 | 28 | 0 of 15 |
| Development, 41 CSV | After | 41 | 41 | 15 of 15 |
| Development, 7 structured | Before | 0 | 0 | 0 of 4 |
| Development, 7 structured | After | 7 | 7 | 4 of 4 |
| Held out, 10 CSV | Before | 5 | 7 | 0 of 4 |
| Held out, 10 CSV | After | 10 | 10 | 4 of 4 |

The importer before this work had no idea of currency, so the "apart from currency" column is the fair comparison: 28 of 41 CSV files before and 41 of 41 after, and 7 of 10 before and 10 of 10 after on the held-out files. The perfect development score is expected, because the fixes were made by looking at those failures, and should not be read as "every bank works". The held-out score is the better guide, and with 10 files it is a small sample.

### What was wrong, and what changed

The failures before fell into a few groups. A "Value Date" or "Value Dt" column was taken for the amount, because the amount pattern matched any header starting with "value" (HDFC, HBL). Dotted German dates such as 20.02.25 were counted as numbers with a decimal point, so the decimal comma was missed and every amount came out a hundred times too large (Sparkasse, DKB). Debit and credit headers written as "DR" and "CR" (Axis), a type column written "Dr / Cr" (Kotak) and a posting date chosen over the transaction date (Bank Alfalah) gave wrong signs or dates. In headerless files a running balance was taken for the amount (ABN AMRO), and a card statement with separate payment and purchase columns was read with a data row as its header (Barclaycard). The description was often a transaction ID or a generic reference rather than the payee (Monzo, Starling, ING, Sparkasse), and with payer and payee in two columns, incoming money was described by the account holder's own name (DKB). A reverted card payment was imported as spending (Revolut).

The importer now ranks date columns (transaction date, then a plain date, then booking or posting date, then value date) and never reads a date column as an amount. Decimal detection ignores date cells. When there is no amount header, it looks at the numbers: two sparse columns that are never filled on the same row are money out and money in, and a column that moves by another column's amount on each row is a running balance. The header row is the one with the most header words and no dates. The description is the payee or counterparty column when the file has one, with a free-text column as a fallback on rows where the payee is empty, and identifier-like columns are passed over; with payer and payee columns, the account holder's name (the value on most rows) is dropped. Rows whose status says reverted, declined, failed or cancelled are skipped, as are opening and closing balance lines. Finally, the importer reads the currency a file states, from a currency column, a code or symbol in the amount header (such as "Amount (GBP)" or "Betrag (€)"), symbols or codes in the amounts themselves, or a code in the lines above the header, and keeps it with every transaction. A column named Currency is believed when nearly all its values look like three-letter codes, so one trip in a currency outside the common list (ISK, say) no longer costs the whole column, and each row keeps its own code. A balance line must be nothing but a balance phrase with a date or an amount, so a purchase at New Balance or a café called Saldo is not mistaken for one.

After a review, the structured-format readers were made linear in the size of the file. They had used lazy patterns such as `<Ntry>([\s\S]*?)</Ntry>`, which in a hostile file with many opening tags and no closing one scan to the end from every tag: a 600 KB CAMT file blocked the browser for 26.5 seconds. Elements are now found with `indexOf` in one pass, and the SWIFT envelope is removed with a brace counter; the same 600 KB file is now rejected in a few milliseconds, and a unit test holds 1 MB versions of seven such files to under a second each.

CAMT.053 (and the CAMT.052 and CAMT.054 reports, which share its entry layout), MT940 and QIF are new. CAMT entries are signed by their credit or debit indicator, dated by booking date, described by the counterparty (the creditor for money out, the debtor for money in) or else the remittance text, and pending entries are left out. MT940 reads the currency from the opening balance, the booking date and sign from each :61: line (including reversals and a booking date in the new year), and the name or SEPA purpose from structured or slash-keyed :86: lines. QIF reads bank, cash and card accounts, skips category and investment lists, and works out the date order and decimal mark from the whole file.

## Reproducing

Run `npm run eval`. It downloads the datasets if needed, checks their hashes, runs the cross-validation and the test, and rewrites `scripts/eval/results/` (JSON and `report.md`), `src/core/calibration.json` and `src/core/evaluation.json`, which holds the few numbers the app shows in its method notes. `npm run eval:corpus` rebuilds the shipped training corpus, `src/core/corpus.json`. The split, the mappings and every model are deterministic, so a second run gives the same numbers unless an upstream file changed, in which case the fetch step says so.

`npm run eval:detect` regenerates the detection ledgers, scores both detector versions and rewrites `scripts/eval/results/detection.json` and `detection.md`; it needs no download and takes about half a minute.

`npm run eval:import` rewrites the statement fixtures in `src/core/fixtures/statements/` with their expected transactions in `truth.json`, scores the importer as it shipped before this work (frozen in `scripts/eval/baseline/csv.ts`) and the current one, and writes `scripts/eval/results/import.json` and `import.md`; it takes a few seconds.
