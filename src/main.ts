/**
 * DaoVoxelLab — entry point + main loop (orchestrator-owned).
 * Creates the shared GameContext, then the four modules in dependency order:
 *   voxel -> player -> combat -> hud
 */
import * as THREE from 'three';
import { VoxelWorld } from './voxel/VoxelWorld';
import { createTuning } from './tuning';
import { Input } from './core/Input';
import { AudioSystem } from './core/Audio';
import { EventBus } from './core/Events';
import type { GameContext, GameState } from './types';
import { createVoxelSystem } from './voxel';
import { createPlayer } from './player';
import { createCombat } from './combat';
import { createHud } from './ui';

const MAX_FRAME_DT = 1 / 20;

function boot(): void {
  const app = document.getElementById('app')!;
  const uiRoot = document.getElementById('ui-root')!;
  const params = new URLSearchParams(location.search);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  app.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.1, 600);

  const game: GameState = {
    time: 0,
    activeSlot: 0,
    slotCooldown: [0, 0, 0, 0, 0],
    isNight: false,
    tunerOpen: false,
    screenshotMode: params.has('shot'),
    crosshair: { grappleInRange: false, hammerInRange: false, hitMarker: 0 },
    nearestDamagedPrefab: null,
    fps: 60,
  };

  const input = new Input();
  input.attach(renderer.domElement);
  input.canLock = () => !game.tunerOpen;

  const audio = new AudioSystem();
  const unlockAudio = () => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  const ctx = {
    scene,
    camera,
    renderer,
    world: new VoxelWorld(128, 64, 128),
    tuning: createTuning(),
    input,
    audio,
    events: new EventBus(),
    game,
    uiRoot,
  } as GameContext;

  ctx.voxel = createVoxelSystem(ctx);
  ctx.player = createPlayer(ctx);
  ctx.combat = createCombat(ctx);
  ctx.hud = createHud(ctx);

  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    ctx.voxel.resize(w, h);
  };
  window.addEventListener('resize', resize);
  resize();

  const step = (dt: number) => {
    game.time += dt;
    input.gameplayEnabled = !game.tunerOpen;
    ctx.player.update(dt);
    ctx.combat.update(dt);
    ctx.voxel.update(dt);
    ctx.hud.update(dt);
    input.endFrame();
  };

  // Debug / screenshot handle: window.__dao
  const debug = {
    ctx,
    THREE,
    /** When true the rAF loop stops simulating (still renders) — drive time with advance(). */
    paused: false,
    /** Simulate `seconds` in fixed 1/60 steps, then finish meshing and render one frame. */
    advance(seconds: number, stepDt = 1 / 60): void {
      const n = Math.max(1, Math.round(seconds / stepDt));
      for (let i = 0; i < n; i++) step(stepDt);
      ctx.voxel.flushMeshes();
      ctx.voxel.render();
    },
    render(): void {
      ctx.voxel.flushMeshes();
      ctx.voxel.render();
    },
  };
  (window as any).__dao = debug;

  let last = performance.now();
  let fpsAccum = 0, fpsFrames = 0;
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000;
    last = now;
    fpsAccum += rawDt;
    fpsFrames++;
    if (fpsAccum >= 0.5) {
      game.fps = fpsFrames / fpsAccum;
      fpsAccum = 0;
      fpsFrames = 0;
    }
    if (!debug.paused) step(Math.min(MAX_FRAME_DT, Math.max(0, rawDt)));
    ctx.voxel.render();
  };
  requestAnimationFrame(frame);
}

boot();
