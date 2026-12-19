// HUD: mission card, compass tape, lit gauges (speed / altitude / heading),
// systems bars, target marker and warnings. Plain DOM, updated per frame.

import { clamp, headingOf } from './math.js';

const $ = (id) => document.getElementById(id);
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export class Hud {
  constructor() {
    this.el = {
      root: $('hud'), kicker: $('m-kicker'), title: $('m-title'), text: $('m-text'),
      dist: $('m-dist'), wind: $('m-wind'), pips: $('pips'),
      score: $('score-v'), clock: $('clock'),
      speed: $('g-speed'), speedSub: $('g-speed-sub'), alt: $('g-alt'), vs: $('g-vs'),
      hdg: $('g-hdg'), hdgSub: $('g-hdg-sub'),
      thr: $('s-thr'), thrV: $('s-thr-v'), fuel: $('s-fuel'), fuelV: $('s-fuel-v'),
      dmg: $('s-dmg'), dmgV: $('s-dmg-v'), gear: $('s-gear'),
      target: $('target'), targetDist: $('target-dist'),
      warn: $('warn'), toast: $('toast'), compass: $('compass-c'),
      cockpit: $('cockpit'), status: $('status'),
    };
    this.toastUntil = 0;
    this.best = Number(localStorage.getItem('emberline-best') || 0);
    this.buildCockpitDials();
  }

  show(on) { this.el.root.classList.toggle('on', on); }
  setCockpit(on) {
    this.el.cockpit.classList.toggle('on', on);
    document.getElementById('keys').style.display = on ? 'none' : '';
  }

  toast(text, seconds = 2.6) {
    this.el.toast.textContent = text;
    this.el.toast.style.opacity = 1;
    this.toastUntil = performance.now() + seconds * 1000;
    this.el.status.textContent = text;
  }

  buildCockpitDials() {
    // Lit analogue dials across the cockpit coaming; needles move in update().
    const g = document.getElementById('cockpit-dials');
    const dial = (cx, label) => `
      <circle cx="${cx}" cy="636" r="44" fill="#171226" stroke="#ffb35c" stroke-opacity=".7" stroke-width="2.5"/>
      <circle cx="${cx}" cy="636" r="36" fill="none" stroke="#fff7ea" stroke-opacity=".25" stroke-width="1.5"/>
      ${Array.from({ length: 9 }, (_, i) => {
        const a = (-225 + i * 33.75) * Math.PI / 180;
        return `<line x1="${cx + Math.cos(a) * 30}" y1="${636 + Math.sin(a) * 30}" x2="${cx + Math.cos(a) * 36}" y2="${636 + Math.sin(a) * 36}" stroke="#ffd9a0" stroke-width="2.4"/>`;
      }).join('')}
      <line id="needle-${label}" x1="${cx}" y1="636" x2="${cx}" y2="606" stroke="#ff6b4a" stroke-width="4" stroke-linecap="round"/>
      <circle cx="${cx}" cy="636" r="5" fill="#ffb35c"/>
      <text x="${cx}" y="694" text-anchor="middle" font-size="13" font-weight="700" fill="#f3d9b8" letter-spacing="2">${label}</text>`;
    g.innerHTML = dial(430, 'SPEED') + dial(640, 'ALTITUDE') + dial(850, 'HEADING');
    this.needles = {
      speed: document.getElementById('needle-SPEED'),
      alt: document.getElementById('needle-ALTITUDE'),
      hdg: document.getElementById('needle-HEADING'),
    };
  }

  setNeedle(el, cx, frac) {
    if (!el) return;
    const a = (-225 + clamp(frac, 0, 1) * 270) * Math.PI / 180;
    el.setAttribute('x2', cx + Math.cos(a) * 30);
    el.setAttribute('y2', 636 + Math.sin(a) * 30);
  }

  drawCompass(heading, targetBearing) {
    const ctx = this.el.compass.getContext('2d');
    const W = 860, H = 104;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(24,20,38,0)';
    const pxPerDeg = 4.4;
    ctx.textAlign = 'center';
    const first = Math.floor((heading - 70) / 5) * 5;
    for (let abs = first; abs <= heading + 70; abs += 5) {
      const bearing = ((abs % 360) + 360) % 360;
      const x = W / 2 + (abs - heading) * pxPerDeg;
      const major = bearing % 45 === 0;
      ctx.strokeStyle = major ? '#ffb35c' : 'rgba(255,247,234,.55)';
      ctx.lineWidth = major ? 3.4 : 2;
      ctx.beginPath();
      ctx.moveTo(x, H - 26);
      ctx.lineTo(x, H - (major ? 52 : 40));
      ctx.stroke();
      if (major) {
        ctx.fillStyle = bearing === 0 ? '#ff6b4a' : '#fff7ea';
        ctx.font = '800 30px "Avenir Next","Segoe UI",sans-serif';
        ctx.fillText(POINTS[bearing / 45], x, 38);
      } else if (bearing % 30 === 0) {
        ctx.fillStyle = 'rgba(243,217,184,.85)';
        ctx.font = '600 19px "Avenir Next","Segoe UI",sans-serif';
        ctx.fillText(String(bearing / 10).padStart(2, '0'), x, 34);
      }
    }
    if (targetBearing !== null) {
      let rel = ((targetBearing - heading + 540) % 360) - 180;
      rel = clamp(rel, -68, 68);
      const x = W / 2 + rel * pxPerDeg;
      ctx.fillStyle = '#39d6c0';
      ctx.beginPath();
      ctx.moveTo(x, H - 8); ctx.lineTo(x - 11, H - 26); ctx.lineTo(x + 11, H - 26);
      ctx.closePath(); ctx.fill();
    }
    // Centre caret.
    ctx.fillStyle = '#ffb35c';
    ctx.beginPath();
    ctx.moveTo(W / 2, 46); ctx.lineTo(W / 2 - 12, 66); ctx.lineTo(W / 2 + 12, 66);
    ctx.closePath(); ctx.fill();
  }

  update(plane, sortie, targetScreen, targetBearing) {
    const leg = sortie.current;
    if (this.el.title.textContent !== leg.title) {
      this.el.kicker.textContent = leg.kicker;
      this.el.title.textContent = leg.title;
      this.el.text.textContent = leg.text;
    }
    const target = sortie.target();
    if (target) {
      const d = Math.hypot(plane.pos[0] - target.x, plane.pos[2] - target.z);
      this.el.dist.textContent = d > 950 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
    }
    const windKt = Math.hypot(plane.wind[0], plane.wind[2]) * 1.944;
    const windFrom = Math.round(((Math.atan2(-plane.wind[0], plane.wind[2]) * 180 / Math.PI) + 360) % 360);
    this.el.wind.textContent = `${String(windFrom).padStart(3, '0')}°/${Math.round(windKt)}kt`;

    const pips = sortie.progressPips();
    const pipKey = `${pips.total}:${pips.done}`;
    if (this.pipKey !== pipKey) {
      this.pipKey = pipKey;
      this.el.pips.innerHTML = Array.from({ length: pips.total }, (_, i) =>
        `<i class="${i < pips.done ? 'done' : i === pips.done ? 'now' : ''}"></i>`).join('');
    }

    this.el.score.textContent = sortie.score.toLocaleString('en-US');
    const t = Math.floor(sortie.time);
    this.el.clock.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')} · BEST ${Math.max(this.best, sortie.score).toLocaleString('en-US')}`;

    const kt = Math.round(plane.knots);
    this.el.speed.textContent = kt;
    this.el.speed.style.color = plane.stall ? '#ff4d5e' : '';
    this.el.speedSub.textContent = plane.flaps > 0.5 ? 'stall 44 · flaps' : 'stall 54';
    this.el.alt.textContent = Math.round(plane.feet).toLocaleString('en-US');
    const vsFpm = Math.round(plane.vs * 196.85 / 10) * 10;
    this.el.vs.textContent = `VS ${vsFpm >= 0 ? '+' : ''}${vsFpm.toLocaleString('en-US')}`;
    const hdg = Math.round(headingOf(plane.yaw)) % 360;
    this.el.hdg.textContent = String(hdg === 0 ? 360 : hdg).padStart(3, '0');
    this.el.hdgSub.textContent = POINTS[Math.round(hdg / 45) % 8];

    this.el.thr.style.width = `${plane.throttle * 100}%`;
    this.el.thrV.textContent = `${Math.round(plane.throttle * 100)}%`;
    this.el.fuel.style.width = `${plane.fuel * 100}%`;
    this.el.fuelV.textContent = `${Math.round(plane.fuel * 100)}%`;
    const hull = 1 - plane.damage;
    this.el.dmg.style.width = `${hull * 100}%`;
    this.el.dmgV.textContent = `${Math.round(hull * 100)}%`;
    this.el.gear.textContent = `${plane.gear > 0.85 ? 'DOWN' : plane.gear < 0.15 ? 'UP' : '···'} · ${plane.flaps > 0.5 ? 'DOWN' : 'UP'}`;

    this.drawCompass(headingOf(plane.yaw), targetBearing);
    this.setNeedle(this.needles.speed, 430, kt / 180);
    this.setNeedle(this.needles.alt, 640, (plane.feet % 1000) / 1000);
    this.setNeedle(this.needles.hdg, 850, hdg / 360);

    // Target marker projected to screen.
    if (targetScreen && targetScreen.visible) {
      this.el.target.style.display = 'block';
      this.el.target.style.left = `${targetScreen.x}px`;
      this.el.target.style.top = `${targetScreen.y}px`;
      const d = targetScreen.dist;
      this.el.targetDist.textContent = `${target.label} · ${d > 950 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`}`;
    } else {
      this.el.target.style.display = 'none';
    }

    // Warnings, in priority order.
    let warn = '';
    if (plane.stall) warn = '⚠ STALL — NOSE DOWN';
    else if (!plane.onGround && plane.agl < 55 && plane.vs < -7) warn = '⚠ SINK RATE';
    else if (!plane.onGround && plane.gear < 0.5 && plane.agl < 160 && sortie.current.id === 'land') warn = '⚠ GEAR UP';
    else if (plane.fuel < 0.12 && plane.fuel > 0) warn = '⚠ LOW FUEL';
    else if (plane.fuel <= 0) warn = '⚠ ENGINE OUT — GLIDE HOME';
    else if (plane.damage > 0.65) warn = '⚠ AIRFRAME CRITICAL';
    this.el.warn.textContent = warn;
    this.el.warn.style.display = warn ? 'block' : 'none';

    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.el.toast.style.opacity = 0;
      this.toastUntil = 0;
    }
  }

  saveBest(score) {
    if (score > this.best) {
      this.best = score;
      try { localStorage.setItem('emberline-best', String(score)); } catch { /* private mode */ }
    }
  }
}
