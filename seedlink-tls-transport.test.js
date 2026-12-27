'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { SeedLinkTlsTransport } = require('./seedlink-tls-transport');

class FakeTlsSocket extends EventEmitter {
  constructor() { super(); this.writes = []; this.destroyed = false; this.ended = false; }
  setNoDelay() {}
  setTimeout() {}
  write(data) { this.writes.push(Buffer.from(data)); return true; }
  end() { this.ended = true; this.emit('end'); }
  destroy() { this.destroyed = true; this.emit('close'); }
}
function makeFrame({ format = '2', subformat = 'D', station = 'KO_MDUB', payload = Buffer.from('MINISEED') } = {}) {
  const stationBytes = Buffer.from(station);
  const header = Buffer.alloc(17 + stationBytes.length);
  header.write('SE', 0, 'ascii');
  header.write(format, 2, 'ascii');
  header.write(subformat, 3, 'ascii');
  header.writeUInt32LE(payload.length, 4);
  header.writeBigUInt64LE(123n, 8);
  header.writeUInt8(stationBytes.length, 16);
  stationBytes.copy(header, 17);
  return Buffer.concat([header, payload]);
}

test('SeedLink TLS transport emits open only after TLS secureConnect and writes protocol commands', () => {
  const socket = new FakeTlsSocket();
  const transport = new SeedLinkTlsTransport('seedlink+tls://rtserve.earthscope.org:18500', { connect: () => socket });
  const opened = new Promise(resolve => transport.once('open', resolve));
  socket.emit('secureConnect');
  return opened.then(() => {
    assert.equal(transport.readyState, SeedLinkTlsTransport.OPEN);
    transport.send('HELLO\r\n');
    assert.equal(socket.writes[0].toString(), 'HELLO\r\n');
  });
});

test('SeedLink TLS transport parses fragmented text lines and binary v4 frames', async () => {
  const socket = new FakeTlsSocket();
  const transport = new SeedLinkTlsTransport('seedlink+tls://rtserve.earthscope.org:18500', { connect: () => socket });
  const messages = [];
  transport.on('message', (data, isBinary) => messages.push({ data: Buffer.from(data), text: data.toString(), isBinary }));
  socket.emit('secureConnect');
  socket.emit('data', Buffer.from('SeedLink v4.0 test\r\nO'));
  socket.emit('data', Buffer.from('K\r\n'));
  const frame = makeFrame();
  socket.emit('data', frame.subarray(0, 10));
  socket.emit('data', frame.subarray(10, 24));
  socket.emit('data', frame.subarray(24));
  assert.equal(messages.length, 3);
  assert.equal(messages[0].text, 'SeedLink v4.0 test\r\n');
  assert.equal(messages[0].isBinary, false);
  assert.equal(messages[1].text, 'OK\r\n');
  assert.equal(messages[1].isBinary, false);
  assert.deepEqual(messages[2].data, frame);
  assert.equal(messages[2].isBinary, true);
});

test('SeedLink TLS transport rejects malformed and oversized frame headers', async () => {
  const socket = new FakeTlsSocket();
  const transport = new SeedLinkTlsTransport('seedlink+tls://rtserve.earthscope.org:18500', { connect: () => socket });
  const failed = new Promise(resolve => transport.once('error', resolve));
  socket.emit('secureConnect');
  const invalid = Buffer.alloc(17);
  invalid.write('SE', 0, 'ascii');
  invalid.writeUInt32LE(0xffffffff, 4);
  socket.emit('data', invalid);
  const error = await failed;
  assert.match(error.message, /invalid or too large/);
  assert.equal(transport.readyState, SeedLinkTlsTransport.CLOSED);
});

test('SeedLink TLS endpoint requires a secure custom scheme and a host', () => {
  assert.throws(() => new SeedLinkTlsTransport('ws://rtserve.earthscope.org:18500', { connect: () => new FakeTlsSocket() }), /must use seedlink\+tls/);
});
