'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SeedLinkThreeComponentResearch } = require('./seedlink-three-component-research');

function makeRecords({ now = 2_000_000_000_000, rate = 100, onsetSeconds = 3, amplitude = 0.02, samples = 600 } = {}) {
  const random = (() => { let state = 5; return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x100000000 - 0.5; }; })();
  const timestamp = now - samples / rate * 1000;
  const traces = { E: [], N: [], Z: [] };
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const wave = t >= onsetSeconds ? amplitude * Math.sin(2 * Math.PI * 8 * (t - onsetSeconds)) : 0;
    traces.E.push(random() * 0.0002 + wave * 0.6);
    traces.N.push(random() * 0.0002 + wave * 0.7);
    traces.Z.push(random() * 0.0002 + wave);
  }
  return ['E', 'N', 'Z'].map(component => ({
    network: 'KO', station: 'MDUB', location: '--', channel: 'HH' + component,
    timestamp, sampleRate: rate, unit: 'm/s2',
    calibrated: true, responseCorrected: true, samples: traces[component]
  }));
}

test('live research buffer aligns calibrated E/N/Z and produces only an experimental onset candidate', () => {
  const picker = new SeedLinkThreeComponentResearch({ allowedStations: new Set(['KO.MDUB']) });
  const records = makeRecords();
  const e = picker.append(records[0], 2_000_000_000_000);
  const n = picker.append(records[1], 2_000_000_000_000);
  const z = picker.append(records[2], 2_000_000_000_000);
  assert.equal(e.aligned, false);
  assert.equal(n.aligned, false);
  assert.equal(z.aligned, true);
  assert.equal(z.result.accepted, true);
  assert.equal(z.result.phase, null);
  assert.equal(z.result.phaseConfirmed, false);
  assert.equal(z.result.warningEligible, false);
  const snapshot = picker.snapshot(2_000_000_000_000);
  assert.equal(snapshot.stationCount, 1);
  assert.equal(snapshot.freshThreeComponentStations, 1);
  assert.deepEqual(snapshot.stations[0].components.map(item => item.component).sort(), ['E', 'N', 'Z']);
});

test('rejects non-regional stations, non-acceleration units and delayed components', () => {
  const picker = new SeedLinkThreeComponentResearch({ allowedStations: new Set(['KO.MDUB']) });
  const [e] = makeRecords();
  assert.equal(picker.append({ ...e, station: 'OTHER' }, 2_000_000_000_000).accepted, false);
  assert.equal(picker.append({ ...e, unit: 'counts', calibrated: false }, 2_000_000_000_000).accepted, false);
  assert.equal(picker.append(e, 2_000_000_010_000).accepted, false);
  assert.equal(picker.snapshot(2_000_000_000_000).componentRecords, 0);
});

test('does not combine horizontal data from a different channel family or location', () => {
  const picker = new SeedLinkThreeComponentResearch({ allowedStations: new Set(['KO.MDUB']) });
  const records = makeRecords();
  picker.append(records[2], 2_000_000_000_000);
  picker.append({ ...records[0], channel: 'BH E'.replace(' ', '') }, 2_000_000_000_000);
  picker.append({ ...records[1], location: '10' }, 2_000_000_000_000);
  const snapshot = picker.snapshot(2_000_000_000_000);
  assert.equal(snapshot.freshThreeComponentStations, 0);
  assert.equal(snapshot.stations[0].componentsReady, false);
});

test('caps each component window and ignores fully duplicated packet overlap', () => {
  const picker = new SeedLinkThreeComponentResearch({ allowedStations: new Set(['KO.MDUB']) });
  const [e] = makeRecords({ samples: 700 });
  picker.append(e, 2_000_000_000_000);
  const duplicate = picker.append(e, 2_000_000_000_000);
  assert.equal(duplicate.duplicate, true);
  const snapshot = picker.snapshot(2_000_000_000_000);
  assert.equal(snapshot.componentRecords, 1);
  assert.equal(snapshot.stations[0].components[0].sampleCount, 500);
});


test('accepts 5–10 s samples for delayed research only and never marks them operationally fresh', () => {
  const now = 2_000_000_000_000;
  const picker = new SeedLinkThreeComponentResearch({
    allowedStations: new Set(['KO.MDUB']),
    maxAgeMs: 9999,
    operationalFreshMs: 5000
  });
  const records = makeRecords({ now: now - 7000 });
  picker.append(records[0], now);
  picker.append(records[1], now);
  const aligned = picker.append(records[2], now);
  assert.equal(aligned.aligned, true);
  assert.equal(aligned.result.accepted, true);
  assert.equal(aligned.result.warningEligible, false);
  assert.equal(aligned.result.operationalFresh, false);
  assert.equal(aligned.result.delayed, true);
  const snapshot = picker.snapshot(now);
  assert.equal(snapshot.researchReadyThreeComponentStations, 1);
  assert.equal(snapshot.freshThreeComponentStations, 0);
  assert.equal(snapshot.stations[0].operationallyFresh, false);
});

test('aligns staggered 10-second research windows while preserving the 5-second operational freshness gate', () => {
  const now = 2_000_000_000_000;
  const rate = 100;
  const count = 1000;
  const random = (() => { let state = 91; return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x100000000 - 0.5; }; })();
  const offsets = { E: 5500, N: 6200, Z: 9200 };
  const records = ['E', 'N', 'Z'].map(component => {
    const values = Array.from({length:count}, (_, i) => {
      const t = i / rate;
      return random() * 0.0002 + (t >= 3 ? 0.02 * Math.sin(2 * Math.PI * 8 * (t - 3)) : 0);
    });
    return {
      network:'KO',station:'MDUB',location:'--',channel:'HH'+component,
      timestamp:now-offsets[component]-(count-1)/rate*1000,
      sampleRate:rate,unit:'m/s2',calibrated:true,responseCorrected:true,samples:values
    };
  });
  const picker = new SeedLinkThreeComponentResearch({
    allowedStations:new Set(['KO.MDUB']),
    maxAgeMs:9999,
    operationalFreshMs:5000,
    windowSeconds:10
  });
  picker.append(records[0],now);
  picker.append(records[1],now);
  const result = picker.append(records[2],now);
  assert.equal(result.aligned,true);
  assert.equal(result.result.warningEligible,false);
  assert.equal(result.result.operationalFresh,false);
  assert.equal(result.result.delayed,true);
  const snapshot=picker.snapshot(now);
  assert.equal(snapshot.researchReadyThreeComponentStations,1);
  assert.equal(snapshot.freshThreeComponentStations,0);
  assert.equal(snapshot.stations[0].componentsReady,true);
  assert.equal(snapshot.stations[0].operationallyFresh,false);
});

test('rejects three-component samples at or beyond the ten-second research cutoff', () => {
  const now = 2_000_000_000_000;
  const picker = new SeedLinkThreeComponentResearch({
    allowedStations: new Set(['KO.MDUB']),
    maxAgeMs: 9999
  });
  const records = makeRecords({ now: now - 10000 });
  assert.equal(picker.append(records[0], now).accepted, false);
  assert.equal(picker.append(records[1], now).accepted, false);
  assert.equal(picker.append(records[2], now).accepted, false);
  assert.equal(picker.snapshot(now).componentRecords, 0);
});
