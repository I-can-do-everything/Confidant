import { describe, expect, it } from 'vitest';
import { allAlertsLabel, correctionMessage, displayName, plural, withDisplayName } from './format';

describe('displayName', () => {
  it('title-cases upper-case merchant names for display', () => {
    expect(displayName('BLUE BOTTLE COFFEE')).toBe('Blue Bottle Coffee');
    expect(displayName('MAPLE COURT APTS')).toBe('Maple Court Apts');
    expect(displayName('TRATTORIA DA ROMANO')).toBe('Trattoria da Romano');
    expect(displayName('THE TRAPPIST OAKLAND')).toBe('The Trappist Oakland');
  });
  it('keeps initialisms, codes and known brand casing', () => {
    expect(displayName('PG&E EZ PAY')).toBe('PG&E EZ Pay');
    expect(displayName('CVS')).toBe('CVS');
    expect(displayName('ATM WITHDRAWAL ST')).toBe('ATM Withdrawal ST');
    expect(displayName('OPENAI')).toBe('OpenAI');
    expect(displayName('T-MOBILE')).toBe('T-Mobile');
    expect(displayName('GOFUNDME FOR MARIAS')).toBe('GoFundMe for Marias');
    expect(displayName('STORE #123')).toBe('Store #123');
    expect(displayName('EXAMPLE COFFEE LTD')).toBe('Example Coffee Ltd');
  });
  it('leaves names that already use lower case alone', () => {
    expect(displayName('Blue Bottle Coffee')).toBe('Blue Bottle Coffee');
    expect(displayName('bunq')).toBe('bunq');
    expect(displayName('')).toBe('');
  });
  it('rewrites a quoted merchant inside text', () => {
    expect(withDisplayName('Charged $64.99 twice by AMAZON', 'AMAZON')).toBe('Charged $64.99 twice by Amazon');
    expect(withDisplayName('Bank fee of $3.12', 'OVERDRAFT FEE')).toBe('Bank fee of $3.12');
  });
});

describe('interface copy', () => {
  it('counts with the right noun', () => {
    expect(plural(1, 'alert')).toBe('1 alert');
    expect(plural(8, 'alert')).toBe('8 alerts');
    expect(plural(2, 'category', 'categories')).toBe('2 categories');
    expect(allAlertsLabel(1)).toBe('See the alert');
    expect(allAlertsLabel(8)).toBe('All 8 alerts');
  });
  it('names the merchant in the correction message as the row shows it', () => {
    expect(correctionMessage('THE TRAPPIST OAKLAND', 'Dining & coffee', true, 12)).toBe('The Trappist Oakland is confirmed as Dining & coffee. 12 other transactions from this merchant follow it.');
    expect(correctionMessage('EXAMPLE COFFEE LTD', 'Income', false, 0)).toBe('Example Coffee Ltd is now filed under Income.');
    expect(correctionMessage('PG&E EZ PAY', 'Utilities & phone', false, 1)).toBe('PG&E EZ Pay is now filed under Utilities & phone. 1 other transaction from this merchant follows it.');
  });
});
