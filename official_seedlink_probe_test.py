import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).with_name("official-seedlink-probe.py")
SPEC = importlib.util.spec_from_file_location("official_seedlink_probe", MODULE_PATH)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class SeedLinkCatalogueParserTests(unittest.TestCase):
    def test_recursively_collects_nested_station_ids(self):
        catalogue = {
            "seedlink": {
                "software": "SeedLink v3.3",
                "station": [
                    {"id": "KO_SAUV", "description": "Sakarya"},
                    {"id": "KO_MDUB", "description": "Mudurnu"},
                    {"id": "GE_ARPR", "description": "Arapgir"},
                ],
            }
        }
        found = MODULE.collect_station_ids(catalogue)
        self.assertEqual(found, {"KO.SAUV", "KO.MDUB", "GE.ARPR"})

    def test_normalises_network_station_field_pairs(self):
        catalogue = {
            "stations": [
                {"network": "KO", "station_code": "UVEZ"},
                {"network_code": "KO", "station": "BOLI"},
            ]
        }
        found = MODULE.collect_station_ids(catalogue)
        self.assertEqual(found, {"KO.UVEZ", "KO.BOLI"})

    def test_connected_provider_without_target_packets_is_not_live_success(self):
        self.assertFalse(MODULE.has_decoded_target_packets({"providers": [{"connected": True, "rawPacketCount": 0}]}))
        self.assertTrue(MODULE.has_decoded_target_packets({"providers": [{"connected": True, "rawPacketCount": 2}]}))

    def test_earthscope_tls_port_is_present_in_provider_matrix(self):
        self.assertTrue(any(p["host"] == "rtserve.earthscope.org" and p["port"] == 18500 for p in MODULE.PROVIDERS))
        self.assertTrue(any(p["host"] == "rtserve.earthscope.org" and p["port"] == 18000 for p in MODULE.PROVIDERS))

    def test_filters_catalogue_to_explicit_region_allowlist(self):
        allowed = {"KO.SAUV", "KO.UVEZ", "KO.BOLI"}
        catalogue = {
            "station": [
                {"id": "KO_SAUV"},
                {"id": "KO_UVEZ"},
                {"id": "GE_ARPR"},
                {"id": "KO_BOLI"},
            ]
        }
        found = MODULE.collect_station_ids(catalogue)
        offered = sorted(found & allowed)
        self.assertEqual(offered, ["KO.BOLI", "KO.SAUV", "KO.UVEZ"])


if __name__ == "__main__":
    unittest.main()
