import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataJourney, type Fresh } from '../src/web/journey.ts';
import { REPO_URL } from '../src/web/html.ts';
import { localMs } from '../src/time.ts';

const NOW = localMs('2026-12-02', '14:20');
const MIN = 60_000;
const FRESH: Fresh = { grid: NOW - 3 * MIN, dispatch: NOW - MIN, aemo: NOW - 12 * MIN, weather: NOW - 40 * MIN, facilities: NOW - 5 * 60 * MIN };

// The dot line for one source, by its data-source attribute.
const dot = (html: string, source: string) => {
  const m = new RegExp(`<span class="live-dot live-dot-(\\w+)" data-source="${source}">([^<]*)</span>`).exec(html);
  assert.ok(m, `no dot for ${source}`);
  return { state: m[1], text: m[2] };
};

test('five steps, the second open', () => {
  const html = dataJourney(FRESH, NOW);
  const steps = [...html.matchAll(/<details([^>]*)>/g)].map((m) => m[1]);
  assert.equal(steps.length, 5);
  assert.deepEqual(steps.map((a) => a.includes(' open')), [false, true, false, false, false]);
  for (const t of ['The grid', 'Open data', 'A Raspberry Pi', 'The maths', 'This page']) assert.match(html, new RegExp(`<summary[^]*?${t}`));
  assert.match(html, /<h2[^>]*>How we get this data<\/h2>/);
});

test('fresh source shows minutes ago', () => {
  const html = dataJourney(FRESH, NOW);
  assert.deepEqual(dot(html, 'grid'), { state: 'ok', text: 'fetched 3 minutes ago' });
  assert.deepEqual(dot(html, 'dispatch'), { state: 'ok', text: 'fetched 1 minute ago' });
  assert.deepEqual(dot(html, 'weather'), { state: 'ok', text: 'fetched 40 minutes ago' });
  assert.deepEqual(dot(html, 'facilities'), { state: 'ok', text: 'fetched 5 hours ago' });
  assert.deepEqual(dot(dataJourney({ ...FRESH, grid: NOW - 20_000 }, NOW), 'grid'), { state: 'ok', text: 'fetched just now' });
});

test('late source shows the time in amber', () => {
  // AEMO's forecast is due every 30 minutes, so 61 minutes is more than twice its schedule.
  const html = dataJourney({ ...FRESH, aemo: localMs('2026-12-02', '13:19') }, NOW);
  assert.deepEqual(dot(html, 'aemo'), { state: 'late', text: 'last fetched at 1:19 pm' });
  // Grid every 10 minutes: 20 minutes is still on time, 21 is late.
  assert.equal(dot(dataJourney({ ...FRESH, grid: NOW - 20 * MIN }, NOW), 'grid').state, 'ok');
  assert.equal(dot(dataJourney({ ...FRESH, grid: NOW - 21 * MIN }, NOW), 'grid').state, 'late');
  // A day or more old also says which day.
  assert.match(dot(dataJourney({ ...FRESH, weather: NOW - 26 * 60 * MIN }, NOW), 'weather').text, /^last fetched at 12:20 pm, 1 Dec$/);
});

test('never-run source says not yet', () => {
  const html = dataJourney({ ...FRESH, weather: null }, NOW);
  assert.deepEqual(dot(html, 'weather'), { state: 'none', text: 'not yet' });
  const empty = dataJourney({ grid: null, dispatch: null, aemo: null, weather: null, facilities: null }, NOW);
  assert.deepEqual(dot(empty, 'pi'), { state: 'none', text: 'not yet' });
});

test('the Pi step shows the newest successful collection', () => {
  const html = dataJourney(FRESH, NOW);
  assert.deepEqual(dot(html, 'pi'), { state: 'ok', text: 'online, last collected 1 minute ago' });
  assert.match(html, /<summary>[^]*?A Raspberry Pi[^]*?<span class="live-dot live-dot-ok">online<\/span>[^]*?<\/summary>/);
});

test('copy has no unexplained jargon', () => {
  const text = dataJourney(FRESH, NOW)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\([^)]*\)/g, ' '); // a term in parentheses after its plain words is fine
  for (const word of [/\bMW\b/, /curtailment/i, /interconnector/i, /dispatch/i, /\bRRP\b/, /\bDUID\b/, /\bNEM\b/]) {
    assert.doesNotMatch(text, word, `bare ${word}`);
  }
  // Every acronym is spelled out at least once.
  assert.match(text, /Australian Energy Market Operator/);
});

test('credits every source, the map outline and the average-home figure, and links the code', () => {
  const html = dataJourney(FRESH, NOW);
  for (const s of ['Open Electricity', 'CC BY-NC 4.0', 'AEMO', 'Open-Meteo', 'Natural Earth', 'about 5,600 to 5,700 kWh a year', 'in line with the', 'Australian Energy Regulator', 'about 315 requests a day, against a limit of 500']) assert.ok(html.includes(s), s);
  assert.ok(html.includes(`href="${REPO_URL}"`));
  assert.match(html, /MIT/);
  assert.match(html, /What this can(’|')t tell you/);
});

test('nothing personal: the Pi is only "a Canberra home"', () => {
  const html = dataJourney(FRESH, NOW);
  assert.match(html, /a Canberra home/);
  assert.doesNotMatch(html, /Mohammad|SolaX|solax|BYD/);
});
