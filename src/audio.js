(function (root) {
  'use strict';

  // Synthesized noise and short decays keep the effects local and inexpensive.
  class GameAudio {
    constructor() {
      this.context = null;
      this.noise = null;
      this.enabled = false;
    }

    async activate() {
      const AudioContext = root.AudioContext || root.webkitAudioContext;
      if (!AudioContext) return false;
      try {
        if (!this.context) {
          this.context = new AudioContext();
          this.noise = this.context.createBuffer(1, this.context.sampleRate / 2, this.context.sampleRate);
          const samples = this.noise.getChannelData(0);
          for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        }
        await this.context.resume();
        this.enabled = this.context.state === 'running';
      } catch (_) {
        this.enabled = false;
      }
      return this.enabled;
    }

    async toggle() {
      if (this.enabled) {
        this.enabled = false;
        return false;
      }
      return this.activate();
    }

    envelope(source, filter, duration, volume, delay = 0) {
      const ctx = this.context;
      const now = ctx.currentTime + delay;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + .008);
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
      if (filter) { source.connect(filter); filter.connect(gain); }
      else source.connect(gain);
      gain.connect(ctx.destination);
      source.start(now);
      source.stop(now + duration + .01);
      source.onended = () => {
        source.disconnect();
        if (filter) filter.disconnect();
        gain.disconnect();
      };
    }

    sweep(start, end, duration, volume, delay = 0) {
      const ctx = this.context;
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = .8;
      const now = ctx.currentTime + delay;
      filter.frequency.setValueAtTime(start, now);
      filter.frequency.exponentialRampToValueAtTime(end, now + duration);
      this.envelope(source, filter, duration, volume, delay);
    }

    tone(start, end, duration, volume, type = 'sine', delay = 0) {
      const ctx = this.context;
      const source = ctx.createOscillator();
      source.type = type;
      const now = ctx.currentTime + delay;
      source.frequency.setValueAtTime(start, now);
      source.frequency.exponentialRampToValueAtTime(end, now + duration);
      this.envelope(source, null, duration, volume, delay);
    }

    play(events) {
      if (!this.enabled) return;
      for (const event of events) {
        switch (event.type) {
          case 'attack': this.sweep(3200, 750, .14, .12); break;
          case 'dodge': this.sweep(900, 2400, .17, .09); break;
          case 'hit':
          case 'cuff':
            this.tone(155, 48, .13, .15);
            this.sweep(2400, 680, .10, .11);
            if (event.type === 'cuff' || event.kind === 'weak') this.tone(1050, 470, .12, .04, 'triangle');
            break;
          case 'break':
            this.tone(115, 38, .25, .20);
            this.sweep(3400, 700, .22, .16);
            this.sweep(2200, 520, .13, .08, .09);
            break;
          case 'hurt':
            this.tone(130, 42, .18, .14);
            this.sweep(950, 310, .12, .07);
            break;
          case 'gate':
          case 'heal':
            this.sweep(650, 1800, .23, .045);
            this.tone(440, 660, .22, .045, 'sine');
            break;
          case 'phase':
          case 'win':
            this.tone(330, 440, .24, .06, 'triangle');
            this.tone(440, 660, .28, .05, 'sine', .12);
            break;
          case 'lose': this.tone(180, 65, .30, .08, 'triangle'); break;
          default: break;
        }
      }
    }
  }

  root.AWAudio = { GameAudio };
})(globalThis);
