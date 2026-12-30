/**
 * Layout barrel. The types live in `layoutTypes.ts`; each settlement's coordinates live in
 * `layouts/`. Everything Emerald Hollow used to export from here is still exported from here, so
 * the generators and tests that import `../sim/layout` are unchanged.
 */
export * from './layoutTypes';
export * from './layouts/emeraldHollow';
