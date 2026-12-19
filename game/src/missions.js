// The dusk mail sortie: five legs with different goals.
//  1 Take off and climb out      2 Thread six ring gates up the valley
//  3 Skim three beacon lights    4 Drop the parcel on the meadow target
//  5 Bring her home and land     — scored on time, fuel and gentleness.

import { clamp, dist } from './math.js';
import { BEACONS, DROP_ZONE, RINGS, RUNWAY, heightAt } from './world.js';

export const LEGS = [
  {
    id: 'takeoff', kicker: 'LEG 1 · DEPARTURE',
    title: 'Take off into the ember light',
    text: 'Throttle up (Shift), lift off past 55 kt, climb over the river. Gear up with G.',
  },
  {
    id: 'rings', kicker: 'LEG 2 · RING RUN',
    title: 'Thread the ring gates',
    text: 'Fly through each gold ring up the valley. Centred and fast scores more.',
  },
  {
    id: 'beacons', kicker: 'LEG 3 · LOW PASS',
    title: 'Skim the beacon lights',
    text: 'Pass within 120 m of each beacon, below 900 ft. Low and slow is the game.',
  },
  {
    id: 'drop', kicker: 'LEG 4 · PARCEL DROP',
    title: 'Drop the parcel on the target',
    text: 'Line up over the painted rings and press Space. Mind the wind drift.',
  },
  {
    id: 'land', kicker: 'LEG 5 · RETURN',
    title: 'Bring her home',
    text: 'Land on the runway, gear down, gentle sink. Park to refuel and finish.',
  },
];

export class Sortie {
  constructor() { this.reset(); }

  reset() {
    this.leg = 0;
    this.ringIndex = 0;
    this.beaconIndex = 0;
    this.score = 0;
    this.time = 0;
    this.finished = false;
    this.failed = false;
    this.parcel = null;        // {pos, vel, landed, score}
    this.events = [];          // {type, text, points} for HUD + sound
    this.legScores = [0, 0, 0, 0, 0];
    this.bestRingStreak = 0;
    this.ringStreak = 0;
    this.landingQuality = null;
  }

  get current() { return LEGS[this.leg]; }

  target() {
    switch (this.current.id) {
      case 'takeoff': return { x: 0, y: 220, z: -200, label: 'climb out' };
      case 'rings': { const r = RINGS[this.ringIndex]; return { x: r.x, y: r.y, z: r.z, label: `ring ${this.ringIndex + 1}/6` }; }
      case 'beacons': { const b = BEACONS[this.beaconIndex]; return { x: b.x, y: b.y, z: b.z, label: b.name }; }
      case 'drop': return { x: DROP_ZONE.x, y: DROP_ZONE.y + 4, z: DROP_ZONE.z, label: 'drop target' };
      case 'land': return { x: RUNWAY.x, y: RUNWAY.elev + 30, z: RUNWAY.z + RUNWAY.length / 2, label: 'runway 36' };
      default: return null;
    }
  }

  progressPips() {
    if (this.current.id === 'rings') return { total: RINGS.length, done: this.ringIndex };
    if (this.current.id === 'beacons') return { total: BEACONS.length, done: this.beaconIndex };
    return { total: LEGS.length, done: this.leg };
  }

  award(points, text, type) {
    const p = Math.round(points);
    this.score += p;
    this.legScores[this.leg] += p;
    this.events.push({ type, text: `${text}  +${p}`, points: p });
  }

  advance(text) {
    this.events.push({ type: 'leg', text, points: 0 });
    this.leg = Math.min(this.leg + 1, LEGS.length - 1);
  }

  dropParcel(plane) {
    if (this.current.id !== 'drop' || this.parcel) return false;
    const fwd = [Math.sin(plane.yaw), 0, -Math.cos(plane.yaw)];
    this.parcel = {
      pos: [plane.pos[0], plane.pos[1] - 4, plane.pos[2]],
      vel: [fwd[0] * plane.speed, plane.vs, fwd[2] * plane.speed],
      landed: false, score: 0,
    };
    this.events.push({ type: 'drop', text: 'Parcel away!', points: 0 });
    return true;
  }

  step(dt, plane) {
    if (this.finished || this.failed) return;
    this.time += dt;
    const id = this.current.id;

    if (id === 'takeoff') {
      if (!plane.onGround && plane.pos[1] > 190) {
        this.award(400, 'Clean climb-out', 'leg');
        this.advance('Leg 2 — thread the rings');
      }
    }

    if (id === 'rings') {
      const r = RINGS[this.ringIndex];
      const d = dist(plane.pos, [r.x, r.y, r.z]);
      if (d < r.r * 0.92) {
        const centred = 1 - d / (r.r * 0.92);
        const speedBonus = clamp((plane.knots - 80) / 90, 0, 1) * 220;
        this.ringStreak++;
        this.bestRingStreak = Math.max(this.bestRingStreak, this.ringStreak);
        this.award(420 + centred * 380 + speedBonus, `Ring ${this.ringIndex + 1} ${centred > 0.72 ? 'dead centre' : 'through'}`, 'ring');
        this.ringIndex++;
        if (this.ringIndex >= RINGS.length) this.advance('Leg 3 — skim the beacons, below 900 ft');
      }
    }

    if (id === 'beacons') {
      const b = BEACONS[this.beaconIndex];
      const d = Math.hypot(plane.pos[0] - b.x, plane.pos[2] - b.z);
      const aglFt = plane.agl * 3.281;
      if (d < 130 && aglFt < 900) {
        const lowBonus = clamp(1 - aglFt / 900, 0, 1) * 420;
        this.award(460 + lowBonus, `${b.name} skimmed at ${Math.round(aglFt)} ft`, 'beacon');
        this.beaconIndex++;
        if (this.beaconIndex >= BEACONS.length) this.advance('Leg 4 — drop the parcel');
      }
    }

    if (this.parcel && !this.parcel.landed) {
      const p = this.parcel;
      p.vel[1] = Math.max(p.vel[1] - 9.81 * dt * 0.55, -11); // canopy drag
      p.vel[0] += (plane.wind[0] - p.vel[0]) * dt * 0.5;
      p.vel[2] += (plane.wind[2] - p.vel[2]) * dt * 0.5;
      p.pos[0] += p.vel[0] * dt;
      p.pos[1] += p.vel[1] * dt;
      p.pos[2] += p.vel[2] * dt;
      const ground = heightAt(p.pos[0], p.pos[2]) + 1;
      if (p.pos[1] <= ground) {
        p.pos[1] = ground;
        p.landed = true;
        const miss = Math.hypot(p.pos[0] - DROP_ZONE.x, p.pos[2] - DROP_ZONE.z);
        p.miss = miss;
        if (miss < DROP_ZONE.radius) {
          p.score = Math.round(1500 * (1 - miss / DROP_ZONE.radius) + 500);
          this.award(p.score, miss < 26 ? 'Bullseye drop!' : `Parcel on target, ${Math.round(miss)} m out`, 'drop-hit');
        } else {
          p.score = 120;
          this.award(120, `Parcel down ${Math.round(miss)} m from the rings`, 'drop-miss');
        }
        if (id === 'drop') this.advance('Leg 5 — bring her home');
      }
    }

    if (id === 'land' && plane.lastTouchdown && plane.onGround) {
      const td = plane.lastTouchdown;
      if (td.onRunway && !this.landingQuality) {
        this.landingQuality = td.quality;
        const base = { greased: 1400, firm: 950, hard: 420, belly: 150, crash: 0 }[td.quality] ?? 400;
        this.award(base, `Touchdown: ${td.quality} (${td.sink.toFixed(1)} m/s sink)`, 'landing');
      }
      if (td.onRunway && plane.speed < 2) this.finish(plane);
    }
    if (id === 'land' && plane.onGround && plane.speed < 2 && plane.onRunway() && plane.airborneOnce) {
      if (!this.landingQuality) {
        this.landingQuality = 'firm';
        this.award(700, 'Taxied in and parked', 'landing');
      }
      this.finish(plane);
    }

    if (plane.crashed) {
      this.failed = true;
      this.events.push({ type: 'crash', text: 'The mail plane is down', points: 0 });
    }
  }

  finish(plane) {
    if (this.finished) return;
    this.finished = true;
    const fuelBonus = Math.round(plane.fuel * 900);
    const hullBonus = Math.round((1 - plane.damage) * 700);
    const timeBonus = Math.max(0, Math.round(1400 - this.time * 1.6));
    this.award(fuelBonus, 'Fuel remaining', 'bonus');
    this.award(hullBonus, 'Airframe intact', 'bonus');
    this.award(timeBonus, 'Before full dark', 'bonus');
    this.events.push({ type: 'finish', text: 'Sortie complete', points: 0 });
  }

  grade() {
    const s = this.score;
    if (this.failed) return '—';
    if (s >= 9500) return 'S · Emberline ace';
    if (s >= 8000) return 'A · Dusk courier';
    if (s >= 6200) return 'B · Valley pilot';
    if (s >= 4200) return 'C · Fair-weather flyer';
    return 'D · The mail got there, mostly';
  }
}
