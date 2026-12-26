'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeStationId, selectRegionalStationIds, connectionUrls, providerProbeExitCode, miniSeed2ChannelCode } = require('./seedlink-provider-probe');
const { REGIONAL_STATION_IDS } = require('./regional-network');

test('probe normalizes FDSN station ids and filters to the eight regional stations', () => {
  assert.equal(normalizeStationId('KO_SAUV'), 'KO.SAUV');
  assert.equal(normalizeStationId('KO.SAUV'), 'KO.SAUV');
  assert.equal(normalizeStationId('bad'), '');
  const result = selectRegionalStationIds({
    station: [{id:'KO_SAUV'},{id:'KO_UVEZ'},{id:'KO_BOLI'},{id:'KO_SAUV'},{id:'TU_SAK1'},{id:'KO_DKL'}]
  });
  assert.deepEqual(result, ['KO.BOLI','KO.SAUV','KO.UVEZ']);
  assert.ok(result.every(id => REGIONAL_STATION_IDS.has(id)));
});

test('ORFEUS provider probe checks secure and plain websocket schemes on the documented host and port', () => {
  const urls = connectionUrls({name:'ORFEUS public SeedLink',url:'wss://eida.orfeus-eu.org:18000'});
  assert.deepEqual(urls, ['wss://eida.orfeus-eu.org:18000','ws://eida.orfeus-eu.org:18000']);
});

test('EarthScope provider probe preserves its secure SeedLink websocket endpoint', () => {
  assert.deepEqual(connectionUrls({name:'EarthScope SeedLink',url:'wss://rtserve.earthscope.org/seedlink'}), [
    'wss://rtserve.earthscope.org/seedlink'
  ]);
});


test('SeedLink command acknowledgements are recognized in both text and binary WebSocket frames', () => {
  const { messageLine } = require('./seedlink-provider-probe');
  const crlf = 'OK' + String.fromCharCode(13, 10);
  const errorLine = 'ERROR STATION unavailable' + String.fromCharCode(13, 10);
  assert.equal(messageLine({ isBinary:false, text:crlf, buffer:Buffer.from(crlf) }), 'OK');
  assert.equal(messageLine({ isBinary:true, text:'', buffer:Buffer.from(crlf,'ascii') }), 'OK');
  assert.equal(messageLine({ isBinary:true, text:'', buffer:Buffer.from(errorLine,'ascii') }), 'ERROR STATION unavailable');
});


test('legacy SeedLink v3 TCP frame parser extracts the station from a 520-byte MiniSEED packet', async () => {
  const { TcpFrameQueue } = require('./seedlink-provider-probe');
  const { EventEmitter } = require('node:events');
  const socket = new EventEmitter();
  const queue = new TcpFrameQueue(socket);
  const frame = Buffer.alloc(520);
  frame.write('SL',0,'ascii');
  frame.write('00ABCD',2,'ascii');
  const record = frame.subarray(8);
  record.write('SAUV',8,'ascii');
  record.write('00',13,'ascii');
  record.write('HHZ',15,'ascii');
  record.write('KO',18,'ascii');
  socket.emit('data',frame.subarray(0,100));
  socket.emit('data',frame.subarray(100));
  const message = await queue.waitFor(item=>item.type==='legacy-packet',100,'legacy test packet');
  assert.equal(message.packet.stationId,'KO_SAUV');
  assert.equal(message.packet.sequence,'00ABCD');
  assert.equal(message.packet.channel,'HHZ');
  assert.equal(message.packet.payload.length,512);
});


test('live provider probe requires a recognized regional SeedLink data frame, not only a handshake', () => {
  assert.equal(providerProbeExitCode({summary:{providersTransportConnected:1,providersWithHandshake:1,totalRawTargetPackets:0}}),1);
  assert.equal(providerProbeExitCode({summary:{providersTransportConnected:1,providersWithHandshake:1,totalRawTargetPackets:3}}),0);
});


test('provider probe reads HHZ, HHN and HHE codes from real MiniSEED2 fixed headers', () => {
  for (const channel of ['HHZ', 'HHN', 'HHE']) {
    const record = Buffer.alloc(512);
    record.write('MDUB', 8, 'ascii');
    record.write('00', 13, 'ascii');
    record.write(channel, 15, 'ascii');
    record.write('KO', 18, 'ascii');
    assert.equal(miniSeed2ChannelCode(record), channel);
  }
});

test('provider probe rejects truncated or malformed MiniSEED channel headers', () => {
  assert.equal(miniSeed2ChannelCode(Buffer.alloc(19)), null);
  const record = Buffer.alloc(512);
  record.write('H?Z', 15, 'ascii');
  assert.equal(miniSeed2ChannelCode(record), null);
});
