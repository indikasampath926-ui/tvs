import { UserError, dateStr, num, text } from './action-utils';
import { PLATE_HINT, UNREG_MAX, UNREG_PREFIX, formatPlate, isUnregistered, isValidPlate, tidyUnreg } from './plate';

export interface BikeInput {
  /** May be empty when tempNumber is given (bike without a plate yet). */
  plateNumber: string;
  /** Unregistered No. (chassis / temporary no.). */
  tempNumber?: string;
  makeModel: string;
  mileage: number | string;
  chassisNo?: string;
  engineNo?: string;
  year?: string;
  /** Optional next-service date (YYYY-MM-DD) — creates a service reminder. */
  reminderDate?: string;
  /** Service types for that reminder ("Full Service, Oil Change") — saved as the reminder's note. */
  serviceTypes?: string;
}

export interface CustomerInput {
  name: string;
  phone: string;
  nic?: string;
  address?: string;
}

/** Validates and normalises motorcycle details from a form (server side). Only the plate is required when `quick` is set. */
export function cleanBike(b: BikeInput, { quick = false } = {}) {
  const tempNumber = tidyUnreg(text(b.tempNumber, 'Unregistered No.', { max: 50 })).trim() || null;
  if (tempNumber && tempNumber.length > UNREG_MAX) throw new UserError(`Unregistered No. can be at most ${UNREG_MAX} characters.`);
  const typed = formatPlate(text(b.plateNumber, 'Registration plate', { max: 25 }));
  if (!typed && !tempNumber) throw new UserError('Enter the registration plate, or the Unregistered No. for a bike without a plate yet.');
  if (typed && (isUnregistered(typed) || !isValidPlate(typed))) throw new UserError(`Registration plate "${typed}" is not valid. ${PLATE_HINT}`);
  // No plate yet: the bike is filed under "UNREG <no>" until the plate is entered.
  const plateNumber = typed || `${UNREG_PREFIX} ${tempNumber}`;
  if (b.serviceTypes?.trim() && !b.reminderDate) throw new UserError('Pick a Service Reminder date for the selected service types.');
  return {
    plateNumber,
    tempNumber,
    makeModel: text(b.makeModel, 'Model', { required: !quick, max: 100 }),
    mileage: num(b.mileage || 0, 'Odometer', { min: 0, int: true }),
    chassisNo: text(b.chassisNo, 'Chassis number', { max: 50 }).toUpperCase() || null,
    engineNo: text(b.engineNo, 'Engine number', { max: 50 }).toUpperCase() || null,
    year: text(b.year, 'Year', { max: 4 }) || null,
    reminderDate: b.reminderDate ? dateStr(b.reminderDate, 'Service reminder date') : null,
    serviceTypes: text(b.serviceTypes, 'Service types', { max: 255 }) || null,
  };
}

/** Validates and normalises customer details from a form (server side). Name and phone are optional when `quick` is set. */
export function cleanCustomer(c: CustomerInput, { quick = false } = {}) {
  return {
    name: text(c.name, 'Full name', { required: !quick, max: 120 }),
    phone: text(c.phone, 'Mobile number', { required: !quick, max: 20 }),
    nic: text(c.nic, 'NIC', { max: 20 }) || null,
    address: text(c.address, 'Address', { max: 255 }) || null,
  };
}
