/**
 * Input — LOCKED shared plumbing. Keyboard / mouse / pointer-lock state with
 * per-frame edge detection.
 *
 * Usage (per frame, by any module):
 *   input.down('KeyW')        held this frame           (KeyboardEvent.code values)
 *   input.pressed('Space')    went down since last frame
 *   input.mouseDown(0)        LMB held (0 = left, 2 = right)
 *   input.mousePressed(0)     LMB went down since last frame
 *   input.consumeMouseDelta() look delta in pixels (only accumulates while pointer-locked)
 *   input.wheelSteps          scroll notches this frame (+1 = scroll down / next slot)
 *
 * When `gameplayEnabled` is false (Feel Tuner open) every query above returns
 * false / zero, so gameplay systems need no special-casing.
 *
 * `endFrame()` is called once by the main loop AFTER all systems updated.
 * Synthetic input for tests / screenshots: `press(code)`, `release(code)`,
 * `setMouseButton(button, down)`.
 */
export class Input {
  gameplayEnabled = true;
  pointerLocked = false;
  /** What the game last asked for: a lock (`requestLock`) or a free pointer (`exitLock`). */
  private lockWanted = true;
  wheelSteps = 0;

  private keysDown = new Set<string>();
  private keysPressed = new Set<string>();
  private mouseButtons = [false, false, false, false, false];
  private mouseButtonsPressed = [false, false, false, false, false];
  private mouseDX = 0;
  private mouseDY = 0;
  private element: HTMLElement | null = null;
  /** Ctrl went down during play and has not come up yet / when it last came up (ms). */
  private ctrlInPlay = false;
  private ctrlEndedAt = -1e9;
  /** Return false from this hook to veto a pointer-lock request (e.g. tuner open). */
  canLock: () => boolean = () => true;

  attach(element: HTMLElement): void {
    this.element = element;
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      // Don't hijack typing in form controls (Feel Tuner number inputs).
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (this.pointerLocked && (e.code === 'Space' || e.code.startsWith('Arrow') || e.ctrlKey)) e.preventDefault();
      if (e.repeat) return;
      if (this.pointerLocked && isCtrl(e.code)) this.ctrlInPlay = true;
      this.press(e.code);
    });
    window.addEventListener('keyup', (e) => {
      if (isCtrl(e.code)) this.endCtrl();
      this.release(e.code);
    });
    window.addEventListener('blur', () => {
      this.endCtrl();
      this.releaseAll();
    });
    // Ctrl+W / Ctrl+Q / Ctrl+N belong to the browser: a page never sees them and cannot cancel
    // them. Ctrl is also "descend" while flying, so Ctrl + W (forward) would close the tab.
    // Asking the browser to confirm is the only defence a page has.
    window.addEventListener('beforeunload', (e) => {
      if (!this.ctrlGuardArmed()) return;
      this.ctrlInPlay = false;
      this.ctrlEndedAt = -1e9;
      e.preventDefault();
      e.returnValue = '';
    });

    element.addEventListener('mousedown', (e) => {
      // Middle button is lock-on: stop the browser starting its autoscroll.
      if (e.button === 1) e.preventDefault();
      if (!this.pointerLocked) {
        if (this.canLock()) this.requestLock();
        return; // the click that grabs the pointer is not a gameplay click
      }
      this.setMouseButton(e.button, true);
    });
    window.addEventListener('mouseup', (e) => this.setMouseButton(e.button, false));
    element.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    window.addEventListener(
      'wheel',
      (e) => {
        if (!this.pointerLocked) return;
        this.wheelSteps += Math.sign(e.deltaY);
      },
      { passive: true },
    );
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.element;
      if (!this.pointerLocked) {
        this.endCtrl();
        this.releaseAll();
      } else if (!this.lockWanted) {
        // A lock asked for as a panel closed can be granted after the next panel has opened:
        // the request is answered a moment later. Whoever spoke last wins.
        document.exitPointerLock();
      }
    });
  }

  /** True while Ctrl is held in play, and for a moment after (the close may land just after the lock drops). */
  ctrlGuardArmed(now = performance.now()): boolean {
    return this.ctrlInPlay || now - this.ctrlEndedAt < 1000;
  }

  private endCtrl(): void {
    if (!this.ctrlInPlay) return;
    this.ctrlInPlay = false;
    this.ctrlEndedAt = performance.now();
  }

  requestLock(): void {
    this.lockWanted = true;
    try {
      const p = this.element?.requestPointerLock() as unknown;
      if (p && typeof (p as Promise<void>).catch === 'function') (p as Promise<void>).catch(() => {});
    } catch {
      /* pointer lock unavailable (headless) */
    }
  }

  exitLock(): void {
    this.lockWanted = false;
    if (typeof document !== 'undefined' && document.pointerLockElement) document.exitPointerLock();
  }

  // ------------------------------------------------------------ queries

  down(code: string): boolean {
    return this.gameplayEnabled && this.keysDown.has(code);
  }

  pressed(code: string): boolean {
    return this.gameplayEnabled && this.keysPressed.has(code);
  }

  /** Like `pressed` but ignores `gameplayEnabled` (modal panels read their own keys with this). */
  rawPressed(code: string): boolean {
    return this.keysPressed.has(code);
  }

  mouseDown(button: number): boolean {
    return this.gameplayEnabled && !!this.mouseButtons[button];
  }

  mousePressed(button: number): boolean {
    return this.gameplayEnabled && !!this.mouseButtonsPressed[button];
  }

  /** Returns accumulated look delta (pixels) and clears it. */
  consumeMouseDelta(): { dx: number; dy: number } {
    const out = { dx: this.gameplayEnabled ? this.mouseDX : 0, dy: this.gameplayEnabled ? this.mouseDY : 0 };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return out;
  }

  /** Movement axes from WASD: x = right(+)/left(-), y = forward(+)/back(-). */
  moveAxes(): { x: number; y: number } {
    let x = 0, y = 0;
    if (this.down('KeyD')) x += 1;
    if (this.down('KeyA')) x -= 1;
    if (this.down('KeyW')) y += 1;
    if (this.down('KeyS')) y -= 1;
    return { x, y };
  }

  // ------------------------------------------------------------ synthetic / internal

  press(code: string): void {
    if (!this.keysDown.has(code)) this.keysPressed.add(code);
    this.keysDown.add(code);
  }

  release(code: string): void {
    this.keysDown.delete(code);
  }

  setMouseButton(button: number, down: boolean): void {
    if (button < 0 || button > 4) return;
    if (down && !this.mouseButtons[button]) this.mouseButtonsPressed[button] = true;
    this.mouseButtons[button] = down;
  }

  releaseAll(): void {
    this.keysDown.clear();
    this.mouseButtons.fill(false);
  }

  /** Main loop calls this once per frame after all systems have updated. */
  endFrame(): void {
    this.keysPressed.clear();
    this.mouseButtonsPressed.fill(false);
    this.wheelSteps = 0;
  }
}

function isCtrl(code: string): boolean {
  return code === 'ControlLeft' || code === 'ControlRight';
}
