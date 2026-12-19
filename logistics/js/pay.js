// Pay rules per vehicle + taxes — pure (no DOM, no network), mirror of the app. Tested by pay.test.mjs.
//
//   vehicle of a day   work_days.data.vehicle: 'own_car' (default, old days) | 'company_car' | 'bike'
//   order pay          tier payLow / payHigh over tierLimit per month (agg.tiered); a bike day uses the driver's
//                      own bike prices bikePayLow / bikePayHigh instead (same limit), default 2.00 / 2.00
//   fuel money         km × ratePerKm (or fuelOverride) ONLY on own_car days; company car (fuel card) and bike → 0.
//                      The km are still shown for every vehicle.
//   taxes              salary (order pay) × (1 − salaryTaxPct/100), default 22 %;
//                      fuel money × (1 − fuelTaxPct/100), default 9 %. Tips are not taxed. Cents, half away from 0.

import { bi } from './i18n.js';

export const VEHICLES = Object.freeze(['own_car', 'company_car', 'bike']);
export const DEFAULT_VEHICLE = 'own_car';

export const PAY_DEFAULTS = Object.freeze({ salaryTaxPct: 22, fuelTaxPct: 9, bikePayLow: 2, bikePayHigh: 2 });

/** Any value → a known vehicle ('own_car' when missing / unknown). */
export const normVehicle = (v) => (VEHICLES.includes(v) ? v : DEFAULT_VEHICLE);

/** The vehicle of one day (old days without the field → own car). */
export const dayVehicle = (d) => normVehicle(d && d.vehicle);

/** Labels + icons of the vehicles (follow the site language). */
export const VEHICLE = bi({ own_car: ['Собствена кола', 'Own car'], company_car: ['Служебна кола', 'Company car'], bike: ['Велосипед', 'Bike'] });
export const VEHICLE_ICON = Object.freeze({ own_car: '🚗', company_car: '🚙', bike: '🚲' });
/** "🚗 Own car" */
export const vehicleText = (v) => `${VEHICLE_ICON[normVehicle(v)]} ${VEHICLE[normVehicle(v)]}`;

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const pct = (v, def) => (fin(v) && v >= 0 && v <= 100 ? v : def);
const price = (v, def) => (fin(v) && v >= 0 && v <= 50 ? v : def);

/** The pay fields of user_settings.data with their defaults. */
export function paySettingsFrom(o) {
  const x = o && typeof o === 'object' ? o : {};
  return {
    vehicle: normVehicle(x.vehicle),
    salaryTaxPct: pct(x.salaryTaxPct, PAY_DEFAULTS.salaryTaxPct),
    fuelTaxPct: pct(x.fuelTaxPct, PAY_DEFAULTS.fuelTaxPct),
    bikePayLow: price(x.bikePayLow, PAY_DEFAULTS.bikePayLow),
    bikePayHigh: price(x.bikePayHigh, PAY_DEFAULTS.bikePayHigh),
  };
}

/** Money to whole cents, half away from zero (same as agg.r2 / Calc.r2). */
export function r2(v) {
  if (!Number.isFinite(v)) return 0;
  const c = Math.floor(Math.abs(v) * 100 + 0.5 + 1e-7);
  if (c === 0) return 0;
  return (v < 0 ? -c : c) / 100;
}

/** gross after a tax of taxPct % (cents). */
export const afterTax = (gross, taxPct) => r2(gross * (1 - taxPct / 100));

/** Prices per order of a vehicle: [up to the limit, after the limit]. Bike → the driver's own bike prices. */
export function rates(vehicle, s) {
  const p = { ...PAY_DEFAULTS, ...(s || {}) };
  return normVehicle(vehicle) === 'bike' ? [p.bikePayLow, p.bikePayHigh] : [p.payLow, p.payHigh];
}

/** Fuel money of a day: the computed fuel (km × rate or override) only for an own car. */
export const fuelMoney = (vehicle, fuelCalc) => (normVehicle(vehicle) === 'own_car' ? r2(fuelCalc) : 0);

/**
 * Everything about the pay of one day.
 *   tierPay   – order pay from the tier at the vehicle's prices (agg.tiered + rates)
 *   paidOrders, fuelCalc – km × rate or override (whatever the vehicle)
 *   s         – settings (salaryTaxPct, fuelTaxPct)
 * → { vehicle, salary (gross), salaryNet, fuel (gross money), fuelNet, salaryTax, fuelTax }
 */
export function dayPay({ vehicle, tierPay, paidOrders, fuelCalc }, s) {
  const p = { ...PAY_DEFAULTS, ...(s || {}) };
  const v = normVehicle(vehicle);
  const salary = r2(tierPay);
  const fuel = fuelMoney(v, fuelCalc);
  const salaryNet = afterTax(salary, p.salaryTaxPct);
  const fuelNet = afterTax(fuel, p.fuelTaxPct);
  return { vehicle: v, salary, salaryNet, salaryTax: r2(salary - salaryNet), fuel, fuelNet, fuelTax: r2(fuel - fuelNet) };
}
