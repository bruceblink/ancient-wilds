(function (root) {
  'use strict';

  const NOTES = {
    attack: [370, 170, .10], dodge: [300, 620, .12], hit: [420, 220, .12],
    cuff: [560, 320, .16], break: [720, 170, .32], hurt: [170, 90, .20],
    gate: [330, 660, .35], phase: [220, 440, .35], win: [440, 880, .45],
    lose: [230, 95, .4],
  };

  // Audio is created only after the player enables sound.
  class GameAudio {
    constructor() {
      this.context = null;
      this.enabled = false;
    }

    async toggle() {
      if (this.enabled) {
        this.enabled = false;
        return false;
      }
      const AudioContext = root.AudioContext || root.webkitAudioContext;
      if (!AudioContext) return false;
      try {
        if (!this.context) this.context = new AudioContext();
        await this.context.resume();
        this.enabled = this.context.state === 'running';
      } catch (_) {
        this.enabled = false;
      }
      return this.enabled;
    }

    play(events) {
      if (!this.enabled) return;
      for (const event of events) {
        const note = NOTES[event.type];
        if (!note) continue;
        const [start, end, length] = note;
        const now = this.context.currentTime;
        const oscillator = this.context.createOscillator();
        const gain = this.context.createGain();
        oscillator.type = event.type === 'hurt' ? 'triangle' : 'sine';
        oscillator.frequency.setValueAtTime(start, now);
        oscillator.frequency.exponentialRampToValueAtTime(end, now + length);
        gain.gain.setValueAtTime(.0001, now);
        gain.gain.exponentialRampToValueAtTime(.055, now + .012);
        gain.gain.exponentialRampToValueAtTime(.0001, now + length);
        oscillator.connect(gain);
        gain.connect(this.context.destination);
        oscillator.start(now);
        oscillator.stop(now + length + .01);
        oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      }
    }
  }

  root.AWAudio = { GameAudio };
})(globalThis);
