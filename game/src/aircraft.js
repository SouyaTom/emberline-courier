// The mail plane: a cream-and-coral high-wing monoplane built from tapered
// prisms, with a glazed cabin, striped wings, spatted gear and a spinning prop.
// Model space: +x right wing, +y up, -z nose. Wingspan about 15 m.

import { hexColor } from './math.js';
import { Builder, PALETTE } from './render.js';

// A tapered box between two cross-sections along z.
function tapered(b, z0, z1, w0, h0, y0, w1, h1, y1, color, emissive = 0) {
  const c = (z, w, h, y) => [
    [-w / 2, y - h / 2, z], [w / 2, y - h / 2, z],
    [w / 2, y + h / 2, z], [-w / 2, y + h / 2, z],
  ];
  const a = c(z0, w0, h0, y0), d = c(z1, w1, h1, y1);
  b.quad(a[0], a[1], d[1], d[0], color, emissive); // belly
  b.quad(a[3], d[3], d[2], a[2], color, emissive); // top
  b.quad(a[0], d[0], d[3], a[3], color, emissive); // left
  b.quad(a[1], a[2], d[2], d[1], color, emissive); // right
  b.quad(a[0], a[3], a[2], a[1], color, emissive); // front cap
  b.quad(d[0], d[1], d[2], d[3], color, emissive); // back cap
}

// Wing panel from root to tip with dihedral and a coral tip stripe.
function wingPanel(b, side) {
  const rootX = 0.9 * side, tipX = 7.6 * side;
  const rootY = 1.55, tipY = 2.15, chord = 2.5, thick = 0.34;
  const seg = (x0, x1, col) => {
    const y = (x) => rootY + (tipY - rootY) * (Math.abs(x) - 0.9) / 6.7;
    const c0 = chord * (1 - 0.22 * (Math.abs(x0) - 0.9) / 6.7);
    const c1 = chord * (1 - 0.22 * (Math.abs(x1) - 0.9) / 6.7);
    const a = [x0, y(x0), -1.15], bb = [x1, y(x1), -1.15 + (c0 - c1) / 2];
    const d = [x1, y(x1), -1.15 + (c0 + c1) / 2], e = [x0, y(x0), -1.15 + c0];
    const up = (p) => [p[0], p[1] + thick / 2, p[2]];
    const dn = (p) => [p[0], p[1] - thick / 2, p[2]];
    if (side > 0) {
      b.quad(up(a), up(bb), up(d), up(e), col);
      b.quad(dn(bb), dn(a), dn(e), dn(d), col);
      b.quad(dn(a), dn(bb), up(bb), up(a), col);
      b.quad(dn(d), dn(e), up(e), up(d), col);
    } else {
      b.quad(up(bb), up(a), up(e), up(d), col);
      b.quad(dn(a), dn(bb), dn(d), dn(e), col);
      b.quad(dn(bb), dn(a), up(a), up(bb), col);
      b.quad(dn(e), dn(d), up(d), up(e), col);
    }
  };
  seg(rootX, 4.6 * side, PALETTE.cream);
  seg(4.6 * side, 6.1 * side, PALETTE.coral);
  seg(6.1 * side, tipX, PALETTE.cream);
  // Navigation light at the tip.
  b.blob(tipX, tipY, -0.4, 0.34, 0.34, 0.34, side > 0 ? hexColor('#37e08b') : hexColor('#ff4d5e'), 1);
  // Wing strut down to the fuselage.
  const sx = 3.4 * side;
  b.box(sx / 2 + 0.4 * side, 0.55, 0.1, Math.abs(sx) - 0.4, 0.16, 0.3, PALETTE.coralDeep, 0);
}

export function buildAircraft(gl) {
  const b = new Builder();
  // Fuselage: engine cowling, cabin, tapering tail boom.
  tapered(b, -4.6, -3.4, 1.7, 1.9, 0.15, 2.0, 2.2, 0.25, PALETTE.coral);
  tapered(b, -3.4, -0.6, 2.0, 2.2, 0.25, 2.15, 2.5, 0.35, PALETTE.cream);
  tapered(b, -0.6, 1.8, 2.15, 2.5, 0.35, 1.55, 1.9, 0.55, PALETTE.cream);
  tapered(b, 1.8, 5.6, 1.55, 1.9, 0.55, 0.55, 0.95, 0.95, PALETTE.cream);
  // Coral cheatline along the cabin.
  for (const side of [-1, 1]) {
    b.box(side * 1.09, -0.05, 0.4, 0.06, 0.5, 5.6, PALETTE.coral, 0);
    b.box(side * 1.09, -0.62, 0.4, 0.06, 0.22, 5.6, PALETTE.teal, 0);
  }
  // Glazed cabin: windshield and side windows, lit from inside.
  const glass = hexColor('#2b4258');
  b.quad([-0.95, 0.75, -3.35], [0.95, 0.75, -3.35], [0.92, 1.62, -2.45], [-0.92, 1.62, -2.45], glass, 0.5);
  for (const side of [-1, 1]) {
    b.box(side * 1.1, 1.05, -1.7, 0.07, 0.95, 1.7, glass, 0, 0.5);
    b.box(side * 1.1, 1.05, 0.15, 0.07, 0.95, 1.5, glass, 0, 0.45);
  }
  // Roof and cargo pod under the belly (the mail goes here).
  b.box(0, 1.68, -0.7, 1.9, 0.34, 3.4, PALETTE.coral, 0);
  tapered(b, -1.6, 1.6, 1.25, 0.8, -1.25, 0.9, 0.6, -1.05, PALETTE.teal);
  // Exhaust stubs.
  for (const side of [-1, 1]) b.cylinder(side * 0.95, -0.75, -3.9, 0.16, 0.16, 0.5, PALETTE.ink, 6);

  wingPanel(b, 1);
  wingPanel(b, -1);

  // Tail: fin with coral flash, rudder, stabiliser with coral tips.
  const fin = [[-0.14, 1.1, 4.1], [0.14, 1.1, 4.1], [0.14, 3.1, 5.15], [-0.14, 3.1, 5.15]];
  const finBack = [[-0.14, 1.15, 5.75], [0.14, 1.15, 5.75], [0.14, 3.1, 5.15], [-0.14, 3.1, 5.15]];
  b.quad(fin[0], fin[1], fin[2], fin[3], PALETTE.coral);
  b.quad(finBack[1], finBack[0], finBack[3], finBack[2], PALETTE.coralDeep);
  b.quad(fin[1], finBack[1], finBack[2], fin[2], PALETTE.coral);
  b.quad(finBack[0], fin[0], fin[3], finBack[3], PALETTE.coral);
  for (const side of [-1, 1]) {
    b.box(side * 1.65, 1.28, 5.15, 3.3, 0.22, 1.55, PALETTE.cream, 0);
    b.box(side * 3.05, 1.28, 5.15, 0.65, 0.24, 1.55, PALETTE.coral, 0);
  }
  b.blob(0, 1.35, 5.85, 0.3, 0.3, 0.3, PALETTE.white, 1); // tail light
  b.blob(0, 1.95, -0.7, 0.3, 0.3, 0.3, hexColor('#ff4d5e'), 1); // beacon

  return b.build(gl);
}

// Landing gear as its own mesh so it can retract.
export function buildGear(gl) {
  const b = new Builder();
  for (const side of [-1, 1]) {
    b.box(side * 1.35, -1.55, -1.7, 0.22, 1.7, 0.3, PALETTE.ink, 0);
    // Wheel spat in coral with a dark tyre peeking out.
    b.blob(side * 1.45, -2.45, -1.7, 0.42, 0.78, 1.05, PALETTE.coral, 0);
    b.cylinder(side * 1.45, -2.95, -1.7, 0.52, 0.52, 0.1, PALETTE.ink, 10);
  }
  b.box(0, -1.7, -4.0, 0.2, 1.5, 0.26, PALETTE.ink, 0);
  b.blob(0, -2.55, -4.0, 0.34, 0.6, 0.8, PALETTE.coral, 0);
  return b.build(gl);
}

// Propeller: two blades plus spinner; a translucent disc is drawn over it.
export function buildPropeller(gl) {
  const b = new Builder();
  b.cone(0, 0, 0, 0.42, 0.9, PALETTE.coral, 10);
  for (const side of [-1, 1]) {
    b.box(0, side * 1.45, 0.28, 0.34, 2.7, 0.12, hexColor('#3a2c22'), 0);
    b.box(0, side * 2.62, 0.28, 0.36, 0.42, 0.13, PALETTE.gold, 0, 0.3);
  }
  return b.build(gl);
}

export function buildPropDisc(gl) {
  const b = new Builder();
  const segs = 28, r = 2.85;
  for (let i = 0; i < segs; i++) {
    const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
    b.tri([0, 0, 0], [Math.cos(a0) * r, Math.sin(a0) * r, 0], [Math.cos(a1) * r, Math.sin(a1) * r, 0],
      hexColor('#d8c9b8'), 0.15);
  }
  return b.build(gl);
}

// The parcel: a crate with a little parachute canopy, drawn once dropped.
export function buildParcel(gl) {
  const b = new Builder();
  b.box(0, 0, 0, 1.5, 1.1, 1.5, hexColor('#b98a5a'), 0.3);
  b.box(0, 0.1, 0, 1.56, 0.3, 0.4, PALETTE.coral, 0.3);
  b.cone(0, 2.6, 0, 2.6, 1.5, PALETTE.coral, 12);
  b.cone(0, 2.62, 0, 1.7, 1.45, PALETTE.cream, 12);
  return b.build(gl);
}
