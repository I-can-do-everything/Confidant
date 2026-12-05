import { describe, expect, it } from 'vitest';
import { displayName, withDisplayName } from './format';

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
