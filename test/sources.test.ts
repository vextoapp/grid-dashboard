import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseOeData, parseOeMarket, parseOeRooftop, parseOeFacilities } from '../src/sources/openelectricity.ts';
import { parseNemwebIndex, parsePredispatch } from '../src/sources/aemo.ts';
import { parseOpenMeteo, mergeWeather } from '../src/sources/openmeteo.ts';
import { parseSolax } from '../src/sources/solax.ts';

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const json = (name: string) => JSON.parse(fx(name).toString());
const T0 = Date.parse('2026-12-02T17:00:00+10:00');

test('parseOeData: mix per timestamp without charging or pumps, emissions summed', () => {
  const m = parseOeData(json('oe-data.json'));
  assert.equal(m.size, 3);
  const r = m.get(T0)!;
  assert.equal(r.mix.coal, 5487.1324);
  assert.equal(r.mix.battery, 401.2075);
  assert.ok(!('battery_charging' in r.mix) && !('battery_discharging' in r.mix) && !('pumps' in r.mix));
  assert.ok(Math.abs(r.emissionsT! - (402.5016 + 2.6678 + 0.0392)) < 1e-6);
});

test('parseOeMarket: price and demand per timestamp', () => {
  const m = parseOeMarket(json('oe-market.json'));
  assert.equal(m.size, 3);
  assert.equal(m.get(T0)!.price, 156.56);
  assert.equal(typeof m.get(T0)!.demand, 'number');
});

test('parseOeData with fueltech grouping rebuilds the same groups', () => {
  const m = parseOeData(json('oe-data-fueltech.json'));
  assert.equal(m.size, 3);
  const T = Date.parse('2026-12-07T11:00:00+10:00');
  const r = m.get(T)!;
  const GROUPS = ['coal', 'gas', 'solar', 'wind', 'hydro', 'bioenergy', 'distillate', 'battery'];
  assert.ok(Object.keys(r.mix).every((k) => GROUPS.includes(k)), Object.keys(r.mix).join());
  assert.equal(r.rooftopMw, 4256.225);
  assert.ok(Math.abs(r.mix.solar - (3378.164 + 4256.225)) < 1e-6);
  assert.ok(Math.abs(r.mix.gas - 81.0291) < 1e-6);
  assert.equal(r.mix.coal, 3840.2146);
  // charging interval: net battery is negative
  assert.ok(Math.abs(r.mix.battery - (0 - 1144.0459)) < 1e-6);
  assert.ok(!('pumps' in r.mix) && !('battery_charging' in r.mix));
});

test('parseOeData: emissions count only the rows power counts as generation, in both groupings', () => {
  const at = '2026-12-07T11:00:00+10:00';
  const row = (metric: string, columns: Record<string, string>, v: number) => ({ metric, results: [{ columns, data: [[at, v]] }] });
  const tech = parseOeData({ data: [
    row('emissions', { fueltech: 'coal_black' }, 280),
    row('emissions', { fueltech: 'battery' }, 7),
    row('emissions', { fueltech: 'battery_charging' }, 5),
    row('emissions', { fueltech: 'battery_discharging' }, 3),
    row('emissions', { fueltech: 'pumps' }, 2),
  ] }).get(Date.parse(at))!;
  assert.equal(tech.emissionsT, 283, 'coal and discharging; not the net battery row, charging or pumps');
  const group = parseOeData({ data: [
    row('emissions', { fueltech_group: 'coal' }, 280),
    row('emissions', { fueltech_group: 'battery' }, 7),
    row('emissions', { fueltech_group: 'battery_charging' }, 5),
    row('emissions', { fueltech_group: 'pumps' }, 2),
  ] }).get(Date.parse(at))!;
  assert.equal(group.emissionsT, 287, 'coal and the net battery group; not charging or pumps');
});

test('parseOeMarket reads curtailment', () => {
  const m = parseOeMarket(json('oe-market-curtail.json'));
  const r = m.get(Date.parse('2026-12-07T11:00:00+10:00'))!;
  assert.equal(r.curtailSolarMw, 1239.2234);
  assert.equal(r.curtailWindMw, 0);
  assert.equal(r.price, 83.43);
  assert.equal(parseOeMarket(json('oe-market.json')).get(T0)!.curtailSolarMw, null);
});

test('parseOeRooftop: 30-minute values keyed by period end', () => {
  const r = parseOeRooftop(json('oe-rooftop.json'));
  assert.equal(r.length, 4);
  assert.equal(r[0].slotEnd, Date.parse('2026-12-03T10:30:00+10:00'));
  assert.equal(r[0].mw, 5463.553);
});

test('parseNemwebIndex lists zip links, oldest first', () => {
  const links = parseNemwebIndex(fx('nemweb-index.html').toString(), 'https://nemweb.com.au/Reports/Current/PredispatchIS_Reports/');
  assert.equal(links.length, 3);
  assert.match(links[2], /PUBLIC_PREDISPATCHIS_202612021800_20261202173215\.zip$/);
});

test('parseNemwebIndex keeps only https links on nemweb.com.au', () => {
  const html = [
    '<a href="/Reports/Current/X/PUBLIC_A_1.zip">a</a>',
    '<a href="PUBLIC_B_2.zip">b</a>',
    '<a href="https://nemweb.com.au/Reports/Current/X/PUBLIC_C_3.zip">c</a>',
    '<a href="http://nemweb.com.au/Reports/Current/X/PUBLIC_D_4.zip">d</a>',
    '<a href="https://attacker.example/PUBLIC_E_5.zip">e</a>',
    '<a href="//attacker.example/PUBLIC_F_6.zip">f</a>',
    '<a href="https://nemweb.com.au.attacker.example/PUBLIC_G_7.zip">g</a>',
    '<a href="http://10.0.0.1/PUBLIC_H_8.zip">h</a>',
  ].join('');
  assert.deepEqual(parseNemwebIndex(html, 'https://nemweb.com.au/Reports/Current/X/'), [
    'https://nemweb.com.au/Reports/Current/X/PUBLIC_A_1.zip',
    'https://nemweb.com.au/Reports/Current/X/PUBLIC_B_2.zip',
    'https://nemweb.com.au/Reports/Current/X/PUBLIC_C_3.zip',
  ]);
});

test('Open Electricity names that match Object.prototype keys count as other', () => {
  const at = '2026-12-07T11:00:00+10:00';
  const r = parseOeData({ data: [{ metric: 'power', results: [{ columns: { fueltech: 'constructor' }, data: [[at, 40]] }] }] }).get(Date.parse(at))!;
  assert.deepEqual(r.mix, { other: 40 });
  const f = parseOeFacilities({ data: [{ code: 'PROTO', name: 'Proto', location: { lat: -33, lng: 151 }, units: [{ code: 'P1', fueltech_id: 'toString', status_id: 'operating', dispatch_type: 'GENERATOR', capacity_registered: 10 }] }] });
  assert.equal(f[0]?.fuel, 'other');
});

test('parsePredispatch joins prices and solution on period end, NSW1 only', () => {
  const rows = parsePredispatch(fx('predispatch-mini.csv'));
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.slotEnd), [0, 1, 2].map((i) => Date.UTC(2026, 11, 2, 8, 0) + i * 1_800_000));
  assert.equal(rows[0].price, 124.7);
  assert.equal(rows[0].demand, 10475.18);
  assert.ok(Number.isFinite(rows[0].solarMw) && Number.isFinite(rows[0].windMw));
});

test('parseOpenMeteo returns ms timestamps and irradiance', () => {
  const r = parseOpenMeteo(json('openmeteo.json'));
  assert.equal(r.length, 6);
  assert.deepEqual(r[0], { ts: 1796194800_000, gti: 405.7, temp: null });
});

test('parseOpenMeteo reads temperature when present', () => {
  const r = parseOpenMeteo({ hourly: { time: [100, 200], global_tilted_irradiance: [10, 20], temperature_2m: [31.5, null] } });
  assert.deepEqual(r, [{ ts: 100_000, gti: 10, temp: 31.5 }, { ts: 200_000, gti: 20, temp: null }]);
});

test('merges Sydney temperature by hour', () => {
  const cbr = [{ ts: 100_000, gti: 10, temp: 20 }, { ts: 200_000, gti: 20, temp: 21 }];
  const syd = { hourly: { time: [200, 300], temperature_2m: [29, 30] } };
  assert.deepEqual(mergeWeather(cbr, syd), [
    { ts: 100_000, gti: 10, tempCbr: 20, tempSyd: null },
    { ts: 200_000, gti: 20, tempCbr: 21, tempSyd: 29 },
  ]);
  assert.equal(mergeWeather(cbr, null)[1].tempSyd, null);
});

test('parseSolax reads power in W and energy in kWh; failure is null', () => {
  const s = parseSolax(json('solax.json'))!;
  assert.equal(s.pvW, 3200);
  assert.equal(s.feedinW, 1800);
  assert.equal(s.consumeTotal, 9050.7);
  assert.equal(s.ts, Date.UTC(2026, 11, 2, 2, 5)); // 13:05 AEDT
  assert.equal(parseSolax({ success: false, code: 103 }), null);
});

test('parsePredispatch skips rows with an empty price', () => {
  const csv = fx('predispatch-mini.csv').toString('latin1').replace(/(D,PREDISPATCH,REGION_PRICES,2,2026120228,1,NSW1,01,0,)124\.7,/, '$1,');
  const rows = parsePredispatch(Buffer.from(csv, 'latin1'));
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.price !== 0));
});

test('parsePredispatchZip streams the zip to the same rows', async () => {
  const { parsePredispatchZip } = await import('../src/sources/aemo.ts');
  assert.deepEqual(await parsePredispatchZip(fx('predispatch-mini.zip')), parsePredispatch(fx('predispatch-mini.csv')));
});

test('parseOeFacilities maps units to a facility with location and capacity', () => {
  const f = parseOeFacilities(json('oe-facilities.json'));
  const by = Object.fromEntries(f.map((x) => [x.code, x]));
  assert.deepEqual(by.BAYSWATER, { code: 'BAYSWATER', name: 'Bayswater', fuel: 'coal', lat: -32.3361, lng: 150.9489, capacityMw: 2640, duids: ['BW01', 'BW02', 'BW03', 'BW04'] });
  assert.equal(by.TALLAWARRA.fuel, 'gas');
  assert.equal(by.SAPPHIRE.fuel, 'wind');
  assert.equal(by.NYNGAN.fuel, 'solar');
  assert.equal(by.WALLGROVE.fuel, 'battery');
  assert.equal(by.TUMUT3.fuel, 'hydro'); // pumped hydro counts as hydro
});

test('parseOeFacilities: capacity is what a station can send to the grid; a battery counts once (real OE response)', () => {
  const by = Object.fromEntries(parseOeFacilities(json('oe-facilities-real.json')).map((x) => [x.code, x]));
  // Each battery is listed three times (battery, discharging, charging); the live AEMO reading is on the bidirectional unit.
  assert.equal(by.WTAHB.capacityMw, 850);
  assert.deepEqual(by.WTAHB.duids, ['WTAHB1']);
  assert.equal(by.WTAHB.fuel, 'battery');
  assert.equal(by.CULCSF.capacityMw, 350); // registered 466, grid limit 350
  assert.equal(by.ERARING.capacityMw, 2880); // registered 720 per unit is below the 750 maximum
});

test('parseOeFacilities skips facilities without a location', () => {
  assert.ok(!parseOeFacilities(json('oe-facilities.json')).some((x) => x.code === 'NOLOC'));
});

test('parseOeFacilities skips a facility without a numeric location and a repeated code', () => {
  const f = parseOeFacilities(json('oe-facilities.json'));
  assert.ok(!f.some((x) => x.code === 'NULLLAT'));
  const bw = f.filter((x) => x.code === 'BAYSWATER');
  assert.equal(bw.length, 1);
  assert.equal(bw[0].name, 'Bayswater'); // the first one wins
});

test('parseOeFacilities ignores retired units and facilities with none operating', () => {
  const f = parseOeFacilities(json('oe-facilities.json'));
  const bw = f.find((x) => x.code === 'BAYSWATER')!;
  assert.equal(bw.capacityMw, 2640);
  assert.ok(!bw.duids.includes('BW05'));
  assert.ok(!f.some((x) => x.code === 'OLDGAS'));
});

test('parseOeFacilities leaves pumps out of pumped hydro', () => {
  const t = parseOeFacilities(json('oe-facilities.json')).find((x) => x.code === 'TUMUT3')!;
  assert.deepEqual([t.capacityMw, t.duids, t.fuel], [1500, ['TUMUT3'], 'hydro']);
});

test('parseOeFacilities counts a battery once, not charging and discharging', () => {
  const b = parseOeFacilities(json('oe-facilities.json')).find((x) => x.code === 'WALLGROVE')!;
  assert.deepEqual([b.capacityMw, b.duids, b.fuel], [50, ['WALGRV1'], 'battery']);
});
