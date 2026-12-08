// audio.js — all sounds synthesized with WebAudio. No audio files, no network.
// The context is created only on a real user gesture (key/click), so staged
// screenshot states never touch audio and never throw.

export class SoundSynth {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      } catch (e) {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  get ready() {
    return !!this.ctx && !this.muted && this.ctx.state === 'running';
  }

  // Kick thump: sine dropping 160 -> 45 Hz. power 0..1 scales the gain.
  kick(power) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    gain.gain.setValueAtTime(0.25 + 0.65 * Math.min(1, power), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  // Whistle: square 2250 Hz with a fast tremolo, one blast per call count.
  whistle(blasts) {
    if (!this.ready) return;
    const n = blasts || 1;
    for (let i = 0; i < n; i++) {
      const t = this.ctx.currentTime + i * 0.28;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const trem = this.ctx.createOscillator();
      const tremGain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(2250, t);
      trem.type = 'sine';
      trem.frequency.setValueAtTime(28, t);
      tremGain.gain.setValueAtTime(0.05, t);
      trem.connect(tremGain);
      tremGain.connect(gain.gain);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.02);
      gain.gain.setValueAtTime(0.12, t + 0.18);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
      trem.start(t);
      trem.stop(t + 0.26);
    }
  }

  // Crowd cheer: shaped white noise swell through a bandpass filter.
  cheer() {
    if (!this.ready) return;
    const dur = 1.8;
    const t = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(900, t);
    filt.Q.setValueAtTime(0.7, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt);
    filt.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(t);
  }

  // UI blip: short square 700 Hz.
  blip() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(700, t);
    gain.gain.setValueAtTime(0.1, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.08);
  }
}
