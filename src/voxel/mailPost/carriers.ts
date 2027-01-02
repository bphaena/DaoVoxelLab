/** The three mail carriers, by id. Pure data. */
import { IMPERIAL_COURIER } from './barding';
import type { CarrierDef } from './carrier';
import { SPIRIT_MAIL_CRANE } from './crane';
import { CARRIER_PIGEON } from './pigeon';

export const MAIL_CARRIERS: readonly CarrierDef[] = [CARRIER_PIGEON, SPIRIT_MAIL_CRANE, IMPERIAL_COURIER];

export function getCarrier(id: string): CarrierDef {
  const def = MAIL_CARRIERS.find((m) => m.id === id);
  if (!def) throw new Error(`unknown mail carrier '${id}'`);
  return def;
}
