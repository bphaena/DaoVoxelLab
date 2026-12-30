import { BlockId as B } from '../../../blocks';
import { socket } from '../../schema';
import { RUBBLE, defineBlueprint, mix, rect } from '../../builder';
import { beam, gable } from './kit';

/** Open-sided saw hall with a great saw and drive wheel, a lean-to for seasoning planks, logs in the yard. */
export const carpenterLumberMill = defineBlueprint({
  id: 'carpenter_lumber_mill',
  name: 'Carpenter’s Lumber Mill',
  footprint: 'M_RECT',
  height: 14,
  placement: 'surface',
  category: 'workshop',
  sockets: [socket('S', 9, 'arch')],
  build(b) {
    b.slab(rect(0, 0, 18, 12), 0, RUBBLE);
    b.slab(rect(1, 1, 11, 9), 0, B.WoodPlank);
    b.slab(rect(3, 4, 9, 6), 0, B.Sand); // sawdust under the blade
    b.slab(rect(13, 1, 17, 9), 0, mix(B.Dirt, B.Sand, 0.3));
    b.slab(rect(8, 10, 10, 12), 0, B.PlazaTile);
    b.carve(rect(0, 0, 18, 12), 1, 4);
    b.carve(rect(1, 1, 11, 9), 5, 6);

    // ---- saw hall: log posts with knee braces, boarded only along the back
    for (const x of [1, 11]) {
      for (const z of [1, 9]) {
        b.set(x, 1, z, B.Stone);
        b.column(x, z, 2, 6, B.PineTrunk);
        const d = x === 1 ? 1 : -1;
        b.set(x + d, 5, z, B.WoodDark);
      }
    }
    b.ring(rect(1, 1, 11, 9), 6, B.WoodDark);
    b.fill(2, 1, 1, 5, 3, 1, B.WoodPlank);
    b.fill(6, 1, 1, 10, 5, 1, B.PlasterWarm); // pale, so the wheel shows against it
    gable(b, rect(0, 0, 12, 10), 7, { along: 'x', rise: [1, 0, 1, 1, 1], ends: [1, 11], fill: (_x, _y, z) => (z % 2 ? B.WoodDark : B.WoodPlank) });
    b.set(1, 9, 5, B.PaperScreen);
    b.set(11, 9, 5, B.PaperScreen);

    // ---- drying lean-to against the east gable
    const slope = [[7, 7], [7, 7], [6, 7], [6, 6], [5, 6], [5, 5]];
    for (let i = 0; i < 6; i++)
      for (let z = 1; z <= 9; z++) b.fill(13 + i, slope[i][0], z, 13 + i, slope[i][1], z, i === 5 || z === 1 || z === 9 ? B.RoofRidge : B.RoofSlate);
    b.fill(12, 7, 2, 12, 7, 8, B.WoodDark);
    for (const z of [1, 9]) {
      b.set(18, 6, z, B.RoofRidge);
      b.set(18, 7, z, B.GoldTrim);
    }
    for (const z of [1, 5, 9]) {
      b.set(17, 1, z, B.Stone);
      b.column(17, z, 2, 4, B.PineTrunk);
    }
    // Planks stickered in layers so the air gets through.
    for (const [z0, z1] of [[2, 4], [6, 8]]) {
      for (const y of [1, 3]) b.fill(15, y, z0, 16, y, z1, B.WoodPlank);
      b.fill(15, 2, z0, 16, 2, z0, B.WoodDark);
      b.fill(15, 2, z1, 16, 2, z1, B.WoodDark);
    }
    b.fill(15, 4, 2, 16, 4, 3, B.TrainingPost);
    b.set(13, 6, 5, B.Lantern);

    // ---- frame saw: a log riding on trestles into a great pale disc
    b.fill(2, 2, 5, 9, 2, 5, B.PineTrunk);
    b.set(2, 2, 5, B.TrainingPost);
    b.set(9, 2, 5, B.TrainingPost);
    for (const x of [3, 8]) b.set(x, 1, 5, B.WoodDark);
    // The blade stands out of the log, turned by an axle from the wheel behind.
    b.fill(5, 3, 5, 7, 3, 5, B.Stone);
    b.set(6, 4, 5, B.Stone);
    b.set(6, 2, 5, B.Stone);
    b.fill(6, 3, 3, 6, 3, 4, B.WoodDark);
    b.column(6, 3, 1, 2, B.WoodDark);
    // ---- drive wheel on the back wall
    for (let y = 1; y <= 5; y++)
      for (let x = 7; x <= 11; x++) {
        const d = Math.hypot(x - 9, y - 3);
        if (d > 1.6 && d < 2.6 && x < 11) b.set(x, y, 2, B.WoodDark);
      }
    b.fill(8, 3, 2, 10, 3, 2, B.TrainingPost);
    b.fill(9, 2, 2, 9, 4, 2, B.TrainingPost);
    b.set(9, 3, 2, B.IronBlock);

    // ---- joiner's bench, tools and a half-built cabinet
    b.fill(2, 1, 2, 5, 1, 2, B.WoodPlank);
    b.set(2, 2, 2, B.IronBlock);
    b.set(3, 2, 2, B.Crate);
    b.set(5, 2, 2, B.Lantern);
    b.fill(3, 4, 1, 4, 4, 1, B.IronBlock);
    b.fill(2, 1, 8, 3, 1, 8, B.WoodPlank);
    b.set(2, 2, 8, B.PaperScreen);
    beam(b, 6, 2, 6, 8, 6, [[6, 7]]);
    for (const x of [4, 8]) b.set(x, 5, 9, B.Lantern);

    // ---- log stacks, cut ends pale
    const log = (x: number, y: number) => {
      b.fill(x, y, 10, x, y, 12, B.PineTrunk);
      if ((x + y) % 2 === 0) for (const z of [10, 12]) b.set(x, y, z, B.TrainingPost);
    };
    for (let x = 0; x <= 4; x++) log(x, 1);
    for (let x = 0; x <= 3; x++) log(x, 2);
    for (let x = 14; x <= 18; x++) log(x, 1);
    for (let x = 15; x <= 18; x++) log(x, 2);
    b.lanternPost(6, 1, 11);
    b.lanternPost(12, 1, 11);

    b.spot('saw bench', 5, 1, 6);
    b.spot('joiner', 4, 1, 3);
    b.spot('drying shed', 14, 1, 5);
  },
});
