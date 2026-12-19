// Flight model: energy-based arcade physics with real discipline in it.
// Throttle sets thrust, pitch trades speed for height, bank turns the nose,
// flaps and gear cost drag, and flying slowly stalls the wing. Fuel burns
// with throttle; hard arrivals bend the airframe.

import { clamp, lerp, wrapAngle } from './math.js';
import { RUNWAY, THERMALS, heightAt } from './world.js';

export const STALL_SPEED = 27;      // m/s, about 52 kt
export const MAX_SPEED = 92;        // m/s, about 179 kt
const GRAVITY = 9.81;

export class Plane {
  constructor() { this.reset(); }

  reset() {
    // Parked at the south threshold, facing north up the runway.
    this.pos = [RUNWAY.x, RUNWAY.elev + 3.1, RUNWAY.z + RUNWAY.length / 2 - 70];
    this.yaw = 0; this.pitch = 0; this.roll = 0;
    this.speed = 0; this.vs = 0;
    this.throttle = 0; this.fuel = 1; this.damage = 0;
    this.gear = 1; this.gearTarget = 1; this.flaps = 0;
    this.onGround = true; this.crashed = false; this.airborneOnce = false;
    this.propAngle = 0; this.braking = false;
    this.groundTime = 0; this.touchdownSink = 0; this.lastTouchdown = null;
    this.wind = [2.2, 0, -1.1]; this.gust = 0;
    this.stall = false; this.thermalLift = 0;
  }

  get altitude() { return this.pos[1]; }
  get agl() { return this.pos[1] - heightAt(this.pos[0], this.pos[2]); }
  get knots() { return this.speed * 1.944; }
  get feet() { return this.pos[1] * 3.281; }

  // input: {pitch, roll, throttleDelta, brake} each in [-1, 1]
  step(dt, input, time) {
    if (this.crashed) { this.speed = Math.max(0, this.speed - 30 * dt); return; }
    const authority = clamp(this.speed / 45, 0.12, 1);

    // Controls: pitch and roll chase the pilot's input, faster with airspeed.
    const maxPitch = 0.62, maxRoll = 1.25;
    const pitchRate = input.pitch * 0.85 * authority;
    const rollRate = input.roll * 2.4 * authority;
    if (!this.onGround) {
      this.pitch = clamp(this.pitch + pitchRate * dt, -maxPitch, maxPitch);
      this.roll = clamp(this.roll + rollRate * dt, -maxRoll, maxRoll);
      if (Math.abs(input.roll) < 0.05) this.roll = lerp(this.roll, 0, 1 - Math.exp(-1.6 * dt));
      if (Math.abs(input.pitch) < 0.05) this.pitch = lerp(this.pitch, this.speed > 40 ? 0.02 : -0.05, 1 - Math.exp(-0.7 * dt));
    } else {
      // On the ground: steer with roll input, rotate with pitch past 46 kt.
      this.yaw += input.roll * clamp(this.speed / 22, 0, 1) * 0.55 * dt;
      this.roll = lerp(this.roll, 0, 1 - Math.exp(-6 * dt));
      const rotate = this.speed > 24 ? clamp(input.pitch, -0.2, 1) * 0.30 : 0;
      this.pitch = lerp(this.pitch, rotate, 1 - Math.exp(-3.2 * dt));
    }

    // Coordinated turn: bank angle and speed set the turn rate.
    if (!this.onGround) {
      const turn = GRAVITY * Math.tan(clamp(this.roll, -1.15, 1.15)) / Math.max(this.speed, 18);
      this.yaw = wrapAngle(this.yaw + turn * dt);
    }

    // Throttle and fuel.
    this.throttle = clamp(this.throttle + input.throttleDelta * dt * 0.55, 0, 1);
    if (this.fuel > 0) {
      this.fuel = Math.max(0, this.fuel - dt * (0.00035 + this.throttle * this.throttle * 0.0022));
    }
    const thrust = this.fuel > 0 ? this.throttle * 12.2 : 0;

    // Drag: parasite + induced + gear + flaps + braking on the ground.
    const dragK = 0.0019 + this.gear * 0.0009 + this.flaps * 0.0017;
    let accel = thrust - dragK * this.speed * this.speed;
    if (!this.onGround) accel -= GRAVITY * Math.sin(this.pitch) * 0.92;
    if (this.onGround) {
      accel -= 1.1;                                   // rolling resistance
      if (this.braking) accel -= 9;
      if (this.speed <= 0 && accel < 0) accel = 0;
    }
    this.speed = clamp(this.speed + accel * dt, 0, MAX_SPEED + 25);

    // Stall: below stall speed the nose drops and lift fades.
    const stallAt = STALL_SPEED - this.flaps * 5;
    this.stall = !this.onGround && this.speed < stallAt;
    if (this.stall) this.pitch = lerp(this.pitch, -0.38, 1 - Math.exp(-1.8 * dt));

    // Thermals over the sun-warmed slopes.
    this.thermalLift = 0;
    if (!this.onGround) {
      for (const t of THERMALS) {
        const d = Math.hypot(this.pos[0] - t.x, this.pos[2] - t.z);
        if (d < t.r && this.pos[1] < 900) this.thermalLift = Math.max(this.thermalLift, t.lift * (1 - d / t.r));
      }
    }

    // Wind with slow gusts, stronger with altitude.
    const gustAmp = 1 + clamp(this.pos[1] / 500, 0, 1.6);
    this.gust = Math.sin(time * 0.35) * 1.6 + Math.sin(time * 0.93 + 2) * 1.1;
    this.wind = [2.2 * gustAmp + this.gust, 0, -1.1 * gustAmp + this.gust * 0.4];

    // Integrate position along the nose, plus wind drift.
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const liftFade = this.stall ? clamp(this.speed / stallAt, 0.25, 1) : 1;
    const vx = Math.sin(this.yaw) * cp * this.speed + this.wind[0];
    const vz = -Math.cos(this.yaw) * cp * this.speed + this.wind[2];
    let vy = sp * this.speed * liftFade + this.thermalLift;
    if (this.stall) vy -= (stallAt - this.speed) * 0.55;
    if (this.onGround) vy = 0;
    this.vs = lerp(this.vs, vy, 1 - Math.exp(-5 * dt));
    this.pos[0] += vx * dt;
    this.pos[1] += vy * dt;
    this.pos[2] += vz * dt;

    // Ground contact.
    const groundY = this.groundHeightAt(this.pos[0], this.pos[2]) + 3.1;
    if (this.pos[1] <= groundY) {
      const sink = -vy;
      if (!this.onGround) this.touchdown(sink);
      this.pos[1] = groundY;
      this.onGround = true;
      this.groundTime += dt;
      // Rough ground shakes speed off and bends things.
      const rough = this.onRunway() ? 0 : 1;
      if (rough && this.speed > 12) {
        this.speed -= this.speed * 1.4 * dt;
        this.damage = clamp(this.damage + dt * 0.10 * (this.speed / 30), 0, 1);
      }
      if (this.speed > 26 && this.pitch > 0.10) {
        this.onGround = false; // rotated off again
      }
    } else if (this.pos[1] > groundY + 1.2) {
      if (this.onGround && this.speed > 20) this.airborneOnce = true;
      this.onGround = false;
      this.groundTime = 0;
    }

    // Gear transit.
    this.gear = clamp(this.gear + Math.sign(this.gearTarget - this.gear) * dt * 0.55, 0, 1);
    this.propAngle += dt * (4 + this.throttle * 55 + this.speed * 0.25);

    // Soft world edge: a gentle turn-back nudge, never a wall.
    const r = Math.hypot(this.pos[0], this.pos[2]);
    if (r > 4300) {
      const home = Math.atan2(-this.pos[0], this.pos[2]);
      this.yaw = wrapAngle(this.yaw + wrapAngle(home - this.yaw) * dt * 0.25);
    }
    this.pos[1] = Math.min(this.pos[1], 2400);
  }

  groundHeightAt(x, z) {
    if (this.onRunwayAt(x, z)) return RUNWAY.elev;
    return heightAt(x, z);
  }
  onRunwayAt(x, z) {
    return Math.abs(x - RUNWAY.x) < RUNWAY.width / 2 + 14
      && Math.abs(z - RUNWAY.z) < RUNWAY.length / 2 + 30;
  }
  onRunway() { return this.onRunwayAt(this.pos[0], this.pos[2]); }

  touchdown(sink) {
    this.touchdownSink = sink;
    const gearDown = this.gear > 0.85;
    const gentle = sink < 2.2, firm = sink < 4.2, hard = sink < 7;
    let quality, harm = 0;
    if (!gearDown) { quality = 'belly'; harm = 0.45; }
    else if (gentle) quality = 'greased';
    else if (firm) quality = 'firm';
    else if (hard) { quality = 'hard'; harm = 0.22; }
    else { quality = 'crash'; harm = 1; }
    if (Math.abs(this.roll) > 0.62) { quality = 'crash'; harm = 1; }
    else if (Math.abs(this.roll) > 0.42 && quality !== 'crash') { quality = 'hard'; harm = Math.max(harm, 0.25); }
    if (!this.onRunway() && this.speed > 34) harm = Math.max(harm, 0.5);
    this.damage = clamp(this.damage + harm, 0, 1);
    this.lastTouchdown = { sink, quality, onRunway: this.onRunway(), speed: this.speed, at: performance.now() };
    if (this.damage >= 1 || quality === 'crash') this.crashed = true;
    // A bounce for firm arrivals with flying speed left.
    if ((quality === 'firm' || quality === 'hard') && this.speed > 34 && !this.crashed) {
      this.pos[1] += 2.2;
      this.pitch = Math.max(this.pitch, 0.06);
    }
  }

  // Refuel and repair while parked on the apron or runway.
  service(dt) {
    if (this.onGround && this.speed < 1.5 && this.onRunway()) {
      this.fuel = clamp(this.fuel + dt * 0.09, 0, 1);
      this.damage = clamp(this.damage - dt * 0.05, 0, 1);
      return true;
    }
    return false;
  }
}
