const DRIVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ShiftLeft',
  'ShiftRight',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

function deadzone(value, size = 0.12) {
  if (Math.abs(value) < size) return 0;
  const sign = Math.sign(value);
  return sign * ((Math.abs(value) - size) / (1 - size));
}

/**
 * Continuous driving input from keyboard and the first connected gamepad.
 * Discrete actions (E, C, R, H, Escape, Enter) are handled by Game so they can
 * respect UI state and focus without swallowing button activation.
 */
export class Input {
  constructor() {
    this.down = new Set();
    this.padEdges = new Set();
    this.prevPadButtons = [];
    this.padConnected = false;

    this.onKeyDown = (event) => {
      const target = event.target;
      const interactive =
        target instanceof Element &&
        target.closest('button, a, input, select, textarea, [role="button"]');
      if (interactive && (event.code === 'Space' || event.code === 'Enter')) return;

      if (DRIVE_KEYS.has(event.code)) event.preventDefault();
      if (!event.repeat) this.down.add(event.code);
    };
    this.onKeyUp = (event) => {
      this.down.delete(event.code);
    };
    this.onBlur = () => {
      this.down.clear();
    };

    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  isDown(...codes) {
    return codes.some((code) => this.down.has(code));
  }

  pollGamepad() {
    if (!navigator.getGamepads) return null;
    let pad = null;
    try {
      const pads = navigator.getGamepads();
      for (const candidate of pads) {
        if (candidate && candidate.connected) {
          pad = candidate;
          break;
        }
      }
    } catch {
      return null;
    }

    this.padConnected = Boolean(pad);
    if (!pad) {
      this.padEdges.clear();
      this.prevPadButtons = [];
      return null;
    }

    const buttons = pad.buttons;
    const edgeMap = [
      [1, 'interact'],
      [2, 'reset'],
      [3, 'camera'],
      [9, 'pause'],
      [8, 'hud'],
    ];
    this.padEdges.clear();
    for (const [index, name] of edgeMap) {
      const pressed = Boolean(buttons[index]?.pressed);
      const wasPressed = Boolean(this.prevPadButtons[index]);
      if (pressed && !wasPressed) this.padEdges.add(name);
    }
    this.prevPadButtons = buttons.map((button) => button.pressed);
    return pad;
  }

  padEdge(name) {
    return this.padEdges.has(name);
  }

  getControls() {
    const pad = this.pollGamepad();
    let throttle = this.isDown('KeyW', 'ArrowUp') ? 1 : 0;
    let brake = this.isDown('KeyS', 'ArrowDown') ? 1 : 0;
    let steer = 0;
    if (this.isDown('KeyA', 'ArrowLeft')) steer -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) steer += 1;
    let handbrake = this.isDown('Space') ? 1 : 0;
    let nitro = this.isDown('ShiftLeft', 'ShiftRight') ? 1 : 0;

    if (pad) {
      throttle = Math.min(1, throttle + (pad.buttons[7]?.value || 0));
      brake = Math.min(1, brake + (pad.buttons[6]?.value || 0));
      const stick = deadzone(pad.axes[0] || 0, 0.13);
      steer = Math.max(-1, Math.min(1, steer + stick));
      if (pad.buttons[0]?.pressed) handbrake = 1;
      // Left bumper / L1 fires the nitrous bottle.
      if (pad.buttons[4]?.pressed) nitro = 1;
    }

    return { throttle, brake, steer, handbrake, nitro };
  }

  clear() {
    this.down.clear();
    this.padEdges.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}

export { DRIVE_KEYS };
