import importlib.util
from pathlib import Path
import tempfile
import unittest
import copy
import json

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('smoke_pipeline',ROOT/'scripts/smoke_pipeline.py')
smoke=importlib.util.module_from_spec(spec);spec.loader.exec_module(smoke)


class SmokeAdapterTests(unittest.TestCase):
    def test_real_positive_fire_uses_all_fuels_once(self):
        day=smoke.load(ROOT/'web/data/fire/daily/2026-09-09.json')
        events=smoke.adapt_events(day)
        self.assertEqual(len(events),5)
        self.assertAlmostEqual(sum(e['mass_kg'] for e in events),day['by_source']['ALL']['emission_kg'],places=7)
        self.assertAlmostEqual(sum(e['mass_kg'] for e in events),5291.15,places=2)
        self.assertTrue(all(99<e['lon']<101 and 7<e['lat']<9 for e in events))

    def test_repeated_all_grid_rejected(self):
        day=smoke.load(ROOT/'web/data/fire/daily/2026-09-09.json')
        day['by_source']['ALL']['cells']['features']*=2
        with self.assertRaises(ValueError):smoke.adapt_events(day)

    def test_native_noaa_axes_and_units(self):
        wind=smoke.load(ROOT/'web/data/air/wind_gfs.json');w=smoke.adapt_wind(wind)
        self.assertEqual(len(w['frames']),73)
        self.assertEqual((len(w['latitudes']),len(w['longitudes'])),(25,21))
        self.assertEqual(w['frames'][0]['u'],wind['frames'][0]['u'])
        wind['unit']='km/h'
        with self.assertRaises(ValueError):smoke.adapt_wind(wind)

    def test_current_partial_not_no_fire(self):
        with tempfile.TemporaryDirectory() as tmp:
            ref=smoke.timestamp('2026-11-30T15:00:00Z')
            inp,archive,hotspots=smoke.prepare(ROOT/'web/data',Path(tmp),ref,'verified-code-sha')
            self.assertEqual(inp['source_state'],'partial')
            self.assertFalse(inp['mock'])
            self.assertEqual(inp['events'],[])
            self.assertEqual(len(archive),1)

    def test_dates_require_timezone(self):
        with self.assertRaises(ValueError):smoke.timestamp('2026-11-30T15:00:00')

