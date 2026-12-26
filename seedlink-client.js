'use strict';

// SeedLink v4 WebSocket packet envelope decoder (FDSN specification).
// A packet is: SE + format + subformat + uint32le payload length +
// uint64le sequence + uint8 station-id length + station-id + payload.
function isSeedLinkHelloFrame(input) {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return /^SeedLink\s+v/i.test(b.subarray(0, 80).toString('utf8'));
}

function parseSeedLinkPacket(input) {
  const b = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (b.length < 18 || b.toString('ascii', 0, 2) !== 'SE') return null;
  const payloadLength = b.readUInt32LE(4);
  const sequence = b.readBigUInt64LE(8).toString();
  const stationLength = b.readUInt8(16);
  const payloadOffset = 17 + stationLength;
  const format = b.toString('ascii', 2, 3), subformat = b.toString('ascii', 3, 4);
  if (payloadOffset + payloadLength !== b.length) return null;
  const stationId = b.toString('ascii', 17, payloadOffset);
  const validStationId = /^[A-Z0-9_]+_[A-Z0-9]+$/.test(stationId);
  if (format === 'J' ? (stationId && stationId !== 'INFO' && !validStationId) : (!stationLength || !validStationId)) return null;
  return {
    format,
    subformat,
    sequence,
    stationId,
    payload: b.subarray(payloadOffset),
  };
}

const SEEDLINK_USER_AGENT = 'marmara-pulse/2.2.3';

// Ağ başına komut grupları: bir ağ sunucu tarafından reddedilirse yalnızca o grup atlanır,
// bağlantının geri kalanı (diğer ağlar) kullanılabilir kalır.
function seedLinkHandshakePlan(networks = ['KO', 'IJ', 'TL'], stationSubscriptions = null, components = ['Z']) {
  const header = ['SLPROTO 4.0', `USERAGENT ${SEEDLINK_USER_AGENT}`];
  const groups = [];
  const selectedComponents = [...new Set((Array.isArray(components) ? components : ['Z']).map(value => String(value).toUpperCase()).filter(value => ['Z', 'N', 'E'].includes(value)))];
  const selectCommands = selectedComponents.map(component => `SELECT *_*_*_${component}:native`);
  if (!selectCommands.length) throw new Error('At least one supported SeedLink component selector is required.');
  if (Array.isArray(stationSubscriptions)) {
    for (const item of stationSubscriptions) {
      const network = String(item?.network || '').toUpperCase();
      const station = String(item?.station || item?.code || '').toUpperCase();
      if (!/^[A-Z0-9_]{1,12}$/.test(network) || !/^[A-Z0-9]{1,8}$/.test(station)) continue;
      const stationId = `${network}_${station}`;
      const groupKey = `${network}.${station}`;
      groups.push({
        network: groupKey, networkCode: network, station, stationId,
        commands: [`STATION ${stationId}`, ...selectCommands, 'DATA']
      });
    }
  } else {
    for (const network of networks) {
      if (!/^[A-Z0-9_]{1,12}$/.test(network)) continue;
      groups.push({ network, networkCode: network, stationId: `${network}_*`, commands: [`STATION ${network}_*`, ...selectCommands, 'DATA'] });
    }
  }
  return { header, groups };
}

function isOptionalHorizontalSelectorCommand(command) {
  return /^SELECT\s+\*_\*_\*_[NE]:native$/i.test(String(command || '').trim());
}

function isStationScopedHandshakeCommand(command, group) {
  return Boolean(group) && /^(STATION|SELECT|DATA)\b/i.test(String(command || '').trim());
}
function seedLinkHandshake(networks = ['KO', 'IJ', 'TL'], stationSubscriptions = null) {
  const plan = seedLinkHandshakePlan(networks, stationSubscriptions);
  return ['HELLO', ...plan.header, ...plan.groups.flatMap(group => group.commands), 'END'];
}

module.exports = { parseSeedLinkPacket, seedLinkHandshake, seedLinkHandshakePlan, isSeedLinkHelloFrame, isStationScopedHandshakeCommand, isOptionalHorizontalSelectorCommand, SEEDLINK_USER_AGENT };
