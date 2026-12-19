// Procedural audio: engine putter, slipstream wind, ring chimes, touchdown
// thumps and a soft dusk pad. Everything is synthesised — no audio files.

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, rate follows throttle.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start(); this.engineOsc2.start();

    // Wind: filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    const wind = ctx.createBufferSource();
    wind.buffer = buf; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();

    // Dusk pad: two slow detuned triangles on a warm chord.
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.035;
    this.padGain.connect(this.master);
    for (const freq of [196, 246.9, 293.7]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = 0.33;
      o.connect(g).connect(this.padGain);
      o.start();
    }
  }

  update(throttle, speed, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 38 + throttle * 95 + speed * 0.35;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(320 + throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.11 : 0, t, 0.15);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.16, speed * 0.0019) : 0, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(450 + speed * 9, t, 0.2);
  }

  tone(freq, dur, type = 'sine', gain = 0.16, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  chime(step = 0) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const f = scale[Math.min(step, scale.length - 1)];
    this.tone(f, 0.7, 'sine', 0.18);
    this.tone(f * 2, 0.45, 'sine', 0.06);
  }
  beacon() { this.tone(392, 0.5, 'triangle', 0.16); this.tone(587.33, 0.65, 'triangle', 0.16, 0.14); }
  dropWhistle() { this.tone(1400, 0.9, 'sine', 0.05, 0, 620); }
  thump(hard = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = hard ? 260 : 160;
    const g = ctx.createGain();
    g.gain.setValueAtTime(hard ? 0.5 : 0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (hard ? 0.7 : 0.35));
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.8);
    this.tone(hard ? 58 : 74, 0.4, 'sine', 0.3, 0, 40);
  }
  stallHorn(on) {
    if (!this.ctx) return;
    if (on && !this.horn) {
      this.horn = this.ctx.createOscillator();
      this.horn.type = 'square';
      this.horn.frequency.value = 880;
      this.hornGain = this.ctx.createGain();
      this.hornGain.gain.value = 0.035;
      this.horn.connect(this.hornGain).connect(this.master);
      this.horn.start();
    } else if (!on && this.horn) {
      this.horn.stop(); this.horn = null;
    }
  }
  fanfare() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.85, 'triangle', 0.17, i * 0.16));
  }
}
