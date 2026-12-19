// The valley: analytic terrain (so physics and rendering agree exactly),
// a river, a lake, lit villages, a runway, ring gates, beacons and thermals.
// Everything is placed from a fixed seed — the same valley every load.

import { clamp, hexColor, lerp, mixColor, mulberry32, smoothstep } from './math.js';
import { Builder, PALETTE } from './render.js';

export const WORLD_RADIUS = 4600;
export const WATER_Y = 3;
export const RUNWAY = { x: 0, z: 1150, length: 760, width: 38, heading: 0, elev: 26 };
export const DROP_ZONE = { x: -980, z: -620, radius: 90 };

// River centreline x as a function of z: a lazy S through the valley floor.
export function riverX(z) {
  return 260 * Math.sin(z * 0.00055) + 120 * Math.sin(z * 0.0016 + 1.7);
}

function ridgeNoise(x, z) {
  return Math.sin(x * 0.0011 + z * 0.0007) * 0.5
    + Math.sin(x * 0.0027 - z * 0.0019 + 2.1) * 0.3
    + Math.sin((x + z) * 0.0052) * 0.2;
}

// Terrain height in metres. Valley floor near y=26, peaks past 700.
export function heightAt(x, z) {
  const side = smoothstep(650, 2600, Math.abs(x - riverX(z) * 0.35));
  const north = smoothstep(1500, 3800, -z);
  const south = smoothstep(2200, 4200, z);
  const massif = Math.max(side, north * 0.92, south * 0.55);
  let h = 24
    + 14 * Math.sin(x * 0.004 + 1.3) * Math.cos(z * 0.0031)
    + 9 * Math.sin(x * 0.011 - z * 0.007);
  const peaks = Math.pow(massif, 1.6) * (560 + 340 * ridgeNoise(x, z));
  h += peaks;
  // Carve the river channel.
  const riverDist = Math.abs(x - riverX(z));
  const channel = smoothstep(105, 22, riverDist) * (1 - massif);
  h = lerp(h, 0.5, channel * 0.92);
  // Lake basin to the south-west.
  const lakeDist = Math.hypot(x + 1250, z - 1750);
  h = lerp(h, -6, smoothstep(620, 300, lakeDist) * 0.95);
  // Flatten the airfield shelf and the village bench beside it.
  const fieldDist = Math.hypot((x - RUNWAY.x) / 1.6, z - RUNWAY.z);
  h = lerp(h, RUNWAY.elev, smoothstep(620, 330, fieldDist));
  const benchDist = Math.hypot(x - 430, z - 980);
  h = lerp(h, 34, smoothstep(420, 200, benchDist) * 0.9);
  const dropDist = Math.hypot(x - DROP_ZONE.x, z - DROP_ZONE.z);
  h = lerp(h, 30, smoothstep(300, 130, dropDist) * 0.85);
  return h;
}

export function slopeAt(x, z) {
  const e = 14;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

// The sortie course: six rings up the valley, three low beacons, then home.
export const RINGS = [
  { x: 60, y: 150, z: 420, r: 34 },
  { x: 320, y: 210, z: -260, r: 32 },
  { x: -140, y: 285, z: -980, r: 32 },
  { x: -620, y: 360, z: -1660, r: 34 },
  { x: 180, y: 430, z: -2280, r: 36 },
  { x: 760, y: 330, z: -1560, r: 34 },
];
export const BEACONS = [
  { x: 980, z: -520, name: 'Eastwatch light' },
  { x: 540, z: 560, name: 'Millpond light' },
  { x: -760, z: 420, name: 'Lakeside light' },
];
for (const bc of BEACONS) bc.y = heightAt(bc.x, bc.z) + 49;
DROP_ZONE.y = heightAt(DROP_ZONE.x, DROP_ZONE.z);

export const THERMALS = [
  { x: -420, z: -420, r: 150, lift: 7 },
  { x: 680, z: -1150, r: 170, lift: 8 },
  { x: -1050, z: 250, r: 150, lift: 6 },
];

function terrainColor(x, z, h, slope) {
  const jitter = 0.92 + 0.16 * ((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1 + 1) % 1;
  let c;
  if (h < WATER_Y + 1.1) c = PALETTE.sand;
  else if (h > 500) c = mixColor(PALETTE.rock, PALETTE.snow, smoothstep(500, 700, h));
  else if (h > 330 || slope > 0.85) c = mixColor(PALETTE.rockWarm, PALETTE.rock, smoothstep(330, 560, h));
  else if (slope > 0.42) c = mixColor(PALETTE.forest, PALETTE.rockWarm, smoothstep(0.42, 0.85, slope));
  else {
    const dry = smoothstep(120, 300, h);
    c = mixColor(PALETTE.meadow, PALETTE.meadowDry, dry * 0.75);
    const woods = Math.sin(x * 0.006 + 4.0) * Math.cos(z * 0.005 - 1.0);
    if (woods > 0.28 && h < 300) c = mixColor(c, PALETTE.forest, smoothstep(0.28, 0.75, woods) * 0.85);
  }
  return [c[0] * jitter, c[1] * jitter, c[2] * jitter];
}

export function buildTerrain(gl) {
  const b = new Builder();
  const N = 196, size = WORLD_RADIUS * 2;
  const step = size / N;
  const heights = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      heights[j * (N + 1) + i] = heightAt(-WORLD_RADIUS + i * step, -WORLD_RADIUS + j * step);
    }
  }
  const at = (i, j) => [-WORLD_RADIUS + i * step, heights[j * (N + 1) + i], -WORLD_RADIUS + j * step];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = at(i, j), c = at(i + 1, j), d = at(i, j + 1), e = at(i + 1, j + 1);
      const cx = (a[0] + e[0]) / 2, cz = (a[2] + e[2]) / 2;
      const h = (a[1] + c[1] + d[1] + e[1]) / 4;
      const slope = Math.max(Math.abs(c[1] - a[1]), Math.abs(d[1] - a[1])) / step;
      const col = terrainColor(cx, cz, h, slope);
      // Alternate diagonal so ridges do not comb in one direction.
      if ((i + j) % 2 === 0) { b.tri(a, d, c, col); b.tri(c, d, e, col); }
      else { b.tri(a, d, e, col); b.tri(a, e, c, col); }
    }
  }
  return b.build(gl);
}

export function buildWater(gl) {
  const b = new Builder();
  const s = WORLD_RADIUS;
  const c = PALETTE.water;
  b.quad([-s, WATER_Y, -s], [s, WATER_Y, -s], [s, WATER_Y, s], [-s, WATER_Y, s], c, 0.12);
  return b.build(gl);
}

const WINDOW = hexColor('#ffd88a');

function house(b, rng, x, z, yaw, scale = 1) {
  const y = heightAt(x, z);
  const w = (16 + rng() * 10) * scale, d = (13 + rng() * 8) * scale, h = (8 + rng() * 5) * scale;
  const wall = [PALETTE.cream, hexColor('#e8cfa8'), hexColor('#d9b48c'), hexColor('#c9d4c5')][Math.floor(rng() * 4)];
  b.box(x, y + h / 2, z, w, h, d, wall, yaw);
  b.roof(x, y + h, z, w * 1.12, h * 0.62, d * 1.18, rng() > 0.4 ? PALETTE.roof : PALETTE.roofSlate, yaw);
  // Lit windows on the long faces — the villages glow as dusk falls.
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const face = (fx, fz, ry) => {
    for (let i = -1; i <= 1; i++) {
      if (rng() < 0.25) continue;
      const lx = fx + i * w * 0.28 * Math.cos(ry), lz = fz - i * w * 0.28 * Math.sin(ry);
      b.box(x + lx * cos + lz * sin, y + h * 0.52, z - lx * sin + lz * cos, 1.7 * scale, 2.3 * scale, 0.4, WINDOW, yaw + ry, 1);
    }
  };
  face(0, -d / 2 - 0.15, 0);
  face(0, d / 2 + 0.15, 0);
}

function village(b, rng, cx, cz, count, spread) {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * spread;
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r * 0.8;
    if (Math.abs(x - riverX(z)) < 90) continue;
    if (slopeAt(x, z) > 0.35) continue;
    house(b, rng, x, z, rng() * Math.PI, 0.9 + rng() * 0.5);
  }
  // Church spire: the landmark every pilot steers by.
  const y = heightAt(cx, cz);
  b.box(cx, y + 11, cz, 13, 22, 13, PALETTE.cream, 0.3);
  b.cone(cx, y + 22, cz, 9.5, 26, PALETTE.teal, 4);
  b.box(cx, y + 50, cz, 1.2, 5, 1.2, WINDOW, 0, 1);
}

export function buildScenery(gl) {
  const rng = mulberry32(20261219);
  const b = new Builder();

  // Pine forest: two stacked cones and a trunk, thousands of them, one mesh.
  let trees = 0;
  for (let i = 0; i < 5200 && trees < 2100; i++) {
    const x = (rng() * 2 - 1) * 3900, z = (rng() * 2 - 1) * 3900;
    const h = heightAt(x, z);
    if (h < WATER_Y + 4 || h > 430) continue;
    if (slopeAt(x, z) > 0.75) continue;
    if (Math.abs(x - riverX(z)) < 70) continue;
    if (Math.hypot(x - RUNWAY.x, z - RUNWAY.z) < 480) continue;
    const woods = Math.sin(x * 0.006 + 4.0) * Math.cos(z * 0.005 - 1.0);
    if (woods < -0.15 && rng() > 0.25) continue;
    const s = 0.8 + rng() * 0.9;
    const green = rng() > 0.5 ? PALETTE.forest : PALETTE.forestDeep;
    b.cylinder(x, h - 1, z, 0.7 * s, 0.5 * s, 5 * s, PALETTE.trunk, 5);
    b.cone(x, h + 3 * s, z, 5.2 * s, 13 * s, green, 7);
    b.cone(x, h + 10 * s, z, 3.6 * s, 10 * s, green, 7);
    trees++;
  }

  // Villages with lit windows.
  village(b, rng, 430, 980, 34, 260);
  village(b, rng, -560, -150, 22, 200);
  village(b, rng, 720, -1420, 18, 190);
  village(b, rng, -880, 1350, 16, 180);

  // Bridges over the river.
  for (const bz of [640, -420, -1520]) {
    const bx = riverX(bz);
    const deckY = 34;
    b.box(bx, deckY, bz, 330, 4, 15, hexColor('#9a7a5c'), 0);
    for (const off of [-120, -40, 40, 120]) b.box(bx + off, deckY / 2, bz, 9, deckY, 11, PALETTE.rock, 0);
    for (const side of [-7, 7]) b.box(bx, deckY + 3.4, bz + side, 330, 2.6, 1.2, PALETTE.roof, 0);
    for (let i = -3; i <= 3; i++) b.box(bx + i * 46, deckY + 6, bz - 7, 1.1, 3.4, 1.1, WINDOW, 0, 1);
  }

  // Airfield: hangars, tower, windsock, fuel drums.
  const fy = RUNWAY.elev;
  for (const [hx, hz, yaw] of [[-150, 880, 0.12], [-165, 1010, -0.06], [170, 920, Math.PI / 2]]) {
    b.box(hx, fy + 11, hz, 62, 22, 46, hexColor('#b8c4c9'), yaw);
    b.roof(hx, fy + 22, hz, 66, 13, 50, PALETTE.coralDeep, yaw);
    b.box(hx, fy + 9, hz - 24, 40, 17, 1.5, PALETTE.ink, yaw);
  }
  b.cylinder(150, fy, 1240, 7, 9, 42, PALETTE.cream, 8);
  b.box(150, fy + 47, 1240, 24, 11, 24, PALETTE.glass, 0.2, 0.35);
  b.roof(150, fy + 52.5, 1240, 28, 7, 28, PALETTE.coral, 0.2);
  b.box(150, fy + 62, 1240, 2, 6, 2, WINDOW, 0, 1);
  // Windsock pole; the sock itself is drawn live so it can swing.
  b.cylinder(70, fy, 760, 0.5, 0.4, 17, PALETTE.white, 6);
  for (let i = 0; i < 7; i++) {
    b.cylinder(-95 + i * 6.5, fy, 790 + (i % 2) * 6, 2.4, 2.4, 6, i % 2 ? PALETTE.coral : PALETTE.teal, 8);
  }

  // Beacon towers for the low-pass leg.
  for (const bc of BEACONS) {
    const y = heightAt(bc.x, bc.z);
    b.cylinder(bc.x, y, bc.z, 6, 3.4, 44, PALETTE.cream, 8);
    b.cylinder(bc.x, y + 16, bc.z, 5.2, 4.6, 8, PALETTE.coral, 8);
    b.cylinder(bc.x, y + 32, bc.z, 4.2, 3.8, 8, PALETTE.coral, 8);
    b.blob(bc.x, y + 49, bc.z, 4.6, 4.6, 4.6, WINDOW, 1);
    bc.y = y + 49;
  }

  // Parcel drop target: painted rings on the meadow.
  const dy = heightAt(DROP_ZONE.x, DROP_ZONE.z);
  for (const [r, col] of [[DROP_ZONE.radius, PALETTE.coral], [DROP_ZONE.radius * 0.62, PALETTE.cream], [DROP_ZONE.radius * 0.3, PALETTE.coral]]) {
    b.cylinder(DROP_ZONE.x, dy + 0.4, DROP_ZONE.z, r, r, 0.8, col, 36);
  }
  DROP_ZONE.y = dy;

  return b.build(gl);
}

export function buildRunway(gl) {
  const b = new Builder();
  const { x, z, length, width, elev } = RUNWAY;
  const asphalt = hexColor('#33303e');
  b.box(x, elev + 0.3, z, width, 0.6, length, asphalt, 0);
  b.box(x, elev + 0.25, z, width + 26, 0.5, length + 60, hexColor('#5c6b4a'), 0);
  // Centreline dashes and threshold piano keys.
  for (let i = 0; i < 13; i++) {
    b.box(x, elev + 0.75, z - length / 2 + 60 + i * 56, 2.2, 0.25, 26, PALETTE.white, 0, 0.25);
  }
  for (const end of [-1, 1]) {
    for (let i = -2; i <= 2; i++) {
      b.box(x + i * 6.4, elev + 0.75, z + end * (length / 2 - 26), 3.4, 0.25, 34, PALETTE.white, 0, 0.25);
    }
  }
  // Edge lights and approach lights, lit for dusk.
  for (let i = 0; i <= 14; i++) {
    const lz = z - length / 2 + i * (length / 14);
    for (const side of [-1, 1]) b.blob(x + side * (width / 2 + 3), elev + 1.6, lz, 1.15, 1.15, 1.15, PALETTE.amber, 1);
  }
  for (let i = 1; i <= 6; i++) {
    b.blob(x, elev + 1.4, z + length / 2 + i * 42, 1.3, 1.3, 1.3, PALETTE.white, 1);
    b.blob(x, elev + 1.4, z - length / 2 - i * 42, 1.3, 1.3, 1.3, PALETTE.white, 1);
  }
  // PAPI boxes beside the south threshold.
  for (let i = 0; i < 4; i++) {
    b.box(x - width / 2 - 12 - i * 5, elev + 1.6, z + length / 2 - 90, 3.4, 2.2, 3.4, i < 2 ? PALETTE.white : hexColor('#ff4d5e'), 0, 1);
  }
  // Apron in front of the hangars.
  b.box(-120, elev + 0.35, 950, 150, 0.55, 300, hexColor('#4a4658'), 0);
  return b.build(gl);
}

// One ring gate mesh, centred on origin facing +z; drawn per ring with state colour.
export function buildRing(gl, radius) {
  const b = new Builder();
  const segs = 40, tube = 1.7;
  for (let i = 0; i < segs; i++) {
    const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
    const p = (a, dr, dz) => [Math.cos(a) * (radius + dr), Math.sin(a) * (radius + dr), dz];
    const col = i % 2 === 0 ? PALETTE.gold : PALETTE.cream;
    b.quad(p(a0, -tube, -tube), p(a1, -tube, -tube), p(a1, tube, -tube), p(a0, tube, -tube), col, 0.55);
    b.quad(p(a0, tube, tube), p(a1, tube, tube), p(a1, -tube, tube), p(a0, -tube, tube), col, 0.55);
    b.quad(p(a0, tube, -tube), p(a1, tube, -tube), p(a1, tube, tube), p(a0, tube, tube), col, 0.55);
    b.quad(p(a0, -tube, tube), p(a1, -tube, tube), p(a1, -tube, -tube), p(a0, -tube, -tube), col, 0.55);
  }
  // Corner flags so the gate reads at distance.
  for (const a of [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4]) {
    b.blob(Math.cos(a) * radius, Math.sin(a) * radius, 0, 3.2, 3.2, 3.2, PALETTE.coral, 0.8);
  }
  return b.build(gl);
}

export function buildClouds(gl) {
  const rng = mulberry32(777);
  const b = new Builder();
  const warm = hexColor('#f7c8a8'), lit = hexColor('#ffe3c4'), shade = hexColor('#b98bb0');
  for (let i = 0; i < 42; i++) {
    const cx = (rng() * 2 - 1) * 4200, cz = (rng() * 2 - 1) * 4200;
    const cy = 780 + rng() * 420;
    const puffs = 6 + Math.floor(rng() * 5);
    for (let p = 0; p < puffs; p++) {
      const px = cx + (rng() * 2 - 1) * 150, pz = cz + (rng() * 2 - 1) * 70;
      const r = 46 + rng() * 72;
      b.blob(px, cy + (rng() * 2 - 1) * 30, pz, r, r * 0.52, r * 0.72, p % 4 === 0 ? shade : (rng() > 0.5 ? warm : lit), 0.55);
    }
  }
  return b.build(gl);
}

// Translucent light pillar marking the active target.
export function buildPillar(gl) {
  const b = new Builder();
  b.cylinder(0, 0, 0, 9, 13, 620, PALETTE.amber, 14, 0.9);
  return b.build(gl);
}

export { clamp, lerp };
