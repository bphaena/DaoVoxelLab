# src/social — facts, ties, dialogue, NPC brains

- Pure: imports only `./` files. No `Date`, `Math.random`, `Math.pow` or `**` (see `tests/social.test.ts`).
- One `SocialState` per town; every id in a `Fact` is local to its state. News from another town
  is re-minted as a local fact (`src/bridge/WorldBridge.ts`), never copied.
- A town's people, places, ties, seeded facts and wording live in `casts/<town>.ts` as a
  `SocietySpec`; `createSociety(spec, seed)` raises it. The engine names none of them
  (`tests/societyTowns.test.ts`).
- Social `coin` is a mirror. The sim's wallets are the truth; the bridge reconciles every change.
- Epistemics are strict: nobody speaks of a fact they do not know or believe.
- A new `FactVerb` needs a `VERBS` entry with a template, an `onLearn` case, and a place in
  `CRISIS_VERBS` / `CRIME_VERBS` if it is one.
- Lines must work in all six voices and name no town or building that the cast spec does not supply.
