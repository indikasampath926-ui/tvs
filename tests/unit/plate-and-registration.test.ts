import { describe, expect, it } from 'vitest';
import { formatPlate, isValidPlate } from '@/lib/plate';
import { cleanBike, cleanCustomer } from '@/lib/registration';
import { UserError } from '@/lib/action-utils';

describe('formatPlate', () => {
  it.each([
    ['wpbaa4821', 'WP BAA-4821'],
    ['WP-BAA 4821', 'WP BAA-4821'],
    ['sg bbf 7740', 'SG BBF-7740'],
    ['cab1234', 'CAB-1234'],
    ['er7777', 'ER-7777'],
    ['123456', '12-3456'],
    ['2504567', '250-4567'],
  ])('%s → %s', (raw, expected) => expect(formatPlate(raw)).toBe(expected));

  it('keeps unrecognised text, upper-cased and trimmed', () => {
    expect(formatPlate('  abc  ')).toBe('ABC');
  });
});

describe('isValidPlate', () => {
  it('accepts the Sri Lankan formats', () => {
    for (const p of ['WP BAA-4821', 'CAB-1234', 'ER-7777', '12-3456', '250-4567']) expect(isValidPlate(p)).toBe(true);
  });
  it('rejects junk and unknown provinces', () => {
    for (const p of ['ABC', 'XX BAA-4821', 'BAA4821', '1-23']) expect(isValidPlate(p)).toBe(false);
  });
});

describe('cleanBike', () => {
  const base = { plateNumber: 'wpbaa4821', makeModel: 'TVS Apache RTR 160', mileage: '15400' };

  it('normalises the plate and numbers', () => {
    const b = cleanBike({ ...base, chassisNo: ' md6abc ', year: '2023' });
    expect(b.plateNumber).toBe('WP BAA-4821');
    expect(b.mileage).toBe(15400);
    expect(b.chassisNo).toBe('MD6ABC');
    expect(b.year).toBe('2023');
    expect(b.engineNo).toBeNull();
  });
  it('rejects an invalid plate', () => {
    expect(() => cleanBike({ ...base, plateNumber: 'hello' })).toThrow(UserError);
  });
  it('requires the model unless quick', () => {
    expect(() => cleanBike({ ...base, makeModel: '' })).toThrow(/Model is required/);
    expect(cleanBike({ ...base, makeModel: '' }, { quick: true }).makeModel).toBe('');
  });
  it('needs a reminder date when service types are picked', () => {
    expect(() => cleanBike({ ...base, serviceTypes: 'Full Service' })).toThrow(/Service Reminder date/);
    const b = cleanBike({ ...base, serviceTypes: 'Full Service', reminderDate: '2027-01-15' });
    expect(b.reminderDate).toBe('2027-01-15');
    expect(b.serviceTypes).toBe('Full Service');
  });
  it('rejects a negative odometer', () => {
    expect(() => cleanBike({ ...base, mileage: -5 })).toThrow(/Odometer/);
  });
});

describe('cleanCustomer', () => {
  it('requires name and phone for a full registration', () => {
    expect(() => cleanCustomer({ name: '', phone: '0771234567' })).toThrow(/Full name/);
    expect(() => cleanCustomer({ name: 'Kasun', phone: '' })).toThrow(/Mobile number/);
  });
  it('allows them to be empty for a quick job card', () => {
    expect(cleanCustomer({ name: '', phone: '' }, { quick: true })).toEqual({ name: '', phone: '', nic: null, address: null });
  });
  it('trims and turns blanks into null', () => {
    expect(cleanCustomer({ name: ' Kasun ', phone: '077 123 4567', nic: '  ', address: 'Kuruwita' })).toEqual({
      name: 'Kasun',
      phone: '077 123 4567',
      nic: null,
      address: 'Kuruwita',
    });
  });
});

describe('unregistered bikes', () => {
  it('keeps any number after UNREG, tidied, and accepts it as a plate', () => {
    expect(formatPlate('unreg md2a11cz5lca12345')).toBe('UNREG MD2A11CZ5LCA12345');
    expect(formatPlate('UNREG:  temp 12/45 ')).toBe('UNREG TEMP 12/45');
    expect(isValidPlate('UNREG MD2A11CZ5LCA12345')).toBe(true);
    expect(isValidPlate('UNREG TEMP 12/45')).toBe(true);
  });
  it('refuses an empty or too-long unregistered number', () => {
    expect(isValidPlate(formatPlate('UNREG '))).toBe(false);
    expect(isValidPlate('UNREG ' + 'A'.repeat(20))).toBe(false);
  });
  it('still checks registered plates as before', () => {
    expect(formatPlate('wpbaa4821')).toBe('WP BAA-4821');
    expect(isValidPlate('HELLO')).toBe(false);
  });
});
