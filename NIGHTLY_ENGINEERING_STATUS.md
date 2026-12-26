# Marmara Pulse — Engineering completion status

**As of:** 27 December 2026  
**Branch:** `region/sakarya-duzce-bolu-observatory-dec-2026`  
**Scope:** Sakarya, Düzce and Bolu only.

This status is intentionally evidence-based. “Implemented”, “unit-tested”, “live-observed”, “validated on real events” and “deployed” are separate states.

## 1. Data sources and access

**Implemented**
- Documented AFAD TDVMS provider coverage, station metadata and the public continuous-data request/archive workflow in `TDVMS_ACCESS_RESEARCH.md`.
- Added `LIVE_FEED_ACCESS_REQUEST_TEMPLATE_TR.md` for a limited, read-only pilot request for the eight regional KO stations.
- The app does not treat the TDVMS archive-request process as a push-based live stream.

**External dependency still open**
- No institutional live-feed access approval has been obtained. Any additional official feeds must be explicitly authorised by their providers.

## 2. Regional station inventory

The allowlist contains eight KO stations:

- Sakarya: KO.SAUV
- Düzce: KO.UVEZ
- Bolu: KO.BOLI, KO.GOYN, KO.MDUB, KO.YUVA, KO.RUZG, KO.GERE

**Live evidence**
- KO.MDUB was found in the EarthScope SeedLink v4 catalogue and accepted STATION/SELECT/DATA.
- It is the only one of the eight stations directly observed in the verified EarthScope stream tests.
- The other seven inventory entries are not described as live until independently observed.

## 3. Waveform transport and instrument correction

**Production default**
- Node service defaults to the directly observed EarthScope SeedLink v4 WebSocket endpoint.
- Latest provider CI probe completed a handshake, found KO.MDUB, accepted the station subscription and received four raw SeedLink data frames in its observation window.

**Independent official-client evidence**
- EarthScope's official Python client used TLS port 18500, found KO.MDUB and decoded 41 real MiniSEED packets over a 45-second window.
- The records contained HHZ, HHN and HHE at 100 Hz.
- All three records were matched with ten-stage StationXML and calibrated using full-stage EarthScope Evalresp into m/s²; the captured channels passed with zero calibration failures.
- This sample window is approximately 46 seconds, not a long-duration continuity test.
- Latest independently verified sample age at receive was 3.91–12.00 seconds, median 7.40 seconds. The five-second freshness objective was not consistently met; this is sample age, not end-to-end alert delivery latency.

**Node TLS adapter**
- A native TLS transport and unit tests were added.
- The live Node probe connected TLS to two resolved EarthScope IPv4 addresses, but the upstream closed before sending the SeedLink HELLO banner.
- The TLS adapter is therefore opt-in only (`SEEDLINK_ENABLE_EXPERIMENTAL_TLS=1`) and must not be used as a production fallback until it independently receives HELLO and waveform packets.
- The normal service default remains WSS.

## 4. Signal processing and event solution

**Production path**
- Response-corrected, calibrated and sufficiently fresh vertical SeedLink samples enter the conservative STA/LTA candidate engine.
- Samples older than the five-second live-analysis threshold are not used to create live trigger candidates.
- A station trigger candidate is explicitly not a confirmed P-phase pick.
- The readiness evaluator keeps public warning disabled and blocks operational readiness without a validated phase picker and event-location model.

**Research-only modules added**
- `experimental-three-component-picker.js`: validates synchronised E/N/Z physical acceleration, computes vector magnitude and proposes an AIC change-point onset. It returns no confirmed phase and is not connected to the production warning path.
- `experimental-event-locator.js`: requires externally validated fresh P picks from at least four distinct stations, adequate geometry, and an explicit velocity model and geographic/depth grid. It returns an experimental location candidate with residuals; it never marks a location confirmed or warning-eligible.
- Tests for both modules use synthetic signals/travel times only. They do not establish accuracy on Turkish earthquake records or validate a local velocity model.
- PhaseNet and EQTransformer remain candidates for offline benchmarking against labelled local waveform records.

## 5. Health, resilience and test status

**Implemented**
- Health metrics distinguish handshake, raw packet receipt, calibrated samples, sample age, sample rate, upstream latency, processing time and continuity gaps.
- Fixed accepted-station count double-counting when the same station appears in both live and archive feeds.
- Health output now reports the configured SeedLink transport accurately.
- Provider workflows no longer suppress failed probe steps with `continue-on-error`.
- The 60-minute / five-second soak harness records sample advancement, duplicate sample polls, continuity gaps and failures, and writes an explicit passed/failed acceptance summary.
- Added a manual GitHub Actions workflow requiring a deployed HTTPS candidate URL. Its default regional soak quorum is four distinct fresh, advancing stations; the quorum can be varied explicitly for narrower transport diagnostics.

**Latest observed CI**
- Main application suite: 163 passed, 0 failed.
- Research catalogue suite: 9 passed, 0 failed.
- Independent official SeedLink client cross-check and real MiniSEED calibration: completed successfully on the latest verified run (41 records; 3/3 channels calibrated).
- Latest public WSS provider probe: 4 KO.MDUB data frames; the experimental Node TLS path still fails to receive HELLO and is excluded from production defaults.
- Research catalogue suite: 9 passed, 0 failed.
- KO.MDUB StationXML/Evalresp metadata validation: 3 channels passed.
- Latest public WSS provider verification: 4 raw KO.MDUB SeedLink frames.
- Independent official-client real-MiniSEED calibration succeeded in the earlier verified run; a fresh run is still checked separately when triggered.

**Testing still required**
- Run the manually triggered 60-minute / five-second soak test against a deployed candidate build. The workflow is ready; it has not yet been run because this PR is not deployed.
- Repeat fresh real MiniSEED capture/calibration at multiple times and measure whether the data age can consistently meet five seconds.
- Acquire live evidence for additional regional stations.
- Benchmark the experimental three-component picker against labelled local P-phase picks and compare classical pickers with PhaseNet/EQTransformer.
- Validate the velocity model and event-location residuals against independently located regional events.
- Measure notification delivery end-to-end on real devices.

## Deployment and public-warning status

- PR #25 remains draft-only, not merged and not deployed.
- No public-warning thresholds or authorization were changed.
- The remaining external and field-validation items cannot be closed by source-code changes alone. Until they pass, Marmara Pulse is an experimental seismic-data research system, not a certified public earthquake early-warning service.
