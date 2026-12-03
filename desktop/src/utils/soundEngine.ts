import type { BuiltinSoundPreset } from '@pingsync/shared';

class SoundEngine {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public playCustomAudio(dataUrl: string, volume = 0.8): void {
    try {
      const audio = new Audio(dataUrl);
      audio.volume = Math.max(0, Math.min(1, volume));
      void audio.play().catch(() => {
        // Ignore autoplay restriction errors until user interacts
      });
    } catch {
      // ignore
    }
  }

  public playBuiltin(preset: BuiltinSoundPreset = 'missing', volume = 0.8): void {
    const ctx = this.getContext();
    if (!ctx || volume <= 0.001) return;

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(Math.max(0, Math.min(1, volume)) * 0.45, now);
    master.connect(ctx.destination);

    const tone = (
      freqStart: number,
      freqEnd: number,
      startOffset: number,
      duration: number,
      type: OscillatorType = 'triangle',
      gainPeak = 1,
    ) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + startOffset);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(freqEnd, now + startOffset + duration);
      }
      g.gain.setValueAtTime(0.0001, now + startOffset);
      g.gain.linearRampToValueAtTime(gainPeak, now + startOffset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(g);
      g.connect(master);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    switch (preset) {
      case 'missing':
        // Classic LOL "?" rising inquisitive double chime
        tone(620, 880, 0, 0.14, 'triangle', 0.9);
        tone(880, 1260, 0.1, 0.24, 'sine', 1.0);
        break;

      case 'on_my_way':
        // Crisp cyan pulse
        tone(520, 780, 0, 0.12, 'sine', 0.85);
        tone(1040, 1040, 0.09, 0.2, 'triangle', 0.8);
        break;

      case 'danger':
        // Urgent crimson double alert
        tone(980, 720, 0, 0.12, 'sawtooth', 0.55);
        tone(980, 680, 0.14, 0.16, 'sawtooth', 0.65);
        break;

      case 'assist':
        // Emerald supportive triple bell
        tone(587, 587, 0, 0.12, 'sine', 0.8);
        tone(784, 784, 0.09, 0.12, 'sine', 0.85);
        tone(1174, 1174, 0.18, 0.22, 'triangle', 0.9);
        break;

      case 'vision':
        // Violet radar sweep
        tone(440, 1120, 0, 0.2, 'sine', 0.75);
        tone(1320, 990, 0.16, 0.18, 'triangle', 0.6);
        break;

      case 'celebrate':
        // Warm amber chord
        tone(523.25, 523.25, 0, 0.28, 'triangle', 0.7);
        tone(659.25, 659.25, 0.04, 0.28, 'triangle', 0.7);
        tone(783.99, 783.99, 0.08, 0.34, 'sine', 0.85);
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
