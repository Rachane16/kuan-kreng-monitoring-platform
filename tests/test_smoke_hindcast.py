import importlib.util
from pathlib import Path
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import smoke_hindcast as H
sys.path.pop(0)


class HistoricalSmokeTests(unittest.TestCase):
    def test_range_selects_only_adjacent_10m_uv(self):
        index='1:0:d=2026090500:TMP:2 m above ground:anl:\n2:100:d=2026090500:UGRD:10 m above ground:anl:\n3:300:d=2026090500:VGRD:10 m above ground:anl:\n4:550:d=2026090500:GUST:surface:anl:'
        self.assertEqual(H.wind_range(index),(100,549))
        with self.assertRaises(ValueError):H.wind_range(index.replace('VGRD','TMP'))
        with self.assertRaises(ValueError):H.wind_range(index.replace('10 m above ground','100 m above ground'))
        with self.assertRaises(ValueError):H.wind_range(index.replace('4:550:','4:9000000:'))

    def test_all_episodes_fit_hourly_native_gfs_and_72h_output(self):
        for model,first,last,preferred in H.EPISODES.values():
            start=H.timestamp(first+'T12:00:00Z');end=H.timestamp(last+'T12:00:00Z')
            self.assertEqual(end-start,72*3600)
            self.assertLessEqual((end-H.timestamp(model+'T00:00:00Z'))/3600,120)
            self.assertTrue(first<=preferred<=last)

    def test_episodes_cover_every_known_positive_historical_fire_day(self):
        positive=[]
        for path in (ROOT/'web/data/fire/daily').glob('*.json'):
            d=H.load(path)
            if d['date']<='2026-09-09' and d['by_source']['ALL']['observation_count']>0:positive.append(d['date'])
        self.assertEqual(len(positive),16)
        for day in positive:
            self.assertTrue(any(first<=day<=last for _,first,last,_ in H.EPISODES.values()),day)

    def test_archive_urls_use_the_historical_run_not_current_date(self):
        url=H.field_url(H.timestamp('2026-09-05T00:00:00Z'),108)
        self.assertEqual(url,'https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.20260905/00/atmos/gfs.t00z.pgrb2.0p25.f108')
