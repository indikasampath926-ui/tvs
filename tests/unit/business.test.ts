import { describe, expect, it } from 'vitest';
import { DEFAULT_BUSINESS, businessContactLine } from '@/lib/business';

describe('businessContactLine', () => {
  it('joins address, phone and email', () => {
    expect(businessContactLine({ ...DEFAULT_BUSINESS, address: 'No. 1, Main St', phone: '045 111 2222', email: 'info@shop.lk' })).toBe(
      'No. 1, Main St • Tel: 045 111 2222 • info@shop.lk',
    );
  });
  it('leaves out empty parts', () => {
    expect(businessContactLine({ ...DEFAULT_BUSINESS, address: '', phone: '045 111 2222', email: '' })).toBe('Tel: 045 111 2222');
    expect(businessContactLine({ ...DEFAULT_BUSINESS, address: '', phone: '', email: '' })).toBe('');
  });
});
