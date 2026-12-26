#!/usr/bin/env python3
"""Independent live-stream check using EarthScope's official SeedLink client."""
from __future__ import annotations

import json
import os
import re
import time
import traceback
from pathlib import Path
from datetime import datetime, timezone
from typing import Any

from seedlink_client import SeedLink

TARGETS = [
    "KO.BOLI", "KO.GERE", "KO.GOYN", "KO.MDUB",
    "KO.RUZG", "KO.SAUV", "KO.UVEZ", "KO.YUVA",
]
PROVIDERS = [
    {"name": "ORFEUS ODC", "host": "eida.orfeus-eu.org", "port": 18000},
    {"name": "EarthScope TLS", "host": "rtserve.earthscope.org", "port": 18500},
    {"name": "EarthScope TCP", "host": "rtserve.earthscope.org", "port": 18000},
    {"name": "GEOFON", "host": "geofon.gfz.de", "port": 18000},
]
WINDOW_SECONDS = float(os.getenv("OFFICIAL_PROBE_WINDOW_SECONDS", "15"))
IO_TIMEOUT_SECONDS = float(os.getenv("OFFICIAL_PROBE_IO_TIMEOUT_SECONDS", "4"))
OUTPUT = os.getenv("OUTPUT_FILE", "official-seedlink-client-report.json")
CAPTURE_DIR = Path(os.getenv("CAPTURE_DIR", "seedlink-captures"))


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalise(value: Any) -> str:
    text = str(value or "").strip().upper().replace(".", "_")
    match = re.search(r"\b([A-Z0-9]{1,8})_([A-Z0-9]{1,8})\b", text)
    return f"{match.group(1)}.{match.group(2)}" if match else ""


def collect_station_ids(value: Any, found: set[str] | None = None) -> set[str]:
    found = set() if found is None else found
    if isinstance(value, dict):
        direct = value.get("id") or value.get("station_id") or value.get("stationID")
        if direct:
            station_id = normalise(direct)
            if station_id:
                found.add(station_id)
        network = value.get("network") or value.get("network_code") or value.get("net")
        station = value.get("station_code") or value.get("station") or value.get("code") or value.get("name")
        if isinstance(station, str) and isinstance(network, str):
            station_id = normalise(f"{network}_{station}")
            if station_id:
                found.add(station_id)
        for item in value.values():
            collect_station_ids(item, found)
    elif isinstance(value, list):
        for item in value:
            collect_station_ids(item, found)
    return found


def probe(provider: dict[str, Any]) -> dict[str, Any]:
    result: dict[str, Any] = {
        "provider": provider["name"],
        "host": provider["host"],
        "port": provider["port"],
        "startedAt": utc_now(),
        "connected": False,
        "protocol": None,
        "serverId": None,
        "organization": None,
        "infoStationsReceived": False,
        "catalogueStationCount": None,
        "targetStationsOffered": [],
        "subscribedStations": [],
        "packets": [],
        "errors": [],
        "rawPacketCount": 0,
        "capturedRecords": [],
    }
    client: SeedLink | None = None
    try:
        client = SeedLink(
            provider["host"],
            port=provider["port"],
            timeout=IO_TIMEOUT_SECONDS,
            idle_timeout=None,
            reconnect_delay=1,
            clientname="marmara-pulse-official-probe",
            clientversion="1.0",
        )
        client.connect()
        result["connected"] = True
        result["protocol"] = str(client.protocol)
        result["serverId"] = client.server_id
        result["organization"] = client.organization

        target_ids: list[str] = []
        try:
            catalogue = client.info_dict("STATIONS")
            result["infoStationsReceived"] = True
            result["catalogue"] = catalogue
            found = collect_station_ids(catalogue)
            # Some providers return a compact station catalogue whose IDs appear
            # in arbitrary nested string fields; the raw catalogue is retained
            # so an operator can inspect any schema that is not auto-recognised.
            compact = json.dumps(catalogue, ensure_ascii=False).upper()
            for station in TARGETS:
                station_key = station.replace(".", "_")
                if station in found or station_key in compact or station in compact:
                    target_ids.append(station)
            result["catalogueStationCount"] = len(found)
            nested_stations = catalogue.get("seedlink", {}).get("station", []) if isinstance(catalogue, dict) else []
            result["catalogueRawStationCount"] = len(nested_stations) if isinstance(nested_stations, list) else 0
        except Exception as exc:
            result["errors"].append("INFO STATIONS: " + repr(exc))
            # The official client still lets us make direct, allowlist-only
            # requests when a provider omits its catalogue response.
            target_ids = TARGETS.copy()

        result["targetStationsOffered"] = target_ids
        if not target_ids:
            result["note"] = "Sağlayıcının istasyon kataloğunda hedef istasyon bulunamadı."
            result["completedAt"] = utc_now()
            return result

        for station in target_ids:
            client.add_stream(station.replace(".", "_"))
            result["subscribedStations"].append(station)

        packets = client.collect(reconnect=False)
        deadline = time.monotonic() + WINDOW_SECONDS
        while time.monotonic() < deadline:
            try:
                packet = next(packets)
            except StopIteration:
                break
            except Exception as exc:
                # A read timeout can occur while the stream is quiet. Continue
                # until the full observation window expires.
                if "timed out" in str(exc).lower() or "timeout" in str(exc).lower():
                    continue
                result["errors"].append("collect: " + repr(exc))
                break
            received_at = time.time()
            try:
                started = time.perf_counter()
                record = packet.record()
                processing_ms = (time.perf_counter() - started) * 1000
                sample_end_s = float(record.endtime_seconds)
                age_ms = (received_at - sample_end_s) * 1000
                if packet.station_id == "KO_MDUB":
                    source_parts = str(record.sourceid).split("_")
                    channel_code = "".join(source_parts[-3:]) if len(source_parts) >= 3 else "UNK"
                    CAPTURE_DIR.mkdir(parents=True, exist_ok=True)
                    capture_path = CAPTURE_DIR / f"KO_MDUB_{channel_code}.mseed"
                    with capture_path.open("ab") as capture:
                        capture.write(packet.payload)
                    result["capturedRecords"].append({
                        "file": str(capture_path),
                        "channel": channel_code,
                        "sequence": packet.seqnum,
                        "bytes": len(packet.payload),
                        "sampleCount": int(record.samplecnt)
                    })
                result["packets"].append({
                    "station": packet.station_id,
                    "sequence": packet.seqnum,
                    "format": packet.payload_format,
                    "sourceId": record.sourceid,
                    "startTime": record.starttime_str(),
                    "sampleEndTime": record.endtime_str(),
                    "sampleRateHz": float(record.samprate),
                    "sampleCount": int(record.samplecnt),
                    "encoding": record.encoding_str(),
                    "dataAgeMsAtReceive": round(age_ms, 2),
                    "decodeProcessingMs": round(processing_ms, 3),
                    "receivedAt": datetime.fromtimestamp(received_at, timezone.utc).isoformat(),
                })
            except Exception as exc:
                result["errors"].append("MiniSEED decode: " + repr(exc))
        result["rawPacketCount"] = len(result["packets"])
        if result["packets"]:
            ages = [p["dataAgeMsAtReceive"] for p in result["packets"]]
            result["minDataAgeMs"] = min(ages)
            result["maxDataAgeMs"] = max(ages)
            result["medianDataAgeMs"] = sorted(ages)[len(ages) // 2]
    except Exception as exc:
        result["errors"].append("connection: " + repr(exc))
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass
    result["completedAt"] = utc_now()
    return result


def probe_with_retries(
    provider: dict[str, Any],
    max_attempts: int = 2,
    probe_fn=None,
    sleep_fn=time.sleep,
) -> dict[str, Any]:
    """Retry transient disconnects and quiet target feeds once; preserve each attempt."""
    runner = probe if probe_fn is None else probe_fn
    attempt_history: list[dict[str, Any]] = []
    final_result: dict[str, Any] = {}
    attempts = max(1, min(3, int(max_attempts)))
    for attempt_number in range(1, attempts + 1):
        result = runner(provider)
        final_result = result
        attempt_history.append({
            "attempt": attempt_number,
            "connected": bool(result.get("connected")),
            "targetStationsOffered": list(result.get("targetStationsOffered") or []),
            "rawPacketCount": int(result.get("rawPacketCount", 0) or 0),
            "errors": list(result.get("errors") or []),
            "startedAt": result.get("startedAt"),
            "completedAt": result.get("completedAt"),
        })
        if int(result.get("rawPacketCount", 0) or 0) > 0:
            break
        # No target in a successfully received station catalogue is not a transient
        # transport fault; repeating it would add load without improving evidence.
        if result.get("connected") and not result.get("targetStationsOffered"):
            break
        if attempt_number < attempts:
            sleep_fn(min(3, attempt_number))
    final_result["attemptCount"] = len(attempt_history)
    final_result["attemptHistory"] = attempt_history
    final_result["rawPacketCount"] = max(
        (item["rawPacketCount"] for item in attempt_history),
        default=0
    )
    return final_result


def has_decoded_target_packets(report: dict[str, Any]) -> bool:
    return any(int(item.get('rawPacketCount', 0) or 0) > 0 for item in report.get('providers', []))


def main() -> int:
    report = {
        "name": "Independent EarthScope SeedLink Python client verification",
        "client": "EarthScope/seedlink-client",
        "targets": TARGETS,
        "windowSeconds": WINDOW_SECONDS,
        "startedAt": utc_now(),
        "providers": [],
    }
    max_attempts = max(1, min(3, int(os.getenv('OFFICIAL_PROBE_MAX_ATTEMPTS', '2'))))
    for provider in PROVIDERS:
        report["providers"].append(probe_with_retries(provider, max_attempts=max_attempts))
    report["summary"] = {
        "providersConnected": sum(1 for item in report["providers"] if item["connected"]),
        "providersWithTargetStations": sum(1 for item in report["providers"] if item["targetStationsOffered"]),
        "providersWithDecodedPackets": sum(1 for item in report["providers"] if item.get("rawPacketCount", 0)),
        "totalDecodedPackets": sum(item["rawPacketCount"] for item in report["providers"]),
        "capturedFiles": sorted({capture["file"] for item in report["providers"] for capture in item.get("capturedRecords", [])}),
        "stationsWithPackets": sorted({
            packet["station"]
            for item in report["providers"]
            for packet in item["packets"]
        }),
    }
    report["completedAt"] = utc_now()
    rendered = json.dumps(report, indent=2, ensure_ascii=False)
    with open(OUTPUT, "w", encoding="utf-8") as handle:
        handle.write(rendered + "\n")
    print(rendered)
    # A reachable server is not enough: require decoded waveform packets from a target station.
    return 0 if has_decoded_target_packets(report) else 1


if __name__ == "__main__":
    raise SystemExit(main())
