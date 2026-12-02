import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ledState, setLed } from '../src/led.ts';

test('good is steady on, okay blinks, poor and unknown are off', () => {
  assert.deepEqual(ledState('good'), { trigger: 'none', brightness: 1 });
  assert.deepEqual(ledState('okay'), { trigger: 'timer', brightness: 1 });
  assert.deepEqual(ledState('poor'), { trigger: 'none', brightness: 0 });
  assert.deepEqual(ledState('unknown'), { trigger: 'none', brightness: 0 });
});

test('setLed writes trigger then brightness; a missing LED is ignored', () => {
  const dir = mkdtempSync(join(tmpdir(), 'led-'));
  writeFileSync(join(dir, 'trigger'), 'mmc0');
  writeFileSync(join(dir, 'brightness'), '0');
  assert.equal(setLed('good', dir), true);
  assert.equal(readFileSync(join(dir, 'trigger'), 'utf8'), 'none');
  assert.equal(readFileSync(join(dir, 'brightness'), 'utf8'), '1');
  assert.equal(setLed('good', join(dir, 'missing')), false);
});
