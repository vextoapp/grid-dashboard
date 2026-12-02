import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nowJson } from '../src/web/api.ts';
import { renderEmbed } from '../src/web/page-embed.ts';
import { readerPlan } from '../src/engine/defaults.ts';

const view = {
  live: null, lastTs: null, verdict: 'unknown' as const, windows: [], slots: [], plan: readerPlan('flat-solar', 'evoenergy'),
  type: 'flat-solar' as const, distributor: 'evoenergy' as const, generatedAt: 0,
};

test('JSON carries the attribution and the plan type', () => {
  const j = nowJson(view) as { attribution: string; plan: string };
  assert.match(j.attribution, /CC BY-NC 4\.0/);
  assert.equal(j.plan, 'flat-solar');
});

test('embed links out to the full page in the top window', () => {
  const html = renderEmbed(view);
  assert.match(html, /href="https:\/\/grid\.wattsweekly\.com\/\?plan=flat-solar&amp;dist=evoenergy" target="_top"/);
  assert.match(html, /Open Electricity/);
});

test('embed link keeps the reader\'s own rates', () => {
  const html = renderEmbed({ ...view, custom: { rate: 28, fit: 6 } });
  assert.match(html, /plan=flat-solar&amp;dist=evoenergy&amp;rate=28&amp;fit=6/);
});
