import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from unified_common import DOMAINS
from thailand_fire import parse
from thailand_smoke import representative_sources
from shapely.geometry import box

class SeaSmokeDomain(unittest.TestCase):
 def test_country_extent_and_native_weather_budget(self):
  w,s,e,n=DOMAINS['regional']
  self.assertEqual([w,s,e,n],[90,-12,142,26])
  for lon,lat in [(100,15),(101,3),(118,5),(98,3),(110,-7),(135,-4),(140,-9)]:
   self.assertTrue(w<=lon<=e and s<=lat<=n)
  self.assertLessEqual((int((e-w)/.25)+1)*(int((n-s)/.25)+1),40000)
 def test_firms_retains_malaysia_and_southern_eastern_indonesia_without_counting_them_as_thailand(self):
  text='latitude,longitude,acq_date,acq_time,frp,confidence,satellite,instrument\n3,101,2026-12-01,1200,1,n,N20,VIIRS\n-7,110,2026-12-01,1200,2,n,N20,VIIRS\n-4,135,2026-12-01,1200,3,n,N20,VIIRS\n'
  rows=parse(text,'NOAA-20',box(97,5,106,21))
  self.assertEqual(len(rows),3);self.assertTrue(all(not r['properties']['inside_thailand'] for r in rows))
 def test_representative_tracks_are_bounded_and_spatially_distributed(self):
  sources={str(i):dict(lon=100,lat=15) for i in range(200)}
  sources['indonesia']=dict(lon=135,lat=-5);sources['malaysia']=dict(lon=118,lat=5)
  selected=representative_sources(sources)
  self.assertEqual(len(selected),128);self.assertIn('indonesia',selected);self.assertIn('malaysia',selected)
  self.assertEqual(selected,representative_sources(dict(reversed(list(sources.items())))))
