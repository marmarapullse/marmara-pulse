'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { SeedLinkComponentQueue } = require('./seedlink-component-queue');

test('buffers horizontal records that arrive before the vertical selector and releases matching channels', () => {
  const queue = new SeedLinkComponentQueue();
  assert.equal(queue.push('KO.MDUB', {
    network:'KO', station:'MDUB', location:'--', channel:'HHE', format:'2', rawRecord:Buffer.from([1,2,3])
  }, 1000), true);
  assert.equal(queue.push('KO.MDUB', {
    network:'KO', station:'MDUB', location:'--', channel:'HHN', format:'2', rawRecord:Buffer.from([4,5,6])
  }, 1100), true);

  const released = queue.takeMatching('KO.MDUB', {channel:'HHZ',location:'--'}, 1200);
  assert.deepEqual(released.map(item=>item.channel), ['HHE','HHN']);
  assert.deepEqual([...released[0].rawRecord], [1,2,3]);
  assert.deepEqual([...released[1].rawRecord], [4,5,6]);
  assert.deepEqual(queue.takeMatching('KO.MDUB', {channel:'HHZ',location:'--'}, 1300), []);
});

test('releases only same-band and same-location channels and discards expired records', () => {
  const queue = new SeedLinkComponentQueue({ttlMs:5000});
  queue.push('KO.MDUB',{channel:'HHE',location:'00',rawRecord:Buffer.from([1])},1000);
  queue.push('KO.MDUB',{channel:'BHN',location:'00',rawRecord:Buffer.from([2])},1000);
  queue.push('KO.MDUB',{channel:'HHN',location:'--',rawRecord:Buffer.from([3])},1000);
  queue.push('KO.MDUB',{channel:'HHN',location:'00',rawRecord:Buffer.from([4])},1000);
  const released=queue.takeMatching('KO.MDUB',{channel:'HHZ',location:'00'},7000);
  assert.deepEqual(released,[]);
});

test('bounds pending records and station count and supports clearing', () => {
  const queue = new SeedLinkComponentQueue({maxRecordsPerStation:2,maxStations:1});
  queue.push('KO.MDUB',{channel:'HHE',rawRecord:Buffer.from([1])},1000);
  queue.push('KO.MDUB',{channel:'HHN',rawRecord:Buffer.from([2])},1001);
  queue.push('KO.MDUB',{channel:'HHE',rawRecord:Buffer.from([3])},1002);
  const records=queue.takeMatching('KO.MDUB',{channel:'HHZ'},1003);
  assert.equal(records.length,2);
  assert.deepEqual([...records[0].rawRecord],[2]);
  assert.deepEqual([...records[1].rawRecord],[3]);
  queue.push('KO.MDUB',{channel:'HHE',rawRecord:Buffer.from([4])},1004);
  queue.push('KO.SAUV',{channel:'HHE',rawRecord:Buffer.from([5])},1005);
  assert.deepEqual(queue.takeMatching('KO.MDUB',{channel:'HHZ'},1006),[]);
  queue.clear('KO.SAUV');
  queue.clearAll();
  assert.equal(queue.pending.size,0);
});
