// The Pi's onboard green LED shows the verdict for Mohammad's plan: steady = good time, blinking = okay, off = wait.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Verdict } from './engine/types.ts';

export function ledState(v: Verdict): { trigger: 'none' | 'timer'; brightness: 0 | 1 } {
  if (v === 'good') return { trigger: 'none', brightness: 1 };
  if (v === 'okay') return { trigger: 'timer', brightness: 1 };
  return { trigger: 'none', brightness: 0 };
}

// Returns false when there's no LED (e.g. on a Mac). deploy/grid-led.conf lets the pi user write these files.
export function setLed(v: Verdict, base = '/sys/class/leds/ACT'): boolean {
  if (!existsSync(join(base, 'trigger'))) return false;
  const s = ledState(v);
  writeFileSync(join(base, 'trigger'), s.trigger);
  writeFileSync(join(base, 'brightness'), String(s.brightness));
  return true;
}
