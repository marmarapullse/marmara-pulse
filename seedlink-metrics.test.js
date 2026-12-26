'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SeedLinkMetrics } = require('./seedlink-metrics');

test('SeedLink gecikme bileşenlerini gerçek örnek bitiş zamanından ayrı hesaplar', () => {
  const metrics = new SeedLinkMetrics();
  const result = metrics.record({ station: 'KO.ABCD', sampleStartAt: 1000, sampleEndAt: 1990,
    receivedAt: 2990, processedAt: 3040, sampleCount: 100, sampleRate: 100 });
  assert.equal(result.upstreamLatencyMs, 1000);
  assert.equal(result.processingMs, 50);
  assert.equal(result.endToEndAgeMs, 1050);
});

test('saat kayması negatif upstream yaşını gizlemez', () => {
  const metrics = new SeedLinkMetrics();
  const result = metrics.record({ station: 'KO.ABCD', sampleStartAt: 1000, sampleEndAt: 1990,
    receivedAt: 1890, processedAt: 1900, sampleCount: 100, sampleRate: 100 });
  assert.equal(result.upstreamLatencyMs, -100);
});

test('beş saniye hedefi yalnızca gerçek örnek bitiş zamanına göre hesaplanır', () => {
  const metrics = new SeedLinkMetrics();
  metrics.record({ station: 'KO.FRESH', sampleStartAt: 1000, sampleEndAt: 4000,
    receivedAt: 4100, processedAt: 4200, sampleCount: 100, sampleRate: 100 });
  metrics.record({ station: 'KO.STALE', sampleStartAt: -4000, sampleEndAt: -3000,
    receivedAt: 9000, processedAt: 9100, sampleCount: 100, sampleRate: 100 });
  const snapshot = metrics.snapshot(8000);
  assert.equal(snapshot.totalMeasurements, 2);
  assert.equal(snapshot.underFiveSecondsStationCount, 1);
  assert.equal(snapshot.stations.some(item => item.station === 'KO.STALE'), false);
});

test('istasyon ölçüm geçmişi sınırlı tutulur ve ölçüm toplamı korunur', () => {
  const metrics = new SeedLinkMetrics({ maxStations: 2 });
  for (const station of ['KO.A', 'KO.B', 'KO.C']) {
    metrics.record({ station, sampleStartAt: 1, sampleEndAt: 2, receivedAt: 3,
      processedAt: 4, sampleCount: 20, sampleRate: 20 });
  }
  const snapshot = metrics.snapshot(10);
  assert.equal(snapshot.totalMeasurements, 3);
  assert.equal(snapshot.stationCount, 2);
});

test('5 saniye eşik değeri hızlıdır, 10 saniye ve üzeri ölçümler snapshotta gösterilmez', () => {
  const { latencyClass } = require('./seedlink-metrics');
  assert.equal(latencyClass(5000), 'excellent');
  assert.equal(latencyClass(7000), 'good');
  assert.equal(latencyClass(10000), 'delayed');
  assert.equal(latencyClass(45000), 'very-delayed');
});


test('snapshot keeps only measurements younger than ten seconds', () => {
  const metrics = new SeedLinkMetrics();
  metrics.record({ station: 'KO.NINE', sampleStartAt: 1, sampleEndAt: 1000, receivedAt: 2000, processedAt: 2100, sampleCount: 20, sampleRate: 20 });
  metrics.record({ station: 'KO.TEN', sampleStartAt: -1, sampleEndAt: 0, receivedAt: 9500, processedAt: 9600, sampleCount: 20, sampleRate: 20 });
  const snapshot = metrics.snapshot(10000);
  assert.deepEqual(snapshot.stations.map(x => x.station), ['KO.NINE']);
});

test('per-station packet continuity detects real sample-time gaps without counting normal packet boundaries', () => {
  const metrics = new SeedLinkMetrics();
  metrics.record({ station: 'KO.CONT', sampleStartAt: 1000, sampleEndAt: 1990,
    receivedAt: 2000, processedAt: 2010, sampleCount: 100, sampleRate: 100 });
  const contiguous = metrics.record({ station: 'KO.CONT', sampleStartAt: 2000, sampleEndAt: 2990,
    receivedAt: 3000, processedAt: 3010, sampleCount: 100, sampleRate: 100 });
  assert.equal(contiguous.gapMs, 0);
  assert.equal(contiguous.gapDetected, false);
  const gap = metrics.record({ station: 'KO.CONT', sampleStartAt: 3100, sampleEndAt: 4090,
    receivedAt: 4100, processedAt: 4110, sampleCount: 100, sampleRate: 100 });
  assert.equal(gap.gapMs, 100);
  assert.equal(gap.gapDetected, true);
  assert.equal(gap.continuityGapCount, 1);
});
