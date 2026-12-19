// Keyboard + mouse controls. Mouse position relative to screen centre steers
// (move up to climb, right to bank right); WASD / arrows do the same job and
// take over while held. One-shot keys are queued as named actions.

import { clamp } from './math.js';

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.actions = [];
    this.mouseX = 0; this.mouseY = 0; this.mouseSeen = false;
    this.mouseSteer = true;
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
      if (!e.repeat) {
        if (k === 'c') this.actions.push('camera');
        if (k === 'g') this.actions.push('gear');
        if (k === 'f') this.actions.push('flaps');
        if (k === ' ') this.actions.push('drop');
        if (k === 'p' || k === 'escape') this.actions.push('pause');
        if (k === 'r') this.actions.push('restart');
        if (k === 'm') this.actions.push('mouse');
        if (k === 'enter') this.actions.push('confirm');
        if (k === '1') this.actions.push('throttle-idle');
        if (k === '2') this.actions.push('throttle-cruise');
        if (k === '3') this.actions.push('throttle-full');
      }
      this.keys.add(k);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener('mousemove', (e) => {
      this.mouseX = clamp((e.clientX / innerWidth) * 2 - 1, -1, 1);
      this.mouseY = clamp((e.clientY / innerHeight) * 2 - 1, -1, 1);
      this.mouseSeen = true;
    });
    addEventListener('wheel', (e) => {
      this.wheel = clamp((this.wheel || 0) - Math.sign(e.deltaY) * 0.08, -1, 1);
    }, { passive: true });
    canvas.addEventListener('mousedown', () => this.actions.push('confirm'));
  }

  takeActions() {
    const a = this.actions;
    this.actions = [];
    return a;
  }

  // Continuous control axes for the flight model.
  axes() {
    const k = this.keys;
    let pitch = 0, roll = 0, throttleDelta = 0;
    if (k.has('w') || k.has('arrowup')) pitch += 1;
    if (k.has('s') || k.has('arrowdown')) pitch -= 1;
    if (k.has('a') || k.has('arrowleft')) roll -= 1;
    if (k.has('d') || k.has('arrowright')) roll += 1;
    if (k.has('q')) roll -= 0.55;
    if (k.has('e')) roll += 0.55;
    if (pitch === 0 && roll === 0 && this.mouseSteer && this.mouseSeen) {
      const dead = 0.07;
      const mx = Math.abs(this.mouseX) < dead ? 0 : this.mouseX;
      const my = Math.abs(this.mouseY) < dead ? 0 : this.mouseY;
      roll = clamp(mx * 1.5, -1, 1);
      pitch = clamp(-my * 1.5, -1, 1);
    }
    if (k.has('shift')) throttleDelta += 1;
    if (k.has('control')) throttleDelta -= 1;
    if (this.wheel) { throttleDelta += this.wheel * 2.2; this.wheel = 0; }
    return { pitch, roll, throttleDelta, brake: k.has('b') };
  }
}
