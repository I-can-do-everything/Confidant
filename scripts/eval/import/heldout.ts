/**
 * Held-out statement layouts. These were written after the importer changes were
 * finished and were scored once, without changing the importer for them, so their
 * result is an honest estimate of how the importer does on exports it was not
 * shaped around. Same rules as ./layouts.ts: the column names and formats follow
 * each bank's published or commonly seen export; every value is invented.
 */
import { DAY_MS } from '../../../src/core/types';
import { balances, credit, debit, fmtDate, fmtNum, lines, newestFirst, row, type Layout } from './layouts';

export const HELDOUT: Layout[] = [
  {
    id: 'us-pnc',
    bank: 'PNC',
    country: 'US',
    product: 'current account',
    currency: 'USD',
    statesCurrency: false,
    reference: 'PNC Online Banking CSV (Date, Description, Withdrawals, Deposits, Balance) with dollar signs',
    file: 'heldout/pnc.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Date,Description,Withdrawals,Deposits,Balance', ...newestFirst(t.map((x, i) => row([fmtDate(x.date, 'MM/DD/YYYY'), x.description, debit(x.amount, { symbol: '$', thousands: ',' }), credit(x.amount, { symbol: '$', thousands: ',' }), fmtNum(bal[i], { symbol: '$', thousands: ',' })])))]);
    },
  },
  {
    id: 'us-ally',
    bank: 'Ally Bank',
    country: 'US',
    product: 'savings',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Ally Bank CSV (Date, Time, Amount, Type, Description) with ISO dates and spaces after commas',
    file: 'heldout/ally.csv',
    render: (t) => lines(['Date, Time, Amount, Type, Description', ...newestFirst(t.map((x) => [fmtDate(x.date, 'YYYY-MM-DD'), '00:00:00', fmtNum(x.amount), x.amount < 0 ? 'Withdrawal' : 'Deposit', x.description].join(', ')))]),
  },
  {
    id: 'uk-tsb',
    bank: 'TSB',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'TSB CSV (Transaction date, Transaction type, Sort code, Account number, Transaction description, Debit amount, Credit amount, Balance)',
    file: 'heldout/tsb.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Transaction date,Transaction type,Sort code,Account number,Transaction description,Debit amount,Credit amount,Balance', ...newestFirst(t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YYYY'), x.amount < 0 ? 'DEB' : 'FPI', "'77-00-00", '12345678', x.description, debit(x.amount), credit(x.amount), fmtNum(bal[i])])))]);
    },
  },
  {
    id: 'de-ingde',
    bank: 'ING Deutschland',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'ING Deutschland Umsatzanzeige CSV: key-value preamble, then Buchung;Valuta;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung',
    file: 'heldout/ing-de.csv',
    render: (t) => {
      const bal = balances(t);
      const n = (x: number) => fmtNum(x, { decimal: ',', thousands: '.' });
      return lines([
        'Umsatzanzeige;Datei erstellt am: 01.03.2025 10:00',
        '',
        'IBAN;DE00 5001 0517 0123 4567 89',
        'Kontoname;Girokonto',
        'Bank;ING',
        'Kunde;Alex Sample',
        'Zeitraum;01.01.2025 - 28.02.2025',
        `Saldo;${n(bal[bal.length - 1])};EUR`,
        '',
        'Sortierung;Datum absteigend',
        '',
        'In der CSV-Datei finden Sie alle bereits gebuchten Umsätze. Die vorgemerkten Umsätze werden nicht aufgenommen, auch wenn sie in Ihrem Internetbanking angezeigt werden.',
        '',
        'Buchung;Valuta;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung',
        ...newestFirst(t.map((x, i) => [fmtDate(x.date, 'DD.MM.YYYY'), fmtDate(x.date, 'DD.MM.YYYY'), x.description, x.amount < 0 ? 'Lastschrift' : 'Gehalt/Rente', x.amount < 0 ? 'VISA Debitkarte Kauf' : 'Gehalt Januar', n(bal[i]), 'EUR', n(x.amount), 'EUR'].join(';'))),
      ]);
    },
  },
  {
    id: 'de-comdirect',
    bank: 'comdirect',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'comdirect Girokonto CSV: title rows, Buchungstag;Wertstellung (Valuta);Vorgang;Buchungstext;Umsatz in EUR; with a trailing semicolon and an "Alter Kontostand" footer',
    file: 'heldout/comdirect.csv',
    render: (t) =>
      lines([
        ';',
        '"Umsätze Girokonto";"Zeitraum: 60 Tage";',
        '"Neuer Kontostand";"5.000,00 EUR";',
        '',
        '"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";',
        ...newestFirst(t.map((x) => `"${fmtDate(x.date, 'DD.MM.YYYY')}";"${fmtDate(x.date, 'DD.MM.YYYY')}";"${x.amount < 0 ? 'Lastschrift / Belastung' : 'Übertrag / Überweisung'}";"Auftraggeber: ${x.description} Buchungstext: ${x.amount < 0 ? 'Kartenzahlung' : 'Gehalt'} Ref. 0000000000";"${fmtNum(x.amount, { decimal: ',', thousands: '.' })}";`)),
        '"Alter Kontostand";"2.450,00 EUR";',
      ]),
  },
  {
    id: 'fr-creditagricole',
    bank: 'Crédit Agricole',
    country: 'FR',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'Crédit Agricole CSV export: account preamble, then Date;Libellé;Débit euros;Crédit euros;',
    file: 'heldout/creditagricole.csv',
    render: (t) =>
      lines([
        'Téléchargement du 01/03/2025;',
        'Compte de Dépôt carte n° 00000000000;',
        'Solde au 28/02/2025 5 000,00 €;',
        '',
        'Liste des opérations du compte entre le 01/01/2025 et le 28/02/2025;',
        '',
        'Date;Libellé;Débit euros;Crédit euros;',
        ...newestFirst(t.map((x) => `${fmtDate(x.date, 'DD/MM/YYYY')};"${x.amount < 0 ? 'PAIEMENT PAR CARTE\n' : 'VIREMENT EN VOTRE FAVEUR\n'}${x.description}  ${fmtDate(x.date, 'DD/MM')}  ";${debit(x.amount, { decimal: ',', thousands: ' ' })};${credit(x.amount, { decimal: ',', thousands: ' ' })};`)),
      ]),
  },
  {
    id: 'nl-bunq',
    bank: 'bunq',
    country: 'NL',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: false,
    reference: 'bunq CSV ("Date";"Interest Date";"Amount";"Account";"Counterparty";"Name";"Description") with decimal commas',
    file: 'heldout/bunq.csv',
    render: (t) => lines(['"Date";"Interest Date";"Amount";"Account";"Counterparty";"Name";"Description"', ...t.map((x) => row([fmtDate(x.date, 'YYYY-MM-DD'), fmtDate(x.date, 'YYYY-MM-DD'), fmtNum(x.amount, { decimal: ',', thousands: '.' }), 'NL00BUNQ0123456789', 'NL00RABO0123456789', x.description, x.amount < 0 ? 'Betaling' : 'Salaris'], ';', 'all'))]),
  },
  {
    id: 'in-idfcfirst',
    bank: 'IDFC FIRST Bank',
    country: 'IN',
    product: 'savings',
    currency: 'INR',
    statesCurrency: false,
    reference: 'IDFC FIRST account statement CSV (Transaction Date, Value Date, Particulars, Cheque No., Debit, Credit, Balance) with 05-Jan-2025 dates and lakh grouping',
    file: 'heldout/idfcfirst.csv',
    render: (t) => {
      const bal = balances(t, 250000);
      const lakh = (x: number) => {
        const [i, f] = Math.abs(x).toFixed(2).split('.');
        const head = i.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
        return (x < 0 ? '-' : '') + (head ? `${head},${i.slice(-3)}` : i) + '.' + f;
      };
      return lines(['Transaction Date,Value Date,Particulars,Cheque No.,Debit,Credit,Balance', ...t.map((x, i) => row([fmtDate(x.date, 'DD-MMM-YYYY'), fmtDate(x.date, 'DD-MMM-YYYY'), x.description, '', x.amount < 0 ? lakh(-x.amount) : '', x.amount > 0 ? lakh(x.amount) : '', lakh(bal[i])]))]);
    },
  },
  {
    id: 'pk-mcb',
    bank: 'MCB Bank',
    country: 'PK',
    product: 'current account',
    currency: 'PKR',
    statesCurrency: false,
    reference: 'MCB Internet Banking statement CSV with a title block, then Date, Description, Debit, Credit, Balance and dates like 05-Jan-25',
    file: 'heldout/mcb.csv',
    render: (t) => {
      const bal = balances(t, 500000);
      return lines(['MCB Bank Limited,,,,', 'Account Statement,,,,', 'Account No: 0000000000000,,,,', '', 'Date,Description,Debit,Credit,Balance', ...t.map((x, i) => row([fmtDate(x.date, 'DD-MMM-YY'), x.description, debit(x.amount, { thousands: ',' }), credit(x.amount, { thousands: ',' }), fmtNum(bal[i], { thousands: ',' })]))]);
    },
  },
  {
    id: 'au-up',
    bank: 'Up',
    country: 'AU',
    product: 'current account',
    currency: 'AUD',
    statesCurrency: true,
    reference: 'Up Bank CSV (Time, BSB / Account Number, Transaction Type, Payee, Description, Category, Tags, Subtotal (AUD), Currency, Subtotal (Transaction Currency), Round Up (AUD), Total (AUD), Payment Method, Settled Date)',
    file: 'heldout/up.csv',
    render: (t) =>
      lines([
        'Time,BSB / Account Number,Transaction Type,Payee,Description,Category,Tags,Subtotal (AUD),Currency,Subtotal (Transaction Currency),Round Up (AUD),Total (AUD),Payment Method,Settled Date',
        ...newestFirst(t.map((x) => row([new Date(x.date * DAY_MS + 9.5 * 3600_000).toISOString().replace('T', ' ').slice(0, 19), '633-123 / 000000000', x.amount < 0 ? 'Purchase' : 'Salary', x.description, x.amount < 0 ? 'Card purchase' : 'Pay day', x.amount < 0 ? 'Groceries' : '', '', fmtNum(x.amount), 'AUD', fmtNum(x.amount), '0.00', fmtNum(x.amount), x.amount < 0 ? 'card' : '', fmtDate(x.date + 1, 'YYYY-MM-DD')]))),
      ]),
  },
];
