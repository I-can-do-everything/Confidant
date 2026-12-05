/**
 * Public, licensed datasets used to evaluate (and partly train) the categorizer.
 *
 * Files are fetched through jsDelivr's GitHub mirror into a gitignored cache
 * (.cache/datasets) by `npm run eval:fetch`. Each file is pinned by SHA-256, so a
 * changed upstream file is reported instead of silently changing the numbers.
 * Nothing here is bundled into the app: only the derived training corpus
 * (src/core/corpus.json) and the results JSON are committed.
 */
export interface SourceFile {
  /** Path inside the repository. */
  path: string;
  sha256: string;
}

export interface Source {
  id: string;
  /** owner/repo on GitHub. */
  repo: string;
  ref: string;
  licence: string;
  /** 'txn': labelled bank or card lines; 'dict': merchant or keyword lists with a category. */
  kind: 'txn' | 'dict';
  description: string;
  files: SourceFile[];
}

export const SOURCES: Source[] = [
  {
    id: 'zerabooks',
    repo: 'ZeraBooks/transaction-categorization-benchmark',
    ref: 'main',
    licence: 'CC BY 4.0 (data), MIT (code)',
    kind: 'txn',
    description: '3,170 fictional small-business bank lines from 12 US businesses with real merchant names, wrapped the way three bank styles print them, labelled with a 34-account chart of accounts.',
    files: [
      { path: 'data/transactions.csv', sha256: 'ded34e00bb2c48f7525ee5c121dffc581c3cfcd21a6d40891c04db23173b52cb' },
      { path: 'data/labels.csv', sha256: 'a1aefb13bb4414c787b936826cedd236fb45bb3ed6549aa28de4ea8a493bc1fd' },
    ],
  },
  {
    id: 'alwaysaditya',
    repo: 'AlwaysAditya/Bank-Statement-Processing-and-Classification-System',
    ref: 'main',
    licence: 'MIT',
    kind: 'txn',
    description: 'Labelled bank narrations from India, the UK, Canada, Australia and the US (UPI, NEFT and card lines) in 12 categories.',
    files: [
      { path: 'data/labeled_transactions.csv', sha256: 'b789532fb2eda401dd6fdab77e415ad56b30af7e24d6a0d107458a6d53085809' },
      { path: 'data/train_transactions.csv', sha256: '5256f2fb4b53bd47bc3acb69d49c55398e730ee66b4b571b97b7e757014b446d' },
      { path: 'data/test_transactions.csv', sha256: '9db081d03b0087ac8c2d8070a2b4bff6cf0421d87115273fd5798891accad7fe' },
    ],
  },
  {
    id: 'deepamror',
    repo: 'DeepamRor/Banking-Transaction-Text-Categorization-Dataset',
    ref: 'main',
    licence: 'Apache-2.0',
    kind: 'txn',
    description: '11,000 synthetic Indian bank narrations in 5 categories. They come from 25 templates with random reference numbers, so only one line per template is kept.',
    files: [
      { path: 'financial_transactions_train.csv', sha256: 'b28ca4a232b4a3970708c3e498701043feabedc5853c9ec50680c4a67a8e6b9f' },
      { path: 'financial_transactions_test.csv', sha256: '84e5000fbe45124afa0aeae252c0e962f33cdf1a3eca817ee23b5d68df221f26' },
    ],
  },
  {
    id: 'expenseflow',
    repo: 'mar1boroman/ExpenseFlow',
    ref: 'main',
    licence: 'MIT',
    kind: 'txn',
    description: '180 synthetic debit-card and transfer lines with signed amounts in 34 personal categories.',
    files: [{ path: 'data/train.csv', sha256: '7dc6188f5af752de530e2f3ae6566fbc35269f876b018211afd6bcec613dc030' }],
  },
  {
    id: 'opencount',
    repo: 'zedensix/opencount',
    ref: 'main',
    licence: 'MIT',
    kind: 'dict',
    description: 'Category keywords in English, French, German, Spanish, Italian, Dutch and Portuguese.',
    files: [{ path: 'src/lib/category-keywords.json', sha256: 'cda6131d75fcb4e35db60f8a5c33bdc896f51a9d1c13865d31f1df176468783a' }],
  },
  {
    id: 'athar',
    repo: 'wa1939/athar',
    ref: 'main',
    licence: 'Apache-2.0',
    kind: 'dict',
    description: 'Merchant patterns for Saudi Arabia and the Gulf, plus common UK and European chains.',
    files: [{ path: 'core/data/src/main/assets/seed_merchant_catalog.json', sha256: '987f31fe4cd1cf1fbc31b77562838b7da9dcd393361592a9e8c4c20f67ad711b' }],
  },
  {
    id: 'spiritslo',
    repo: 'SpiritSLO-UK/HomeAssistant-expenses-analytics',
    ref: 'main',
    licence: 'Apache-2.0',
    kind: 'dict',
    description: 'UK category library with merchant keywords.',
    files: [{ path: 'backend/app/category_library/defaults.json', sha256: '53bcecce1238b1ebeb2fa5d81cb3ff9f71ac4daaf3c6b98ca36b6f7ef36e025e' }],
  },
  {
    id: 'opendash',
    repo: 'mahdi1190/opendash',
    ref: 'main',
    licence: 'MIT',
    kind: 'dict',
    description: 'UK merchant keyword rules for a personal finance dashboard.',
    files: [{ path: 'lib/finance/default-rules.json', sha256: '8cc998a62a780c2426c37e55f776d65e6c3a7ca17c4c0f5f5967245921197d48' }],
  },
];

export const CACHE_DIR = '.cache/datasets';
export const sourceUrl = (s: Source, f: SourceFile) => `https://cdn.jsdelivr.net/gh/${s.repo}@${s.ref}/${f.path}`;
export const homepage = (s: Source) => `https://github.com/${s.repo}`;
