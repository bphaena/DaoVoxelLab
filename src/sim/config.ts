/** Every tunable of the village sim. The 100-day soak test is the arbiter of these numbers. */
import type { DeepPartial, SimConfig } from './types';

export function defaultConfig(): SimConfig {
  return {
    startMinute: 330, // day 1, 05:30
    walkVoxelsPerMin: 2,
    detour: 1.25,
    travelScale: 1,
    minDeadlineSlack: 30,

    hungerEvery: 12,
    hungerMax: 120,
    breadRestores: 60,
    hungerUrgent: 90,
    hungerWake: 108,
    hungerStarving: 110,
    mealMin: 10,
    hpMax: 100,

    wage: 6,
    breadPrice: 2,
    taxLowTreasury: 150,
    taxHighTreasury: 350,
    taxRates: [3, 2, 1],
    treasuryStart: 300,
    walletStart: 8,

    carryCap: {
      chief: 24, scribe: 24, baker: 52, blacksmith: 32, innkeeper: 44,
      farmer: 24, woodcutter: 24, miner: 24, builder: 20, guard: 24,
    },

    sowMin: 30,
    tendMin: 15,
    growMin: 2880,
    tendLeadMin: 480,
    harvestMin: 60,
    harvestYield: 24,
    bakeMin: 50,
    bakeGrain: 12,
    bakeWood: 1,
    bakeBread: 6,
    chopPineMin: 90,
    chopBambooMin: 30,
    pineWood: 10,
    bambooWood: 4,
    plantMin: 10,
    pineRegrowMin: 7200,
    bambooRegrowMin: 2880,
    mineMin: 30,
    veinCap: 16,
    veinRegenMin: 360,
    minerHaulAt: 10,
    smeltMin: 40,
    smeltOre: 2,
    smeltWood: 1,
    forgeMin: 60,
    forgeIron: 2,
    forgeWood: 1,
    forgeIronKeep: 6,
    hearthWood: 2,
    innBreadLow: 48,
    innBreadTarget: 76,

    toolLifeDays: 5,
    noToolFactor: 1.5,

    repairVoxelsPerMin: 20,
    repairFinishVoxelsPerMin: 3,
    repairRampVoxels: 10,
    repairVoxelsPerWood: 60,
    repairBackstopMin: 180,
    jobMaxAgeMin: 1320,
    tidyMinPerProp: 4,
    tidyDeadlineMin: 480,
    maxBuildersPerJob: 2,
    operationalIntegrity: 600,
    koMinutes: 60,
    timberLow: 20,
    workJitter: 0.1,

    quotas: { bread: 48, wood: 40, ore: 20, iron: 8, tools: 3 },
    quotaMax: { bread: 66, wood: 60, ore: 28, iron: 10, tools: 5 },
    reserve: { grain: 204, bread: 102, wood: 63, ore: 48, iron: 18, tools: 6, shards: 0 },
    initialBarn: { grain: 204, bread: 96, wood: 63, ore: 48, iron: 18, tools: 6, shards: 0 },
    initialInn: { grain: 0, bread: 44, wood: 4, ore: 0, iron: 0, tools: 0, shards: 0 },
    initialBakery: { grain: 24, bread: 0, wood: 2, ore: 0, iron: 0, tools: 0, shards: 0 },
    initialForge: { grain: 0, bread: 0, wood: 4, ore: 8, iron: 6, tools: 0, shards: 0 },
    initialPantry: 1,

    schedule: {
      day: { phases: [[330, 'breakfast'], [375, 'work'], [1050, 'supper'], [1200, 'leisure'], [1260, 'home'], [1320, 'sleep']] },
      late: { phases: [[390, 'breakfast'], [420, 'work'], [1095, 'supper'], [1200, 'leisure'], [1260, 'home'], [1320, 'sleep']] },
      // Night watch: supper with everyone at dusk, patrol through the night, bread at dawn, sleep by day.
      night: { phases: [[390, 'breakfast'], [420, 'sleep'], [900, 'leisure'], [1110, 'supper'], [1170, 'work']] },
    },
    supperAt: 1110, // 18:30
    wageTableAt: 1095, // 18:15
    wageTableUntil: 1245, // 20:45
    wageAccrueAt: 1260, // 21:00
    taxAt: 360, // 06:00
    patrolPauseMin: 5,
    ordersFrom: 390, // 06:30
    ordersAutoAt: 450, // 07:30
    stocktakeMorningAt: 420, // 07:00
    stocktakeEveningAt: 990, // 16:30
    bankFallbackAt: 1080, // 18:00
    hearthAt: 1080,

    crimeVandalism: 25,
    crimeAssault: 60,
    crimeKo: 100,
    crimeWarned: 15,
    crimeHostile: 60,
    crimeCoolEvery: 2,
    investigateMin: 20,
    shelterMin: 45,
    standingPerCool: 15,

    raidsEnabled: true,
    raidFirstDay: 2,
    raidEveryMin: 2,
    raidEveryMax: 3,
    raidDawnAt: 345,
    raidDuskAt: 1155,
    raidSizeMin: 3,
    raidSizeMax: 5,
    raidStealPer: 6,
    raidHeadlessMin: 60,
    raidLiveMaxMin: 360,
    raidShelterRadius: 22,
    chamberRespawnDays: 2,
    bossRespawnDays: 4,
    chamberSize: { grotto: 6, camp: 5, hall: 1 },
    xpLevels: [40, 120, 250, 450],
    skillLevels: [1, 2, 3],
    xpKill: { slime: 5, mini: 1, goblin: 12, slinger: 12, guardian: 150 },
    xpRaidKillBonus: 6,
    xpRaidRepelled: 20,
    xpSparLoss: 20,
    xpSparWin: 50,
    temper: [
      { shards: 6, iron: 3, cores: 0, mult: 1.25 },
      { shards: 14, iron: 6, cores: 1, mult: 1.5 },
      { shards: 30, iron: 10, cores: 2, mult: 1.8 },
    ],

    payPerGrain: 30, // 4 grain = 1 coin
    payPerWood: 60, // 2 wood = 1 coin
    payPerOre: 120, // 1 ore = 1 coin
    payPerVoxel: 4, // 30 voxels = 1 coin
    payPerPatrolLoop: 600, // 5 coin
    bountyNum: 3,
    bountyDen: 2,
    playerCarryCap: 40,
    playerPayReserve: 102, // 17 villagers x wage 6
    swingsHarvest: 6,
    swingsSow: 2,
    swingsChopPine: 8,
    swingsChopBamboo: 3,
    swingsMine: 2,

    eventCap: 4000,

    courtFrom: 480, // 08:00
    courtUntil: 1110, // 18:30
    courtDelayMin: 20,
    courtLeadMin: 40,
    courtMin: 20,
    courtProof: 60,
    courtDoubt: 30,
    fineMin: 5,
    fineMax: 40,
    jailSeverity: 50,
    jailBaseMin: 120,
    jailPerSeverity: 3,
    jailMaxMin: 600,
    playerFineNum: 1,
    playerFineDen: 2,
    playerJailBaseMin: 60,
    playerJailPerHeat: 1,
    bribeHeatPerCoin: 3,
    breakoutHeat: 70,
    electionMin: 120,
    petitionStanding: 6,
    petitionCooldownDays: 2,
    taxDecreeMax: 5,
    rivalFirstDay: 5,
    rivalEveryDays: 6,
    rivalTax: 4,
    commissionMaxVoxels: 9000,

    depletedVeins: [],
    forgeDrawsBarnIron: false,
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function merge(base: Record<string, unknown>, over: Record<string, unknown>): void {
  for (const key in over) {
    const o = over[key];
    if (o === undefined) continue;
    const b = base[key];
    if (isObject(o) && isObject(b)) merge(b, o);
    else base[key] = o;
  }
}

export function makeConfig(over?: DeepPartial<SimConfig>): SimConfig {
  const cfg = defaultConfig();
  if (over) merge(cfg as unknown as Record<string, unknown>, over as Record<string, unknown>);
  return cfg;
}
