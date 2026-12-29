// Real recordings, a crowd that never seems to loop, wind, and beeps for the box men.
import { loadBytes } from './data.js';
import { clamp } from './math.js';

const RECORDINGS = [
  's_bed', // the crowd, always there in the background
  's_roar',
  's_ooh',
  's_rise', // the crowd before a kick
  's_kick0',
  's_kick1',
  's_kick2',
  's_net',
  's_post',
  's_thud',
  's_glove',
  's_whistle',
  's_clunk', // a floodlight coming on
  's_unlock',
  's_step',
];

export class Sound {
  constructor(on) {
    this.on = on;
    this.recordings = {};
    this.wanted = { crowd: 0, wind: 0 }; // asked for before there was any sound
  }

  // Browsers only allow sound after a click, a tap or a key press, so this is called from there.
  start() {
    if (!this.ctx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.connect();
      this.load();
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  // crowd ─┐
  // wind ──┼─ master ─ compressor ─ speakers
  // rest ──┘
  connect() {
    const { ctx } = this;
    const volume = (value, to) => {
      const node = ctx.createGain();
      node.gain.value = value;
      node.connect(to);
      return node;
    };
    const compressor = ctx.createDynamicsCompressor(); // keeps loud moments from crackling
    compressor.threshold.value = -9;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.18;
    compressor.connect(ctx.destination);
    this.master = volume(this.on ? 1 : 0, compressor);
    this.crowd = volume(0, this.master);
    this.wind = volume(0, this.master);
    this.blowWind();
  }

  // Wind is noise without its high notes: four seconds of it, with the end faded into the beginning.
  blowWind() {
    const { ctx } = this;
    const length = ctx.sampleRate * 4;
    const fade = 4000;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let value = 0;
    for (let i = 0; i < length; i++) {
      value += 0.02 * (Math.random() * 2 - 1 - value);
      data[i] = value * 6;
    }
    for (let i = 0; i < fade; i++) data[i] = (data[i] * i) / fade + data[length - fade + i] * (1 - i / fade);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopEnd = 4 - fade / ctx.sampleRate;
    source.connect(this.lowpass(420, this.wind));
    source.start();
  }

  lowpass(frequency, to) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = frequency;
    filter.connect(to);
    return filter;
  }

  async load() {
    await Promise.all(
      RECORDINGS.map(async name => {
        try {
          const { buffer, byteOffset, byteLength } = await loadBytes(name + '.mp3');
          const file = buffer.slice(byteOffset, byteOffset + byteLength);
          this.recordings[name] = await new Promise((done, failed) => {
            this.ctx.decodeAudioData(file, done, failed)?.catch?.(failed); // old Safari knows only callbacks
          });
          if (name === 's_bed') this.loopCrowd();
        } catch {} // the game goes on without this sound
      }),
    );
    this.level(this.wanted.crowd, this.wanted.wind);
  }

  // Plays the crowd over and over, each round fading into the next, so there is no seam
  loopCrowd() {
    const { ctx } = this;
    const recording = this.recordings.s_bed;
    const fade = 1.2;
    const length = recording.duration - 0.1;
    let at = ctx.currentTime + 0.05;
    const round = () => {
      const source = ctx.createBufferSource();
      const { gain } = connectGain(ctx, source, this.crowd);
      source.buffer = recording;
      gain.setValueAtTime(0, at);
      gain.linearRampToValueAtTime(1, at + fade);
      gain.setValueAtTime(1, at + length - fade);
      gain.linearRampToValueAtTime(0, at + length);
      source.start(at, 0.05, length);
      at += length - fade;
      setTimeout(round, Math.max(200, (at - ctx.currentTime - 1) * 1000));
    };
    round();
  }

  // How loud crowd and wind should be, 0 to 1. They get there slowly.
  level(crowd, wind = this.wanted.wind) {
    this.wanted = { crowd, wind };
    if (!this.ctx) return;
    this.crowd.gain.setTargetAtTime(crowd, this.ctx.currentTime, 0.5);
    this.wind.gain.setTargetAtTime(wind, this.ctx.currentTime, 0.5);
  }

  mute(muted) {
    this.on = !muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.04);
  }

  // For when the page is in the background
  pause(paused) {
    if (!this.ctx) return;
    if (paused) this.ctx.suspend();
    else this.ctx.resume();
  }

  // pan: -1 is left, 1 is right. Returns something you can stop(), or null.
  play(name, volume = 1, { rate = 1, pan = 0, delay = 0, lowpass = 0 } = {}) {
    const { ctx } = this;
    const recording = this.recordings[name];
    if (!ctx || !recording || !this.on) return null;
    let to = this.master;
    if (pan && ctx.createStereoPanner) {
      to = ctx.createStereoPanner();
      to.pan.value = clamp(pan, -1, 1);
      to.connect(this.master);
    }
    const source = ctx.createBufferSource();
    const { gain } = connectGain(ctx, source, lowpass ? this.lowpass(lowpass, to) : to);
    gain.value = volume;
    source.buffer = recording;
    source.playbackRate.value = rate;
    source.start(ctx.currentTime + delay);
    return {
      stop(seconds = 0.3) {
        gain.setTargetAtTime(0, ctx.currentTime, seconds / 3);
        source.stop(ctx.currentTime + seconds * 2);
      },
    };
  }

  // A beep that slides from one note to another, for the version that only asked for "make it realistic"
  tone(from, to, seconds, volume = 0.12, type = 'square', delay = 0) {
    const { ctx } = this;
    if (!ctx || !this.on) return;
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + seconds);
    const { gain } = connectGain(ctx, oscillator, this.master);
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(volume, start + 0.004);
    gain.setValueAtTime(volume, start + seconds * 0.7);
    gain.exponentialRampToValueAtTime(0.0008, start + seconds);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.02);
  }

  // Buttons
  tick(frequency = 1900) {
    this.tone(frequency, frequency * 0.8, 0.035, 0.05, 'sine');
  }
}

function connectGain(ctx, source, to) {
  const node = ctx.createGain();
  source.connect(node);
  node.connect(to);
  return node;
}
