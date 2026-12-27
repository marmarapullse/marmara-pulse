'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSeedLinkPacket, seedLinkHandshake, isSeedLinkHelloFrame, isOptionalHorizontalSelectorCommand } = require('./seedlink-client');

test('SeedLink v4 packet envelope decodes station, sequence and payload', () => {
  const station = Buffer.from('KO_ABCD');
  const payload = Buffer.from([1, 2, 3, 4, 5]);
  const header = Buffer.alloc(17);
  header.write('SE', 0, 'ascii'); header.write('2', 2, 'ascii'); header.write('D', 3, 'ascii');
  header.writeUInt32LE(payload.length, 4); header.writeBigUInt64LE(123456789n, 8); header.writeUInt8(station.length, 16);
  const packet = parseSeedLinkPacket(Buffer.concat([header, station, payload]));
  assert.equal(packet.stationId, 'KO_ABCD');
  assert.equal(packet.sequence, '123456789');
  assert.equal(packet.format, '2');
  assert.deepEqual([...packet.payload], [1, 2, 3, 4, 5]);
});

test('invalid and truncated SeedLink envelopes are rejected', () => {
  assert.equal(parseSeedLinkPacket(Buffer.from('not a packet')), null);
  const bad = Buffer.alloc(18); bad.write('SE'); bad.writeUInt32LE(100, 4); bad.writeUInt8(4, 16);
  assert.equal(parseSeedLinkPacket(bad), null);
});

test('handshake requests vertical channels on one upstream session', () => {
  const commands = seedLinkHandshake(['KO', 'IJ', 'TL', 'TU', '6G_2013']);
  assert.equal(commands[0], 'HELLO');
  assert.ok(commands.includes('STATION KO_*'));
  assert.ok(commands.includes('STATION 6G_2013_*'));
  assert.ok(commands.includes('SELECT *_*_*_Z:native'));
  assert.equal(commands.at(-1), 'END');
  assert.equal(commands.filter(command => command === 'DATA').length, 5);
  assert.equal(commands.filter(command => command === 'END').length, 1);
  assert.ok(commands.indexOf('DATA') > commands.indexOf('SELECT *_*_*_Z:native'));
  assert.ok(commands.indexOf('END') > commands.lastIndexOf('DATA'));
});

test('binary WebSocket frame containing SeedLink HELLO banner is recognized as protocol text', () => {
  const banner = Buffer.from('SeedLink v4.0 (RingServer) :: SeedLink 4.5.6 :: SLPROTO:4.0');
  assert.equal(isSeedLinkHelloFrame(banner), true);
  assert.equal(isSeedLinkHelloFrame(Buffer.from('SE2D')), false);
});


test('regional three-component subscription selects Z, N and E after the exact station command', () => {
  const { seedLinkHandshakePlan } = require('./seedlink-client');
  const plan = seedLinkHandshakePlan([], [{ network: 'KO', station: 'MDUB' }], ['Z', 'N', 'E']);
  assert.deepEqual(plan.groups[0].commands, [
    'STATION KO_MDUB',
    'SELECT *_*_*_Z:native',
    'SELECT *_*_*_N:native',
    'SELECT *_*_*_E:native',
    'DATA'
  ]);
});

test('Marmara subscription handshake requests exact stations and never a nationwide network wildcard', () => {
  const { seedLinkHandshakePlan } = require('./seedlink-client');
  const plan = seedLinkHandshakePlan([], [
    { network: 'KO', station: 'IST1' },
    { network: '6G_2013', station: 'AB12' },
    { network: 'GF', station: 'OUT1' }
  ]);
  assert.deepEqual(plan.groups.map(group => group.stationId), ['KO_IST1', '6G_2013_AB12', 'GF_OUT1']);
  assert.ok(plan.groups.every(group => group.commands[0].startsWith('STATION ')));
  assert.ok(plan.groups.every(group => !group.commands[0].endsWith('_*')));
});


test('SeedLink INFO JSON packet supports empty station ID and exposes server station catalogue', () => {
  const payload = Buffer.from(JSON.stringify({ station: [{ id: 'KO_IST1' }, { id: 'KO_SAK1' }] }));
  const header = Buffer.alloc(17);
  header.write('SE', 0, 'ascii'); header.write('J', 2, 'ascii'); header.write('I', 3, 'ascii');
  header.writeUInt32LE(payload.length, 4); header.writeBigUInt64LE(1n, 8); header.writeUInt8(0, 16);
  const packet = parseSeedLinkPacket(Buffer.concat([header, payload]));
  assert.equal(packet.format, 'J');
  assert.equal(packet.subformat, 'I');
  assert.equal(packet.stationId, '');
  assert.deepEqual(JSON.parse(packet.payload.toString('utf8')).station.map(x => x.id), ['KO_IST1', 'KO_SAK1']);
});


test('failed STATION, SELECT or DATA commands are isolated to the current station', () => {
  const { isStationScopedHandshakeCommand } = require('./seedlink-client');
  assert.equal(isStationScopedHandshakeCommand('STATION KO_SAUV', 'KO.SAUV'), true);
  assert.equal(isStationScopedHandshakeCommand('SELECT *_*_*_Z:native', 'KO.SAUV'), true);
  assert.equal(isStationScopedHandshakeCommand('DATA', 'KO.SAUV'), true);
  assert.equal(isStationScopedHandshakeCommand('INFO STATIONS KO_*', null), false);
  assert.equal(isStationScopedHandshakeCommand('SLPROTO 4.0', null), false);
  assert.equal(isStationScopedHandshakeCommand('DATA', null), false);
});


test('only N/E channel selectors are optional; Z remains required', () => {
  assert.equal(isOptionalHorizontalSelectorCommand('SELECT *_*_*_N:native'), true);
  assert.equal(isOptionalHorizontalSelectorCommand('SELECT *_*_*_E:native'), true);
  assert.equal(isOptionalHorizontalSelectorCommand('SELECT *_*_*_Z:native'), false);
  assert.equal(isOptionalHorizontalSelectorCommand('STATION KO_MDUB'), false);
});
