# Marmara Pulse — KOERI FDSN archive feed

## Scope

The station data path now has two independent modes:

- **SeedLink live:** unchanged. Its existing freshness and admission limits remain intact.
- **FDSN archive:** a separate background poller for two allowlisted KOERI stations. It is delayed waveform data for display and data-quality inspection only; it is not real-time and must not be treated as an early-warning input.

## Focus stations

| Station | Location | Channel preference | Instrument / unit note |
|---|---|---|---|
| KO.GOYN | Göynük, Bolu | HNZ | 100 Hz strong-motion accelerometer; acceleration data |
| KO.UVEZ | Cumayeri, Düzce | HHZ | 100 Hz broadband velocity record; StationXML response correction and velocity-to-acceleration conversion are required |

The server discovers the active channel and response metadata from FDSN rather than trusting a hard-coded channel if the preferred channel is unavailable. Only the vertical Z component is selected.

## Retrieval and validation

- Metadata providers: EIDA Federator, EarthScope, then KOERI EIDA.
- Waveform providers: KOERI EIDA, EIDA Federator, then EarthScope.
- The background worker starts with the service and polls every 15 seconds, querying to a point 20 seconds behind wall-clock time to avoid asking the archive for unpublished newest samples.
- Each packet must match the requested station, have valid coordinates and timestamps, pass the existing StationXML response-correction pipeline, and satisfy the archive-only station allowlist.
- Archive samples older than five minutes are rejected.
- Accepted packets carry `source: "fdsn-archive"`, `delayed: true`, and `realtime: false`.
- The archive engine is separate from the live SeedLink engine. Archive packets are not broadcast as station trigger candidates and do not count toward live station readiness.

## Important limitations

FDSN data availability and publication latency are provider-dependent. A station metadata record does not prove that a waveform is currently arriving. The health endpoint reports archive feeds only after a real MiniSEED response has been decoded, calibrated, and admitted. If a provider is unavailable, the UI must show a failed/waiting state rather than a synthetic live state.

The GFZ/AFAD 2Q network (Büyükada and Sivriada) is a promising separate archive source, but it is not configured as a fallback while GEOFON reports an archive waveform service issue. AFAD TDVMS is an institutional data-request route, not assumed to be an unauthenticated public live-waveform API.

## Verification

Run:

```sh
npm test
```

The policy tests verify that archive admission accepts only KO.GOYN and KO.UVEZ for at most five minutes, while the original SeedLink live-data policy remains unchanged.
