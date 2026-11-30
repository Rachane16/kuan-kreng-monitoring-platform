import copy
import importlib.util
import json
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[1]
SPEC=importlib.util.spec_from_file_location('v2_sync',ROOT/'scripts/sync_data.py')
sync=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sync)

class V2ContractTests(unittest.TestCase):
    def setUp(self):
        self.air=json.loads((ROOT/'web/data/air/cams_v2.json').read_text(encoding='utf-8'))
        self.wind=json.loads((ROOT/'web/data/air/wind_gfs.json').read_text(encoding='utf-8'))

    def test_real_snapshots(self):
        self.assertGreaterEqual(sync.validate_cams_v2(self.air)['hours'],97)
        self.assertEqual(sync.validate_wind_v2(self.wind)['hours'],73)

    def test_wrong_air_provenance_times_units_and_weights_rejected(self):
        for mutate in (lambda p:p.update(model_run_time=p['retrieved_at_utc']),
                       lambda p:p['datasets']['cams_direct_pm25'].update(unit='mg/m3'),
                       lambda p:p['datasets']['cams_et_pm25']['hours'].pop(),
                       lambda p:p['grid']['features'][0]['properties'].update(overlap_m2=-1)):
            p=copy.deepcopy(self.air);mutate(p)
            with self.assertRaises(ValueError):sync.validate_cams_v2(p)

    def test_mixed_wind_run_wrong_orientation_and_short_horizon_rejected(self):
        for mutate in (lambda p:p['frames'][1].update(model_run_time='2026-11-29T00:00:00Z'),
                       lambda p:p.update(row_order='north_to_south'),lambda p:p['frames'].pop(),
                       lambda p:p['frames'][0]['u'].pop()):
            p=copy.deepcopy(self.wind);mutate(p)
            with self.assertRaises(ValueError):sync.validate_wind_v2(p)

if __name__=='__main__':unittest.main()
