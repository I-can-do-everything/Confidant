/**
 * Mappings from each dataset's own labels to Confidant's 20 categories.
 *
 * A label that has no honest equivalent for a personal account (wages paid to
 * staff, cost of goods, advertising, loan principal) is dropped rather than
 * forced into a category. Where one source label covers two of Confidant's
 * categories, a short, documented rule on the description decides, and the rule
 * only looks at words that a person reading the line would use the same way.
 * docs/EVALUATION.md lists every mapping in prose.
 */
type Rule = [RegExp, string | null];

/** First matching rule wins; null drops the row. */
function byRules(text: string, rules: Rule[], fallback: string | null): string | null {
  for (const [re, cat] of rules) if (re.test(text)) return cat;
  return fallback;
}

// ZeraBooks chart of accounts (US small business) -> personal categories.
const ZERA: Record<string, string | null> = {
  '1000': 'transfer', // transfer between own accounts
  '1500': 'shopping', // equipment (Apple Store and similar)
  '2100': 'transfer', // credit card payment
  '2300': 'taxes', // sales tax payment
  '2700': null, // loan payment: Confidant has no loan category
  '3000': 'transfer', // owner money in from a personal account
  '3100': 'transfer', // owner money out to a personal account
  '4000': 'income',
  '4900': null, // refunds to customers: a business concept
  '5000': null, // cost of goods: the same Costco run is groceries for a person
  '5100': null, // subcontractors
  '5200': 'transport', // fuel
  '6000': null, // wages paid to staff
  '6010': null, // payroll taxes and fees
  '6100': 'housing', // rent
  '6110': 'utilities',
  '6120': 'utilities', // phone and internet
  '6200': 'subscriptions', // software and subscriptions
  '6210': null, // advertising
  '6220': 'dining', // meals
  '6230': 'travel', // travel; rideshare is moved to transport below
  '6240': 'transport', // vehicle and fuel
  '6250': 'shopping', // office supplies
  '6260': null, // repairs and maintenance: contractors and hardware, ambiguous
  '6270': 'insurance',
  '6280': null, // professional fees
  '6290': 'fees', // bank and merchant fees
  '6300': 'other', // shipping and postage (Confidant files the post office under Other)
  '6310': null, // dues and memberships
  '6320': 'education',
  '6350': 'taxes', // taxes and licences
  '6360': null, // clinical supplies
  '8000': 'income', // interest income
  '9999': null, // "ask the client"; ATM, Venmo and Zelle lines are mapped below
};

export function mapZera(account: string, description: string): string | null {
  const d = description.toUpperCase();
  if (account === '6230' && /\b(UBER|LYFT|TAXI)\b/.test(d)) return 'transport';
  if (account === '9999') return byRules(d, [[/\bATM\b/, 'cash'], [/\b(VENMO|ZELLE)\b/, 'transfer']], null);
  return account in ZERA ? ZERA[account] : null;
}

const SUBSCRIPTION_WORDS = /\b(SUBSCRIPTION|PREMIUM|STREAMING|PLAN|MONTHLY BILL|NETFLIX|SPOTIFY|HOTSTAR|IPLAYER|NOW TV|PEACOCK|CRAVE|SONY LIV|JIOSAAVN|CBC GEM|DISNEY)\b/;

export function mapAditya(label: string, description: string): string | null {
  const d = description.toUpperCase();
  switch (label) {
    case 'Groceries': return 'groceries';
    case 'Food & Dining': return 'dining';
    case 'Transport': return 'transport';
    case 'Utilities': return 'utilities';
    case 'Shopping': return 'shopping';
    case 'Entertainment': return SUBSCRIPTION_WORDS.test(d) ? 'subscriptions' : 'entertainment';
    case 'Healthcare': return 'health';
    case 'Insurance': return 'insurance';
    case 'Investments': return 'transfer'; // Confidant files brokerage and fund purchases as transfers
    case 'Travel & Booking': return 'travel';
    case 'Income': return 'income';
    case 'Refund / Cashback': return /\bCASHBACK\b/.test(d) ? 'income' : null; // a refund belongs to the merchant's category
    default: return null;
  }
}

/** DeepamRor has 25 templates; each is mapped on its own. */
const DEEPAM: Record<string, string | null> = {
  'Swiggy food delivery': 'dining',
  'Zomato order payment': 'dining',
  'Restaurant bill payment': 'dining',
  'Cafe coffee purchase': 'dining',
  'Bakery item purchase': 'dining',
  'Supermarket shopping bill': 'groceries',
  'Electronics store payment': 'shopping',
  'Amazon online shopping': 'shopping',
  'Flipkart purchase': 'shopping',
  'Clothing store purchase': 'shopping',
  'Crypto investment transfer': 'transfer',
  'Demat account funding': 'transfer',
  'Stock market purchase': 'transfer',
  'Mutual fund SIP investment': 'transfer',
  'PPF account contribution': 'transfer',
  'Home loan EMI deduction': 'housing',
  'Bike loan installment': 'transport', // Confidant files vehicle loans under transport
  'Credit card EMI payment': null,
  'Personal loan EMI': null,
  'Loan EMI auto debit': null,
  'Uber ride payment': 'transport',
  'Ola cab booking': 'transport',
  'Flight ticket purchase': 'travel',
  'Hotel stay payment': 'travel',
  'Train ticket booking IRCTC': 'travel',
};

export function deepamTemplate(narration: string): string {
  return narration.replace(/\s*Ref\d+\s+Amt\d+\s+INR\s*$/i, '').trim();
}
export function mapDeepam(narration: string): string | null {
  return DEEPAM[deepamTemplate(narration)] ?? null;
}

const EXPENSEFLOW: Record<string, string | null> = {
  Groceries: 'groceries', 'Online Purchase': 'shopping', 'Gas Station': 'transport', Income: 'income', Dining: 'dining',
  'Fast Food': 'dining', 'ATM Withdrawal': 'cash', 'Cash Withdrawal': 'cash', Entertainment: 'entertainment',
  Transfer: 'transfer', Shopping: 'shopping', Electronics: 'shopping', Books: 'shopping', Toys: 'shopping', Pets: 'shopping',
  Home: 'shopping', Utilities: 'utilities', Investments: 'income', Health: 'health', Medical: 'health',
  Subscriptions: 'subscriptions', Subscription: 'subscriptions', Reimbursement: 'income', Rebate: 'income',
  Savings: 'income', Sales: 'income', 'Service Fee': 'fees', Travel: 'travel', Auto: 'transport',
  // dropped: a refund belongs to the merchant's category; the rest are too vague
  Refund: null, Deposit: null, Gift: null, Sports: null, Repayment: null,
};
export function mapExpenseFlow(label: string): string | null {
  return EXPENSEFLOW[label.trim()] ?? null;
}

// ---- keyword dictionaries (training only) ----

const OPENCOUNT: Record<string, string | null> = {
  taxes: 'taxes', health: 'health', home: 'shopping', groceries: 'groceries', food: 'dining', transport: 'transport',
  lodging: 'travel', travel: 'travel', culture: 'entertainment', activities: 'entertainment', subscriptions: 'subscriptions',
  finance: null, bills: 'utilities', care: 'personal', education: 'education', shopping: 'shopping',
  pets: null, family: null, // no matching category
};
export function mapOpencount(group: string, kw: string): string | null {
  const k = kw.toLowerCase();
  if (group === 'transport' && /\b(flights?|vol|avion|plane|airline|ryanair|easyjet|air france|vueling|transavia|lufthansa|klm|car rental|location voiture|eurostar|thalys)\b/.test(k)) return 'travel';
  if (group === 'lodging' && /\b(rent|loyer|apartment|appartement|logement|miete|huur)\b/.test(k)) return 'housing';
  if (group === 'bills') return byRules(k, [[/(insurance|assurance|mutuelle|versicherung|seguro|assicurazione|verzekering)/, 'insurance'], [/^(bill|facture|rechnung|factura|bolletta)$/, null]], 'utilities');
  if (group === 'culture' && /\b(kindle|audible)\b/.test(k)) return 'subscriptions';
  if (group === 'culture' && /(book|livre|librairie|buch|libro|libreria|boek|manga|^bd$|instrument|guitar|piano|ukulele|violon|violin|vinyl|disque|^cd$|album|sheet music|music store|partition)/.test(k)) return 'shopping';
  if (group === 'activities' && /(gym|fitness|basic fit|climbing|escalade|piscine)/.test(k)) return 'health';
  if (group === 'finance')
    return byRules(k, [
      [/(fee|frais|cotisation|commission|comision|commissione|agios|gebuhr|kontofuhrung|overdraft)/, 'fees'],
      [/^(atm|cash withdrawal|withdrawal|retrait|retrait dab|dab|geldautomat|bargeld|cajero|retirada|prelievo|bancomat|geldautomaat|pinautomaat|levantamento)$/, 'cash'],
      [/(savings|investment|brokerage|etf|crypto|bitcoin|transfer|virement|vir sepa|epargne|livret|plan epargne|bourse|sparplan|uberweisung|ahorro|inversion|transferencia|risparmio|investimento|bonifico|belegging|overschrijving|poupanca|trade republic|degiro|coinbase|binance|kraken|bitpanda|etoro|scalable capital)/, 'transfer'],
      [/(mortgage|pret immobilier|credit immobilier|hypotheek|hipoteca|mutuo)/, 'housing'],
    ], null);
  return OPENCOUNT[group] ?? null;
}

const ATHAR: Record<string, string | null> = {
  'cat-restaurant': 'dining', 'cat-coffee': 'dining', 'cat-groceries': 'groceries', 'cat-travel': 'travel',
  'cat-subscriptions': 'subscriptions', 'cat-clothing': 'shopping', 'cat-electronics': 'shopping', 'cat-public-transport': 'transport',
  'cat-gas': 'transport', 'cat-medical': 'health', 'cat-gym': 'health', 'cat-utilities': 'utilities', 'cat-telecom': 'utilities',
  'cat-education': 'education', 'cat-home-maintenance': null, 'cat-other-expense': null, 'cat-debt': null,
};
export const mapAthar = (cat: string) => ATHAR[cat] ?? null;

const SPIRIT: Record<string, string | null> = {
  income: 'income', 'income.cashback': 'income', transfers: 'transfer', housing: 'housing', bills: 'utilities', groceries: 'groceries',
  eating_out: 'dining', transport: 'transport', car: 'transport', shopping: 'shopping', subscriptions: 'subscriptions', health: 'health',
  insurance: 'insurance', travel: 'travel', entertainment: 'entertainment', home: 'shopping', diy: 'shopping', garden: 'shopping',
  gifts: 'gifts', cash: 'cash', fees: 'fees', pets: null, unknown: null,
};
export function mapSpirit(id: string, kw: string): string | null {
  const k = kw.toLowerCase();
  if (id === 'housing' && k === 'council tax') return 'taxes';
  if (id === 'subscriptions' && k === 'gym') return 'health';
  if (id === 'car' && k === 'dvla') return 'taxes';
  // single generic words that would teach the model the wrong thing on their own
  if (['gas', 'charge', 'interest', 'cash', 'payment to', 'transfer', 'next'].includes(k)) return null;
  return SPIRIT[id] ?? null;
}

const OPENDASH: Record<string, string | null> = {
  'Internal transfers': 'transfer', 'Eating out': 'dining', Groceries: 'groceries', Transport: 'transport', Subscriptions: 'subscriptions',
  'Bills & utilities': 'utilities', Housing: 'housing', Fitness: 'health', Health: 'health', Entertainment: 'entertainment',
  Travel: 'travel', Shopping: 'shopping', Cash: 'cash', 'Fees & interest': 'fees',
};
export function mapOpendash(cat: string, kw: string): string | null {
  const k = kw.toUpperCase().trim();
  if (cat === 'Bills & utilities' && /(INSURANCE|AVIVA|ADMIRAL|DIRECT LINE|HASTINGS|LV=|CHURCHILL)/.test(k)) return 'insurance';
  if (cat === 'Bills & utilities' && /COUNCIL/.test(k)) return 'taxes';
  if (cat === 'Entertainment' && /^(PUB|BAR|BREWDOG|WETHERSPOON|J D WETHERSPOON)$/.test(k)) return 'dining';
  if (cat === 'Shopping' && /^(BOOTS|SUPERDRUG)$/.test(k)) return 'health';
  if (cat === 'Transport' && k === 'DVLA') return 'taxes';
  // fragments too short or generic to stand alone as a description
  if (k.length < 3 || ['LINK', 'JET', 'BP', 'EE', 'O2', 'SKY', 'BT', 'SSE', 'EMR', 'SWR', 'GLL', 'NCP', 'VUE', 'BAR', 'BOWL', 'NEXT', 'PAYPAL', 'THREE', 'COUNCIL', 'LEON', 'PRET', 'SPAR', 'COOP', 'LIME', 'LIME*', 'GULF', 'AXS', 'RIOT', 'CLIMB', 'UNARRANGED'].includes(k)) return null;
  return OPENDASH[cat] ?? null;
}
