'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { SeedLinkTcpTransport } = require('./seedlink-tcp-transport');

class FakeTcpSocket extends EventEmitter {
  constructor() { super(); this.writes=[]; this.destroyed=false; this.ended=false; }
  setNoDelay() {}
  setTimeout() {}
  write(data) { this.writes.push(Buffer.from(data)); return true; }
  end() { this.ended=true; this.emit('end'); }
  destroy() { this.destroyed=true; this.emit('close'); }
}
function makeFrame({format='2',subformat='D',station='KO_MDUB',payload=Buffer.from('MINISEED')}={}) {
  const stationBytes=Buffer.from(station);
  const header=Buffer.alloc(17+stationBytes.length);
  header.write('SE',0,'ascii');
  header.write(format,2,'ascii');
  header.write(subformat,3,'ascii');
  header.writeUInt32LE(payload.length,4);
  header.writeBigUInt64LE(321n,8);
  header.writeUInt8(stationBytes.length,16);
  stationBytes.copy(header,17);
  return Buffer.concat([header,payload]);
}

test('SeedLink TCP transport opens only after socket connect and sends protocol commands', async () => {
  const socket=new FakeTcpSocket();
  const transport=new SeedLinkTcpTransport('seedlink+tcp://rtserve.earthscope.org:18000',{connect:()=>socket});
  const opened=new Promise(resolve=>transport.once('open',resolve));
  socket.emit('connect');
  await opened;
  assert.equal(transport.readyState,SeedLinkTcpTransport.OPEN);
  transport.send('HELLO\r\n');
  assert.equal(socket.writes[0].toString(),'HELLO\r\n');
});

test('SeedLink TCP transport parses fragmented text, OK replies and binary v4 frames', () => {
  const socket=new FakeTcpSocket();
  const transport=new SeedLinkTcpTransport('seedlink+tcp://rtserve.earthscope.org:18000',{connect:()=>socket});
  const messages=[];
  transport.on('message',(data,isBinary)=>messages.push({data:Buffer.from(data),text:data.toString(),isBinary}));
  socket.emit('connect');
  socket.emit('data',Buffer.from('SeedLink v4.0 test\r\nO'));
  socket.emit('data',Buffer.from('K\r\n'));
  const frame=makeFrame();
  socket.emit('data',frame.subarray(0,11));
  socket.emit('data',frame.subarray(11,25));
  socket.emit('data',frame.subarray(25));
  assert.equal(messages.length,3);
  assert.equal(messages[0].text,'SeedLink v4.0 test\r\n');
  assert.equal(messages[0].isBinary,false);
  assert.equal(messages[1].text,'OK\r\n');
  assert.equal(messages[1].isBinary,false);
  assert.deepEqual(messages[2].data,frame);
  assert.equal(messages[2].isBinary,true);
});

test('SeedLink TCP transport rejects malformed and oversized binary frames', async () => {
  const socket=new FakeTcpSocket();
  const transport=new SeedLinkTcpTransport('seedlink+tcp://rtserve.earthscope.org:18000',{connect:()=>socket});
  const failed=new Promise(resolve=>transport.once('error',resolve));
  socket.emit('connect');
  const invalid=Buffer.alloc(17);
  invalid.write('SE',0,'ascii');
  invalid.writeUInt32LE(0xffffffff,4);
  socket.emit('data',invalid);
  const error=await failed;
  assert.match(error.message,/invalid or too large/);
  assert.equal(transport.readyState,SeedLinkTcpTransport.CLOSED);
});

test('SeedLink TCP endpoint rejects any URL outside its explicit TCP scheme',()=>{
  assert.throws(()=>new SeedLinkTcpTransport('wss://rtserve.earthscope.org/seedlink',{connect:()=>new FakeTcpSocket()}),/must use seedlink\+tcp/);
});
