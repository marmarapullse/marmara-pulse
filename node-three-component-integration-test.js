'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');

const port = Number(process.env.PORT || 38991);
const durationMs = Math.max(15000, Math.min(180000, Number(process.env.DURATION_SECONDS || 75) * 1000));
const intervalMs = Math.max(1000, Math.min(10000, Number(process.env.POLL_SECONDS || 3) * 1000));
const output = process.env.OUTPUT_FILE || 'node-three-component-integration-report.json';
const baseUrl = 'http://127.0.0.1:' + port;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const child = spawn(process.execPath, ['server.js'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    PORT: String(port),
    MARMARA_TEST_MODE: '0',
    MARMARA_DIAGNOSTICS: '1',
    SEEDLINK_URLS: 'wss://rtserve.earthscope.org/seedlink'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});

const logLines = [];
const keepLog = chunk => {
  for (const line of String(chunk).split(/\r?\n/)) {
    if (!line) continue;
    logLines.push(line.slice(0, 600));
    if (logLines.length > 100) logLines.shift();
  }
};
child.stdout.on('data', keepLog);
child.stderr.on('data', keepLog);

async function readHealth() {
  const response = await fetch(baseUrl + '/station-health', {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error('Health API returned HTTP ' + response.status);
  return response.json();
}

function summarise(body) {
  const research = body.threeComponentResearch || {};
  const stations = Array.isArray(research.stations) ? research.stations : [];
  return {
    at: new Date().toISOString(),
    providerConnected: body.providerConnected === true,
    earlyWarning: body.earlyWarning || null,
    seedLinkTransportConnected: body.seedLink?.transportConnected === true,
    seedLinkConnected: body.seedLink?.connected === true,
    seedLinkHandshakeReady: body.seedLink?.handshakeReady === true,
    acceptedStations: Array.isArray(body.seedLink?.acceptedStations) ? body.seedLink.acceptedStations : [],
    subscribedStations: Array.isArray(body.seedLink?.subscribedStations) ? body.seedLink.subscribedStations : [],
    rawPackets: Number(body.seedLink?.rawPackets) || 0,
    rawChannelCounts: body.seedLink?.rawChannelCounts && typeof body.seedLink.rawChannelCounts === 'object' ? { ...body.seedLink.rawChannelCounts } : {},
    channelDiagnostics: body.seedLink?.channelDiagnostics && typeof body.seedLink.channelDiagnostics === 'object' ? { ...body.seedLink.channelDiagnostics } : {},
    calibratedVerticalPackets: Number(body.seedLink?.calibratedPackets) || 0,
    binaryFrames: Number(body.seedLink?.binaryFrames) || 0,
    lastRawPacketAgeMs: body.seedLink?.rawPacketAgeMs ?? null,
    lastRawPacketAt: body.seedLink?.lastRawPacketAt ?? null,
    connectedAt: body.seedLink?.connectedAt ?? null,
    lastDataAt: body.seedLink?.lastDataAt ?? null,
    reconnects: Number(body.seedLink?.reconnects) || 0,
    binaryFrameSamples: Array.isArray(body.seedLink?.binaryFrameSamples) ? body.seedLink.binaryFrameSamples.slice(-3) : [],
    lastSeedLinkError: body.seedLink?.lastError || null,
    componentSelectorWarnings: Array.isArray(body.seedLink?.componentSelectorWarnings) ? body.seedLink.componentSelectorWarnings.slice(-10) : [],
    threeComponentResearch: {
      componentRecords: Number(research.componentRecords) || 0,
      alignedWindows: Number(research.alignedWindows) || 0,
      onsetCandidates: Number(research.onsetCandidates) || 0,
      freshThreeComponentStations: Number(research.freshThreeComponentStations) || 0,
      researchReadyThreeComponentStations: Number(research.researchReadyThreeComponentStations) || 0,
      stationCount: Number(research.stationCount) || 0,
      lastError: research.lastError || null,
      stations: stations.map(station => ({
        stationId: station.stationId,
        componentsReady: station.componentsReady === true,
        components: (station.components || []).map(component => ({
          channel: component.channel,
          sampleRate: component.sampleRate,
          sampleCount: component.sampleCount,
          dataAgeMs: component.dataAgeMs,
          fresh: component.fresh
        }))
      }))
    }
  };
}

(async () => {
  const report = {
    test: 'Marmara Pulse Node live three-component integration observation',
    endpoint: baseUrl + '/station-health',
    productionTransport: 'EarthScope SeedLink v4 WSS',
    durationMs,
    intervalMs,
    startedAt: new Date().toISOString(),
    apiReady: false,
    observations: [],
    startupErrors: []
  };

  try {
    const startupDeadline = Date.now() + 45000;
    while (Date.now() < startupDeadline) {
      if (child.exitCode !== null) throw new Error('Node server exited during startup: ' + child.exitCode);
      try {
        const body = await readHealth();
        if (body?.ok === true && body?.seedLink && body?.threeComponentResearch) {
          report.apiReady = true;
          report.apiReadyAt = new Date().toISOString();
          report.observations.push(summarise(body));
          break;
        }
      } catch (error) {
        report.startupErrors.push(error.message);
      }
      await sleep(1000);
    }
    if (!report.apiReady) throw new Error('Node service did not expose the expected station-health and threeComponentResearch API within 45 seconds.');

    const deadline = Date.now() + durationMs;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error('Node server exited during integration observation: ' + child.exitCode);
      try {
        const body = await readHealth();
        report.observations.push(summarise(body));
      } catch (error) {
        report.pollErrors = (report.pollErrors || []).concat(error.message);
      }
      if (Date.now() < deadline) await sleep(intervalMs);
    }

    const latest = report.observations[report.observations.length - 1] || {};
    const latestResearch = latest.threeComponentResearch || {};
    const channelNames = new Set((latestResearch.stations || []).flatMap(station => (station.components || []).map(item => item.channel)));
    report.summary = {
      observations: report.observations.length,
      providerConnectedObserved: report.observations.some(item => item.providerConnected),
      handshakeReadyObserved: report.observations.some(item => item.seedLinkHandshakeReady),
      transportConnectedObserved: report.observations.some(item => item.seedLinkTransportConnected),
      seedLinkConnectedObserved: report.observations.some(item => item.seedLinkConnected),
      maximumReconnects: Math.max(0, ...report.observations.map(item => item.reconnects || 0)),
      rawPacketsObserved: Math.max(0, ...report.observations.map(item => item.rawPackets || 0)),
      calibratedVerticalPacketsObserved: Math.max(0, ...report.observations.map(item => item.calibratedVerticalPackets || 0)),
      binaryFramesObserved: Math.max(0, ...report.observations.map(item => item.binaryFrames || 0)),
      lastSeedLinkError: latest.lastSeedLinkError || null,
      acceptedStations: latest.acceptedStations || [],
      subscribedStations: latest.subscribedStations || [],
      lastComponentSelectorWarnings: latest.componentSelectorWarnings || [],
      componentRecordsObserved: Math.max(0, ...report.observations.map(item => item.threeComponentResearch?.componentRecords || 0)),
      alignedWindowsObserved: Math.max(0, ...report.observations.map(item => item.threeComponentResearch?.alignedWindows || 0)),
      freshThreeComponentStationsObserved: Math.max(0, ...report.observations.map(item => item.threeComponentResearch?.freshThreeComponentStations || 0)),
      operationallyFreshThreeComponentStationsObserved: Math.max(0, ...report.observations.map(item => item.threeComponentResearch?.freshThreeComponentStations || 0)),
      researchReadyThreeComponentStationsObserved: Math.max(0, ...report.observations.map(item => item.threeComponentResearch?.researchReadyThreeComponentStations || 0)),
      latestFreshThreeComponentStations: Number(latestResearch.freshThreeComponentStations) || 0,
      latestResearchReadyThreeComponentStations: Number(latestResearch.researchReadyThreeComponentStations) || 0,
      latestChannelCodes: [...channelNames].sort(),
      verticalChannelObserved: [...channelNames].some(channel => String(channel).endsWith('Z')),
      alignedResearchWindowsObserved: Math.max(0, ...report.observations.map(item => item.threeComponentResearch?.alignedWindows || 0)),
      threeComponentResearchPathObserved: report.observations.some(item =>
        (item.threeComponentResearch?.researchReadyThreeComponentStations || 0) > 0
        && (item.threeComponentResearch?.alignedWindows || 0) > 0
      ),
      threeComponentNodePathObserved: report.observations.some(item =>
        (item.threeComponentResearch?.researchReadyThreeComponentStations || 0) > 0
        && (item.threeComponentResearch?.alignedWindows || 0) > 0
      ),
      threeComponentOperationalPathObserved: report.observations.some(item => (item.threeComponentResearch?.freshThreeComponentStations || 0) > 0),
      earlyWarningTrackedStationsObserved: Math.max(0, ...report.observations.map(item => Number(item.earlyWarning?.waveformStationsTracked) || 0)),
      earlyWarningPicksObserved: Math.max(0, ...report.observations.map(item => Number(item.earlyWarning?.currentPicks) || 0)),
      earlyWarningCandidateCountObserved: Math.max(0, ...report.observations.map(item => Number(item.earlyWarning?.candidateCount) || 0)),
      latestEarlyWarningCandidate: latest.earlyWarning?.lastCandidate || null,
      warningEnabled: false
    };
    report.endedAt = new Date().toISOString();
    report.serverLogTail = logLines.slice(-50);
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ summary: report.summary, serverLogTail: report.serverLogTail }, null, 2));
    console.log('Full report: ' + output);

    if (String(process.env.REQUIRE_THREE_COMPONENTS || '0') === '1' && !report.summary.threeComponentResearchPathObserved) {
      process.exitCode = 1;
    }
    if (String(process.env.REQUIRE_PWAVE_TRACKING || '0') === '1'
        && !(report.summary.rawPacketsObserved > 0 && report.summary.verticalChannelObserved
          && report.summary.earlyWarningTrackedStationsObserved > 0)) {
      console.error('Live P-wave path did not receive a calibrated vertical station stream.');
      process.exitCode = 1;
    }
  } catch (error) {
    report.error = error.message;
    report.endedAt = new Date().toISOString();
    report.serverLogTail = logLines.slice(-50);
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM');
      await Promise.race([
        new Promise(resolve => child.once('exit', resolve)),
        sleep(5000)
      ]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
