// Emberline Courier — boot, scene assembly, camera work and the game loop.
// A dusk mail run over an alpine valley: rings, beacons, a parcel drop and
// a landing, scored on time, fuel and gentleness.

import { attitudeBasis, clamp, dist, headingOf, lerp, modelMatrix, multiply, perspective, lookAt, rad, sub, add, scale, normalize } from './math.js';
import { Builder, IDENTITY, PALETTE, Renderer, translated } from './render.js';
import { BEACONS, DROP_ZONE, RINGS, RUNWAY, THERMALS, buildClouds, buildPillar, buildRing, buildRunway, buildScenery, buildTerrain, buildWater, heightAt } from './world.js';
import { buildAircraft, buildGear, buildParcel, buildPropDisc, buildPropeller } from './aircraft.js';
import { Plane } from './physics.js';
import { Sortie } from './missions.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';

const canvas = document.getElementById('gl');
const renderer = new Renderer(canvas);
const gl = renderer.gl;
const input = new Input(canvas);
const hud = new Hud();
const sound = new Sound();

const meshes = {
  terrain: buildTerrain(gl),
  water: buildWater(gl),
  scenery: buildScenery(gl),
  runway: buildRunway(gl),
  clouds: buildClouds(gl),
  pillar: buildPillar(gl),
  aircraft: buildAircraft(gl),
  gear: buildGear(gl),
  prop: buildPropeller(gl),
  propDisc: buildPropDisc(gl),
  parcel: buildParcel(gl),
  rings: RINGS.map((r) => buildRing(gl, r.r)),
};
// Ring gates face along the course.
const ringYaw = RINGS.map((r, i) => {
  const prev = i === 0 ? { x: RUNWAY.x, z: RUNWAY.z } : RINGS[i - 1];
  return Math.atan2(r.x - prev.x, -(r.z - prev.z));
});

const plane = new Plane();
const sortie = new Sortie();
let state = 'title';            // title | flying | paused | done
let cameraMode = 'chase';       // chase | cockpit
let camPos = [60, 60, 1500];
let camLook = [0, 40, 1100];
let shake = 0;
let endTimer = 0;
let lastTouchAt = 0;
let serviced = false;
const particles = [];
const shot = new URLSearchParams(location.search).get('shot');

function spawnParticles(pos, vel, count, color, life, size, spread = 3) {
  for (let i = 0; i < count; i++) {
    particles.push({
      pos: [...pos],
      vel: [vel[0] + (Math.random() - 0.5) * spread, vel[1] + (Math.random() - 0.5) * spread, vel[2] + (Math.random() - 0.5) * spread],
      life: life * (0.6 + Math.random() * 0.7), age: 0, color, size: size * (0.7 + Math.random() * 0.7),
    });
  }
}

function reset() {
  plane.reset();
  sortie.reset();
  particles.length = 0;
  endTimer = 0; serviced = false; lastTouchAt = 0;
  camPos = [plane.pos[0] - 30, plane.pos[1] + 14, plane.pos[2] + 42];
  document.getElementById('panel').classList.add('hidden');
}

function startFlying() {
  sound.start();
  document.getElementById('title').classList.add('hidden');
  document.getElementById('panel').classList.add('hidden');
  hud.show(true);
  state = 'flying';
  hud.toast('Engine running — Shift for throttle, lift off past 55 kt', 3.4);
}

function showPanel() {
  state = 'done';
  hud.saveBest(sortie.score);
  const title = document.getElementById('panel-title');
  const big = document.getElementById('panel-big');
  const text = document.getElementById('panel-text');
  const table = document.getElementById('panel-table');
  if (sortie.failed) {
    title.textContent = 'The mail plane is down';
    big.textContent = sortie.score.toLocaleString('en-US');
    text.textContent = 'The valley keeps the parcel tonight. Shake off the pine needles and fly it again.';
  } else {
    title.textContent = 'Sortie complete';
    big.textContent = sortie.score.toLocaleString('en-US');
    text.textContent = `Grade ${sortie.grade()} — the villages light their windows as you taxi in.`;
  }
  const rows = [
    ['Departure', sortie.legScores[0]], ['Ring run', sortie.legScores[1]],
    ['Beacon skim', sortie.legScores[2]], ['Parcel drop', sortie.legScores[3]],
    ['Return & landing', sortie.legScores[4]],
    ['Time', `${Math.floor(sortie.time / 60)}:${String(Math.floor(sortie.time % 60)).padStart(2, '0')}`],
    ['Fuel left', `${Math.round(plane.fuel * 100)}%`],
    ['Airframe', `${Math.round((1 - plane.damage) * 100)}%`],
  ];
  table.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${typeof v === 'number' ? v.toLocaleString('en-US') : v}</td></tr>`).join('');
  document.getElementById('panel').classList.remove('hidden');
  if (!sortie.failed) sound.fanfare();
}

document.getElementById('start-btn').addEventListener('click', startFlying);
document.getElementById('panel-btn').addEventListener('click', () => { reset(); startFlying(); });

function handleActions() {
  for (const action of input.takeActions()) {
    if (action === 'confirm') {
      if (state === 'title') startFlying();
      else if (state === 'done') { reset(); startFlying(); }
    }
    if (state !== 'flying' && state !== 'paused') continue;
    if (action === 'camera') {
      cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
      hud.setCockpit(cameraMode === 'cockpit');
      hud.toast(cameraMode === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.4);
    }
    if (action === 'gear' && !plane.onGround) {
      plane.gearTarget = plane.gearTarget > 0.5 ? 0 : 1;
      hud.toast(plane.gearTarget ? 'Gear down' : 'Gear up', 1.4);
    }
    if (action === 'flaps') {
      plane.flaps = plane.flaps > 0.5 ? 0 : 1;
      hud.toast(plane.flaps ? 'Flaps down — slower, draggier' : 'Flaps up', 1.4);
    }
    if (action === 'drop') {
      if (sortie.dropParcel(plane)) sound.dropWhistle();
      else if (sortie.current.id === 'drop') hud.toast('Parcel already away', 1.6);
      else hud.toast('No parcel to drop on this leg', 1.6);
    }
    if (action === 'mouse') {
      input.mouseSteer = !input.mouseSteer;
      hud.toast(input.mouseSteer ? 'Mouse steering on' : 'Mouse steering off — WASD only', 1.8);
    }
    if (action === 'throttle-idle') plane.throttle = 0;
    if (action === 'throttle-cruise') plane.throttle = 0.62;
    if (action === 'throttle-full') plane.throttle = 1;
    if (action === 'pause') {
      state = state === 'paused' ? 'flying' : 'paused';
      hud.toast(state === 'paused' ? 'Paused — P to resume' : 'Flying', 1.6);
    }
    if (action === 'restart') { reset(); startFlying(); }
  }
}

function handleEvents() {
  for (const ev of sortie.events.splice(0)) {
    hud.toast(ev.text, ev.type === 'leg' ? 3.2 : 2.6);
    if (ev.type === 'ring') {
      sound.chime(sortie.ringIndex);
      const r = RINGS[sortie.ringIndex - 1];
      if (r) spawnParticles([r.x, r.y, r.z], [0, 2, 0], 42, PALETTE.gold, 1.1, 1.5, 13);
    }
    if (ev.type === 'beacon') sound.beacon();
    if (ev.type === 'drop-hit') spawnParticles(sortie.parcel.pos, [0, 5, 0], 46, PALETTE.teal, 1.2, 1.4, 9);
    if (ev.type === 'landing') sound.thump(false);
    if (ev.type === 'crash') {
      sound.thump(true);
      shake = 1;
      spawnParticles(plane.pos, [0, 4, 0], 70, PALETTE.coral, 1.8, 2.2, 16);
    }
  }
  if (plane.lastTouchdown && plane.lastTouchdown.at !== lastTouchAt) {
    lastTouchAt = plane.lastTouchdown.at;
    if (plane.lastTouchdown.quality !== 'greased') shake = Math.max(shake, plane.lastTouchdown.sink / 9);
    spawnParticles([plane.pos[0], plane.pos[1] - 3, plane.pos[2]], [0, 2.5, 0], 18,
      plane.lastTouchdown.onRunway ? PALETTE.cream : PALETTE.meadowDry, 0.9, 1.6, 7);
  }
}

function update(dt, time) {
  handleActions();
  if (state === 'flying' && !shot) {
    const axes = input.axes();
    plane.braking = axes.brake;
    // Substep so fast flight never tunnels through a ring or the ground.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < steps; i++) {
      plane.step(dt / steps, axes, time);
      sortie.step(dt / steps, plane);
    }
    handleEvents();
    // Exhaust puffs and wingtip trails in hard turns.
    if (plane.throttle > 0.25 && Math.random() < dt * 26) {
      const { forward } = attitudeBasis(plane.yaw, plane.pitch, plane.roll);
      spawnParticles(add(plane.pos, scale(forward, -6)), scale(forward, -7), 1,
        PALETTE.cream, 0.85, 1.15, 1.6);
    }
    if (Math.abs(plane.roll) > 0.75 && plane.speed > 48) {
      const { right } = attitudeBasis(plane.yaw, plane.pitch, plane.roll);
      for (const side of [-1, 1]) {
        spawnParticles(add(plane.pos, scale(right, side * 7.4)), [0, -0.6, 0], 1, PALETTE.white, 0.7, 0.85, 0.6);
      }
    }
    if (plane.service(dt) && !serviced && sortie.leg > 0) {
      serviced = true;
      hud.toast('Refuelling and patching the airframe…', 2.4);
    }
    sound.update(plane.throttle, plane.speed, true);
    sound.stallHorn(plane.stall);
    if ((sortie.finished || sortie.failed) && state === 'flying') {
      endTimer += dt;
      if (endTimer > (sortie.failed ? 1.7 : 1.1)) showPanel();
    }
  } else {
    sound.update(0, 0, false);
    sound.stallHorn(false);
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.age += dt;
    if (p.age > p.life) { particles.splice(i, 1); continue; }
    p.pos = add(p.pos, scale(p.vel, dt));
    p.vel[1] += dt * 1.6;
  }
  shake = Math.max(0, shake - dt * 1.7);
}

// Camera: title orbit, chase with lag, cockpit over the nose.
function camera(dt, time) {
  const { forward, right, up } = attitudeBasis(plane.yaw, plane.pitch, plane.roll);
  let eye, look, camUp = [0, 1, 0];
  if (state === 'title') {
    const a = 2.45 + Math.sin(time * 0.09) * 0.55;
    eye = [plane.pos[0] + Math.sin(a) * 52, plane.pos[1] + 17 + Math.sin(time * 0.23) * 3, plane.pos[2] + Math.cos(a) * 52];
    look = add(plane.pos, [-6, 4.5, -30]);
    camPos = eye; camLook = look;
  } else if (cameraMode === 'cockpit') {
    eye = add(add(plane.pos, scale(up, 1.75)), scale(forward, -0.6));
    look = add(eye, add(scale(forward, 120), scale(up, -4)));
    camUp = up;
    camPos = eye; camLook = look;
  } else {
    const back = 27 + plane.speed * 0.10;
    const desired = add(add(plane.pos, scale(forward, -back)), [0, 8.5 - plane.pitch * 7, 0]);
    desired[1] = Math.max(desired[1], heightAt(desired[0], desired[2]) + 4.5);
    const k = shot ? 1 : 1 - Math.exp(-4.2 * dt);
    camPos = [lerp(camPos[0], desired[0], k), lerp(camPos[1], desired[1], k), lerp(camPos[2], desired[2], k)];
    const desiredLook = add(add(plane.pos, scale(forward, 64)), [0, 2.5, 0]);
    camLook = [lerp(camLook[0], desiredLook[0], k), lerp(camLook[1], desiredLook[1], k), lerp(camLook[2], desiredLook[2], k)];
    eye = camPos; look = camLook;
    camUp = normalize(add([0, 1, 0], scale(right, -plane.roll * 0.22)));
  }
  if (shake > 0) {
    eye = add(eye, [(Math.random() - 0.5) * shake * 1.6, (Math.random() - 0.5) * shake * 1.6, 0]);
  }
  const fwd = normalize(sub(look, eye));
  const rightV = normalize([fwd[2] * camUp[1] - fwd[1] * camUp[2], fwd[0] * camUp[2] - fwd[2] * camUp[0], fwd[1] * camUp[0] - fwd[0] * camUp[1]]);
  // cross(fwd, up) points left in this axis setup; flip for a right vector.
  const camRight = scale(rightV, -1);
  const camUpV = [
    camRight[1] * fwd[2] - camRight[2] * fwd[1],
    camRight[2] * fwd[0] - camRight[0] * fwd[2],
    camRight[0] * fwd[1] - camRight[1] * fwd[0],
  ];
  return { eye, look, up: camUp, fwd, right: camRight, upV: normalize(camUpV) };
}

function project(point, viewProj) {
  const [x, y, z] = point;
  const w = viewProj[3] * x + viewProj[7] * y + viewProj[11] * z + viewProj[15];
  if (w <= 0.1) return { visible: false };
  const nx = (viewProj[0] * x + viewProj[4] * y + viewProj[8] * z + viewProj[12]) / w;
  const ny = (viewProj[1] * x + viewProj[5] * y + viewProj[9] * z + viewProj[13]) / w;
  if (Math.abs(nx) > 1.05 || Math.abs(ny) > 1.05) return { visible: false };
  return {
    visible: true,
    x: (nx * 0.5 + 0.5) * innerWidth,
    y: (0.5 - ny * 0.5) * innerHeight,
    dist: dist(plane.pos, point),
  };
}

function drawDynamic(builder, alpha = 1) {
  if (!builder.data.length) return;
  const mesh = builder.build(gl);
  renderer.draw(mesh, IDENTITY, alpha);
  gl.deleteBuffer(mesh.buf);
}

function render(dt, time) {
  renderer.resize();
  const cam = camera(dt, time);
  const fov = cameraMode === 'cockpit' && state !== 'title' ? rad(72) : rad(62 + clamp(plane.speed - 45, 0, 45) * 0.10);
  const proj = perspective(fov, renderer.aspect, 0.5, 14000);
  const view = lookAt(cam.eye, cam.look, cam.up);
  const viewProj = multiply(proj, view);

  renderer.drawSky(cam.fwd, cam.right, cam.upV, time);
  renderer.beginScene(viewProj, cam.eye);

  renderer.draw(meshes.terrain, IDENTITY);
  renderer.draw(meshes.water, IDENTITY, 0.9);
  renderer.draw(meshes.scenery, IDENTITY);
  renderer.draw(meshes.runway, IDENTITY);
  renderer.draw(meshes.clouds, translated(Math.sin(time * 0.006) * 130, 0, time * 0.0 + Math.cos(time * 0.004) * 60), 0.96);

  // Thermals as faint rising columns.
  for (const t of THERMALS) {
    renderer.draw(meshes.pillar, translated(t.x, heightAt(t.x, t.z), t.z, 2.6), 0.028 + 0.012 * Math.sin(time * 1.4 + t.x));
  }

  // Ring gates: active gold and pulsing, upcoming pale, done faint.
  RINGS.forEach((r, i) => {
    const active = sortie.current.id === 'rings' && i === sortie.ringIndex;
    const done = sortie.current.id !== 'rings' ? sortie.leg > 1 : i < sortie.ringIndex;
    const s = active ? 1 + Math.sin(time * 3.2) * 0.035 : 1;
    renderer.draw(meshes.rings[i], modelMatrix([r.x, r.y, r.z], ringYaw[i], 0, 0, s), active ? 1 : done ? 0.22 : 0.55);
  });

  // Light pillar over the current target.
  const target = sortie.target();
  if (target && state !== 'title') {
    const gy = heightAt(target.x, target.z);
    renderer.draw(meshes.pillar, translated(target.x, gy, target.z, 0.55), 0.07 + 0.025 * Math.sin(time * 2.6));
  }

  // Windsock swinging with the wind.
  {
    const b = new Builder();
    const windYaw = Math.atan2(plane.wind[0], -plane.wind[2]);
    const droop = clamp(1 - Math.hypot(plane.wind[0], plane.wind[2]) / 9, 0.15, 1);
    const dir = [Math.sin(windYaw), -droop * 0.55, -Math.cos(windYaw)];
    const base = [70, RUNWAY.elev + 16.6, 760];
    const tip = add(base, scale(dir, 7.5));
    b.cone(0, 0, 0, 0.001, 0.001, PALETTE.coral, 3); // keep builder non-empty shape
    b.quad(add(base, [0, 1.1, 0]), add(base, [0, -1.1, 0]), add(tip, [0, -0.35, 0]), add(tip, [0, 0.35, 0]), PALETTE.coral, 0.3);
    drawDynamic(b);
  }

  // Birds wheeling over the lake at dusk.
  {
    const b = new Builder();
    for (let flock = 0; flock < 2; flock++) {
      const cx = flock ? 620 : -1050, cz = flock ? -900 : 1450, cy = flock ? 430 : 360;
      for (let i = 0; i < 9; i++) {
        const a = time * 0.11 + i * 0.55 + flock * 2;
        const px = cx + Math.cos(a) * (120 + i * 14);
        const pz = cz + Math.sin(a) * (120 + i * 14);
        const py = cy + Math.sin(time * 0.7 + i) * 9;
        const flap = Math.sin(time * 7 + i * 1.7) * 1.5;
        const heading = a + Math.PI / 2;
        const rx = Math.cos(heading), rz = -Math.sin(heading);
        b.tri([px, py, pz], [px + rx * 3.4, py + flap, pz + rz * 3.4], [px - Math.sin(heading) * 1.6, py, pz - Math.cos(heading) * 1.6], PALETTE.ink);
        b.tri([px, py, pz], [px - Math.sin(heading) * 1.6, py, pz - Math.cos(heading) * 1.6], [px - rx * 3.4, py + flap, pz - rz * 3.4], PALETTE.ink);
      }
    }
    drawDynamic(b);
  }

  // The parcel under its canopy.
  if (sortie.parcel) {
    const p = sortie.parcel;
    renderer.draw(meshes.parcel, modelMatrix(p.pos, time * 0.4, Math.sin(time * 1.3) * 0.14, Math.cos(time * 1.1) * 0.14));
  }

  // Aircraft (hidden in cockpit view; the SVG coaming stands in).
  if (!(cameraMode === 'cockpit' && state !== 'title')) {
    const model = modelMatrix(plane.pos, plane.yaw, plane.pitch, plane.roll);
    renderer.draw(meshes.aircraft, model);
    if (plane.gear > 0.04) {
      const gearModel = modelMatrix(
        add(plane.pos, scale(attitudeBasis(plane.yaw, plane.pitch, plane.roll).up, (1 - plane.gear) * 1.9)),
        plane.yaw, plane.pitch, plane.roll);
      renderer.draw(meshes.gear, gearModel, clamp(plane.gear * 1.6, 0, 1));
    }
    const { forward, up } = attitudeBasis(plane.yaw, plane.pitch, plane.roll);
    const nose = add(add(plane.pos, scale(forward, 4.75)), scale(up, 0.15));
    renderer.draw(meshes.prop, modelMatrix(nose, plane.yaw, plane.pitch, plane.propAngle));
    if (plane.throttle > 0.04 || plane.speed > 8) {
      renderer.draw(meshes.propDisc, modelMatrix(nose, plane.yaw, plane.pitch, 0), 0.16 + plane.throttle * 0.12);
    }
  }

  // Particles as soft billboarded quads (camera-facing via cam basis).
  if (particles.length) {
    const b = new Builder();
    for (const p of particles) {
      const fade = 1 - p.age / p.life;
      const s = p.size * (1.6 - fade * 0.6);
      const r = scale(cam.right, s), u = scale(cam.upV, s);
      b.quad(
        add(add(p.pos, scale(r, -1)), scale(u, -1)), add(add(p.pos, r), scale(u, -1)),
        add(add(p.pos, r), u), add(add(p.pos, scale(r, -1)), u),
        p.color, 0.35 * fade);
    }
    drawDynamic(b, 0.55);
  }

  // HUD.
  if (state !== 'title') {
    const targetScreen = target ? project([target.x, target.y, target.z], viewProj) : null;
    const targetBearing = target
      ? ((Math.atan2(target.x - plane.pos[0], -(target.z - plane.pos[2])) * 180 / Math.PI) + 360) % 360
      : null;
    hud.update(plane, sortie, targetScreen, targetBearing);
    void headingOf;
  }
}

// Deterministic poses for screenshots: ?shot=cover|cockpit|beacon|approach
function applyShot(name) {
  document.getElementById('title').classList.add('hidden');
  hud.show(true);
  state = 'flying';
  const pose = (pos, yaw, pitch, roll, speed, throttle, leg, score, time) => {
    plane.pos = pos; plane.yaw = yaw; plane.pitch = pitch; plane.roll = roll;
    plane.speed = speed; plane.throttle = throttle; plane.onGround = false;
    plane.gear = leg === 4 ? 1 : 0; plane.gearTarget = plane.gear;
    plane.flaps = leg === 4 ? 1 : 0;
    plane.fuel = 0.74; plane.damage = 0.04; plane.vs = pitch * speed * 0.8;
    sortie.leg = leg; sortie.score = score; sortie.time = time;
    sortie.legScores = [400, 2600, 1400, 0, 0];
  };
  if (name === 'cover') {
    pose([30, 188, 655], 0.05, 0.05, -0.20, 57, 0.74, 1, 400, 64);
    sortie.ringIndex = 0;
  } else if (name === 'cockpit') {
    pose([-64, 306, -640], -0.16, 0.02, 0.14, 61, 0.68, 1, 1750, 142);
    sortie.ringIndex = 2;
    cameraMode = 'cockpit';
    hud.setCockpit(true);
  } else if (name === 'beacon') {
    pose([688, 216, -372], 1.08, -0.02, 0.30, 49, 0.55, 2, 4200, 268);
    sortie.beaconIndex = 0;
    sortie.legScores = [400, 3300, 0, 0, 0];
  } else if (name === 'approach') {
    pose([-14, 118, 1830], 0.015, -0.045, -0.05, 36, 0.34, 4, 7450, 512);
    sortie.legScores = [400, 3300, 1900, 1250, 0];
  }
  plane.propAngle = 0.7;
  camPos = [0, 0, 0];
}
if (shot) applyShot(shot);

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  const time = shot ? 140 + now / 1000 * 0.12 : now / 1000;
  if (state !== 'paused') update(dt, time);
  else handleActions();
  render(dt, time);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
