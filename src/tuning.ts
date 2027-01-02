/**
 * Live feel tuning — LOCKED shared data. One mutable object (`ctx.tuning`) that every
 * system reads EVERY FRAME (never cache values) so the Tab "Feel Tuner" drawer can
 * change them live. Pure data, safe in tests.
 */

export interface Tuning {
  // --- core movement
  gravity: number; // units/s^2 (positive number, pulls -Y)
  runSpeed: number; // units/s ground top speed
  groundAccel: number; // units/s^2
  airControl: number; // 0..1 fraction of ground accel available in the air
  jumpVelocity: number; // units/s
  doubleJumpVelocity: number; // units/s
  // --- stamina + dash
  staminaPips: number; // integer pip count (3-4)
  staminaRegen: number; // pips per second
  staminaRegenDelay: number; // seconds after spending before regen resumes
  dashImpulse: number; // units/s burst speed
  dashDuration: number; // seconds of dash burst
  dashJumpBoost: number; // multiplier on horizontal speed kept when jumping out of a dash
  dashJumpWindow: number; // seconds after dash end during which a jump counts as a dash-jump
  // --- wall run
  wallRunDuration: number; // seconds (keep it light: 1.0 - 1.5)
  wallRunSpeed: number; // units/s along the wall
  wallRunArc: number; // initial upward velocity of the glide arc
  wallKickForce: number; // units/s away-from-wall speed of the wall-kick jump
  // --- grapple
  grappleRange: number; // units
  grapplePullSpeed: number; // units/s reel speed
  grappleJumpBoost: number; // extra upward velocity on jump-cancel
  // --- flying sword
  flySpeed: number; // units/s cruise
  flyBoostMult: number; // Shift Qi-boost multiplier
  flyTurnRate: number; // how fast velocity aligns to look direction (1/s)
  // --- combat toys
  rocketSpeed: number; // units/s
  rocketBlastRadius: number; // voxels
  rocketJumpForce: number; // units/s impulse at blast centre
  slashDamage: number;
  rocketDamage: number;
  parryWindow: number; // seconds after raising shield that count as a GOLD parry
  parryCooldown: number; // seconds after lowering the shield before a raise can GOLD parry again (anti-mash)
  unlockAllSkills: number; // 0 / 1 sandbox toggle: C / V / Q skills usable without the Dojo Master
  // --- impact
  hitStopScale: number; // multiplier on every hit-stop (0 = none)
  lockHalfLife: number; // seconds for the lock-on camera to close half the gap to its target
  lockAnchorHalfLife: number; // seconds for the lock's aim point to close half the gap to the target (up and down: 2.2 x this)
  lockGlanceLeash: number; // degrees the mouse can turn the view off a locked target (pitch: 0.4 x this)
  lockGlanceHold: number; // seconds a glance stays after the mouse stops
  lockRecenter: number; // half-life, seconds, of the swing back onto the target
  autoLockAssist: number; // 0..1: how much a Dash art steers and turns the camera at a foe (0 = off)
  // --- weapons (base damage per class at Wood & Bronze; the jian's is slashDamage)
  fistDamage: number;
  daggerDamage: number;
  daoDamage: number;
  greatswordDamage: number;
  spearDamage: number;
  staffDamage: number;
  weaponCadenceScale: number; // multiplier on every class's seconds-per-hit
  weaponReachScale: number; // multiplier on every class's reach
  heavyChargeTime: number; // seconds LMB must be held for a Heavy
  kickDamage: number;
  kickKnock: number;
  knockScale: number; // multiplier on knockback dealt to and by the player
  hammerRadius: number; // voxels restored around the hit point
  hammerVoxelsPerSwing: number; // max voxels restored per swing
  // --- camera
  fovBase: number; // degrees
  fovKick: number; // extra degrees at full dash / boost
  mouseSensitivity: number; // radians per pixel * 1000
  // --- world
  viewRadius: number; // chunk columns meshed around the camera (the fog curtain follows it)
  blockTexture: number; // 0..1 strength of the 16x16 block tiles (0 = flat colour)
}

export const DEFAULT_TUNING: Readonly<Tuning> = Object.freeze({
  gravity: 32,
  runSpeed: 10.5,
  groundAccel: 90,
  airControl: 0.35,
  jumpVelocity: 11.5,
  doubleJumpVelocity: 10.5,
  staminaPips: 3,
  staminaRegen: 0.6,
  staminaRegenDelay: 0.35,
  dashImpulse: 26,
  dashDuration: 0.18,
  dashJumpBoost: 1.35,
  dashJumpWindow: 0.22,
  wallRunDuration: 1.2,
  wallRunSpeed: 12.5,
  wallRunArc: 4.5,
  wallKickForce: 11,
  grappleRange: 48,
  grapplePullSpeed: 34,
  grappleJumpBoost: 9,
  flySpeed: 22,
  flyBoostMult: 1.9,
  flyTurnRate: 4.5,
  rocketSpeed: 60,
  rocketBlastRadius: 4.2,
  rocketJumpForce: 22,
  slashDamage: 28,
  rocketDamage: 60,
  parryWindow: 0.22,
  parryCooldown: 0.45,
  unlockAllSkills: 0,
  hitStopScale: 1,
  lockHalfLife: 0.12,
  lockAnchorHalfLife: 0.1,
  lockGlanceLeash: 75,
  lockGlanceHold: 0.45,
  lockRecenter: 0.35,
  autoLockAssist: 1,
  fistDamage: 9,
  daggerDamage: 13,
  daoDamage: 36,
  greatswordDamage: 62,
  spearDamage: 32,
  staffDamage: 20,
  weaponCadenceScale: 1,
  weaponReachScale: 1,
  heavyChargeTime: 0.35,
  kickDamage: 14,
  kickKnock: 11,
  knockScale: 1,
  hammerRadius: 3.5,
  hammerVoxelsPerSwing: 90,
  fovBase: 78,
  fovKick: 14,
  mouseSensitivity: 2.2,
  viewRadius: 14,
  blockTexture: 1,
});

export function createTuning(): Tuning {
  return { ...DEFAULT_TUNING };
}

export interface TuningSliderMeta {
  key: keyof Tuning;
  label: string;
  min: number;
  max: number;
  step: number;
  group: 'Movement' | 'Dash & Stamina' | 'Wall-Run' | 'Grapple' | 'Flying Sword' | 'Rocket & Hammer' | 'Combat' | 'Impact' | 'Lock-on' | 'Weapons' | 'Durability' | 'Camera';
  /** Render as an on / off switch (value 0 or 1) instead of a slider. */
  toggle?: boolean;
}

/** Slider definitions for the Feel Tuner drawer (UI renders these in order). */
export const TUNING_SLIDERS: readonly TuningSliderMeta[] = [
  { key: 'gravity', label: 'Gravity', min: 8, max: 70, step: 0.5, group: 'Movement' },
  { key: 'runSpeed', label: 'Run Speed', min: 4, max: 24, step: 0.25, group: 'Movement' },
  { key: 'jumpVelocity', label: 'Jump Velocity', min: 5, max: 24, step: 0.25, group: 'Movement' },
  { key: 'airControl', label: 'Air Control', min: 0, max: 1, step: 0.01, group: 'Movement' },
  { key: 'dashImpulse', label: 'Dash Impulse', min: 10, max: 60, step: 0.5, group: 'Dash & Stamina' },
  { key: 'dashJumpBoost', label: 'Dash-Jump Boost', min: 1, max: 2.5, step: 0.01, group: 'Dash & Stamina' },
  { key: 'staminaRegen', label: 'Stamina Regen (pips/s)', min: 0.1, max: 3, step: 0.05, group: 'Dash & Stamina' },
  { key: 'staminaPips', label: 'Stamina Pips', min: 3, max: 4, step: 1, group: 'Dash & Stamina' },
  { key: 'wallRunDuration', label: 'Light Wall-Run Duration', min: 0.3, max: 3, step: 0.05, group: 'Wall-Run' },
  { key: 'wallKickForce', label: 'Wall-Kick Force', min: 4, max: 24, step: 0.25, group: 'Wall-Run' },
  { key: 'grapplePullSpeed', label: 'Grapple Pull Speed', min: 10, max: 80, step: 0.5, group: 'Grapple' },
  { key: 'grappleRange', label: 'Grapple Range', min: 15, max: 90, step: 1, group: 'Grapple' },
  { key: 'flySpeed', label: 'Flying Sword Speed', min: 8, max: 60, step: 0.5, group: 'Flying Sword' },
  { key: 'flyTurnRate', label: 'Flying Sword Turn Rate', min: 1, max: 12, step: 0.1, group: 'Flying Sword' },
  { key: 'flyBoostMult', label: 'Qi-Boost Multiplier', min: 1, max: 3.5, step: 0.05, group: 'Flying Sword' },
  { key: 'rocketBlastRadius', label: 'Rocket Blast Radius', min: 1.5, max: 10, step: 0.1, group: 'Rocket & Hammer' },
  { key: 'rocketJumpForce', label: 'Rocket-Jump Force', min: 0, max: 60, step: 0.5, group: 'Rocket & Hammer' },
  { key: 'rocketSpeed', label: 'Rocket Speed', min: 20, max: 140, step: 1, group: 'Rocket & Hammer' },
  { key: 'hammerRadius', label: 'Hammer Repair Radius', min: 1.5, max: 8, step: 0.1, group: 'Rocket & Hammer' },
  { key: 'parryWindow', label: 'Gold-Parry Window (s)', min: 0.05, max: 0.6, step: 0.01, group: 'Combat' },
  { key: 'parryCooldown', label: 'Gold-Parry Re-arm Cooldown (s)', min: 0, max: 1.5, step: 0.05, group: 'Combat' },
  { key: 'unlockAllSkills', label: 'Unlock All Skills (C / V / Q)', min: 0, max: 1, step: 1, group: 'Combat', toggle: true },
  { key: 'fistDamage', label: 'Fists Damage', min: 1, max: 60, step: 1, group: 'Weapons' },
  { key: 'daggerDamage', label: 'Twin Daggers Damage', min: 1, max: 80, step: 1, group: 'Weapons' },
  { key: 'daoDamage', label: 'Dao Damage', min: 5, max: 150, step: 1, group: 'Weapons' },
  { key: 'greatswordDamage', label: 'Zhanmadao Damage', min: 5, max: 250, step: 1, group: 'Weapons' },
  { key: 'spearDamage', label: 'Spear Damage', min: 5, max: 150, step: 1, group: 'Weapons' },
  { key: 'staffDamage', label: 'Staff Damage', min: 5, max: 120, step: 1, group: 'Weapons' },
  { key: 'weaponCadenceScale', label: 'Seconds per Hit (scale)', min: 0.4, max: 2.5, step: 0.05, group: 'Weapons' },
  { key: 'weaponReachScale', label: 'Reach (scale)', min: 0.5, max: 2, step: 0.05, group: 'Weapons' },
  { key: 'heavyChargeTime', label: 'Heavy Charge Time', min: 0.15, max: 1.2, step: 0.01, group: 'Weapons' },
  { key: 'kickDamage', label: 'Kick Damage', min: 0, max: 80, step: 1, group: 'Weapons' },
  { key: 'kickKnock', label: 'Kick Knockback', min: 0, max: 30, step: 0.5, group: 'Weapons' },
  { key: 'hitStopScale', label: 'Hit-Stop Scale', min: 0, max: 2.5, step: 0.05, group: 'Impact' },
  { key: 'lockHalfLife', label: 'Lock Camera Half-Life', min: 0.02, max: 0.5, step: 0.01, group: 'Lock-on' },
  { key: 'lockAnchorHalfLife', label: 'Lock Aim Smoothing (s)', min: 0, max: 0.4, step: 0.01, group: 'Lock-on' },
  { key: 'lockGlanceLeash', label: 'Free-Look Leash (deg)', min: 0, max: 120, step: 5, group: 'Lock-on' },
  { key: 'lockGlanceHold', label: 'Free-Look Hold (s)', min: 0, max: 2, step: 0.05, group: 'Lock-on' },
  { key: 'lockRecenter', label: 'Recentre Half-Life (s)', min: 0.05, max: 1, step: 0.05, group: 'Lock-on' },
  { key: 'autoLockAssist', label: 'Dash-Art Auto-Aim', min: 0, max: 1, step: 0.05, group: 'Lock-on' },
  { key: 'knockScale', label: 'Knockback Scale', min: 0, max: 2.5, step: 0.05, group: 'Impact' },
  { key: 'fovBase', label: 'Field of View', min: 60, max: 100, step: 1, group: 'Camera' },
  { key: 'fovKick', label: 'FOV Kick', min: 0, max: 30, step: 0.5, group: 'Camera' },
  { key: 'viewRadius', label: 'View Distance (chunks)', min: 10, max: 18, step: 1, group: 'Camera' },
  { key: 'blockTexture', label: 'Block texture', min: 0, max: 1, step: 0.05, group: 'Camera' },
];
