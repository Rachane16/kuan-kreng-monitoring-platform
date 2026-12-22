"""Software contracts, not calibration or scientific model validation."""
import sys,unittest,json,gzip,math
from pathlib import Path
from datetime import datetime,timezone
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from unified_common import cell_area,flux_mass,load
from thailand_air import cells
from thailand_fire import parse
from shapely.geometry import box,shape

class UnifiedContracts(unittest.TestCase):
 def test_geodesic_flux_accounting(self):
  self.assertGreater(cell_area(100,6,.1),cell_area(100,20,.1))
  self.assertAlmostEqual(flux_mass(1e-9,100,15,.1,86400),1e-9*cell_area(100,15,.1)*86400)
  self.assertEqual(flux_mass(0,100,15,.1,86400),0)
  for v in [float('nan'),-1]:
   with self.assertRaises(ValueError):flux_mass(v,100,15,.1,86400)
 def test_partial_boundary_cells_and_area(self):
  boundary=box(99.91,13.91,100.09,14.09);features=cells(boundary)
  self.assertTrue(features)
  for feature in features:
   self.assertTrue(boundary.covers(shape(feature['geometry'])))
   self.assertGreater(feature['properties']['overlap_m2'],0)
 def test_firms_utc_thai_day_and_deduplication(self):
  text='latitude,longitude,acq_date,acq_time,frp,confidence,satellite,instrument\n14,100,2026-12-01,1815,0,n,N20,VIIRS\n14,100,2026-12-01,1815,0,n,N20,VIIRS\n'
  rows=parse(text,'NOAA-20',box(97,5,106,21));self.assertEqual(len(rows),1);p=rows[0]['properties'];self.assertEqual(p['thai_date'],'2026-12-02');self.assertEqual(p['frp_mw'],0);self.assertEqual(p['acquired_utc'],'2026-12-01T18:15:00Z')
 def test_real_cams_products_are_distinct_and_synchronous(self):
  path=Path('web/data/thailand/cams.json.gz')
  if not path.exists():self.skipTest('Optional real snapshot absent')
  data=load(path);self.assertFalse(data['mock']);et=data['products']['cams_et_pm25'];direct=data['products']['cams_direct_pm25'];aod=data['products']['cams_aod550']
  self.assertEqual(len(et['frames']),97);self.assertEqual([f['valid_time_utc'] for f in et['frames']],[f['valid_time_utc'] for f in direct['frames']]);self.assertEqual(aod['unit'],'dimensionless');self.assertNotEqual(et['frames'][0]['cells'],direct['frames'][0]['cells'])
 def test_real_weather_domain_and_source_times(self):
  path=Path('web/data/thailand/wind/index.json')
  if not path.exists():self.skipTest('Optional real snapshot absent')
  data=load(path);self.assertFalse(data['mock']);self.assertIn(data['domain'],[[90,0,112,26],[90,-12,142,26]])
  for record in data['runs']:
   field=load(path.parent.parent/record['path']);self.assertEqual(len(field['latitudes']),int((data['domain'][3]-data['domain'][1])/.25)+1);self.assertEqual(len(field['longitudes']),int((data['domain'][2]-data['domain'][0])/.25)+1)
   run=datetime.fromisoformat(field['model_run_time'].replace('Z','+00:00')).timestamp()
   for frame in field['frames']:self.assertEqual(datetime.fromisoformat(frame['valid_time'].replace('Z','+00:00')).timestamp(),run+frame['forecast_hour']*3600)
 def test_real_massless_trajectories_have_no_invented_mass(self):
  root=Path('web/data/thailand/smoke');path=root/'manifest.json'
  if not path.exists():self.skipTest('Optional real smoke snapshot absent')
  manifest=load(path);self.assertFalse(manifest['mock']);self.assertEqual(len(manifest['frames']),73)
  for frame in [manifest['frames'][0],manifest['frames'][-1]]:
   features=load(root/frame['trajectory_path'])['features'];self.assertLessEqual(len(features),128)
   for feature in features:
    p=feature['properties'];self.assertEqual(p['quantity'],'massless_trajectory');self.assertNotIn('mass_kg',p);self.assertEqual(len(p['point_times_utc']),len(feature['geometry']['coordinates']));self.assertLessEqual(p['point_times_utc'][-1],frame['valid_time_utc'])
 def test_real_surface_manifest_remains_separate_from_ambient(self):
  path=Path('web/data/thailand/smoke/manifest.json')
  if not path.exists() or not load(path).get('concentration_available'):self.skipTest('Quantitative real output not published')
  manifest=load(path);self.assertEqual(manifest['physics']['vertical']['receptor_height_agl_m'],2);self.assertEqual(manifest['output_grid_m'],5000)
  for frame in manifest['frames']:
   balance=frame['mass_balance'];self.assertLess(abs(balance['residual_kg']),max(1,balance['released_kg'])*1e-7)
   fc=load(path.parent/frame['concentration_path']);self.assertTrue(fc['bands_exclusive'])
   for feature in fc['features']:
    p=feature['properties'];self.assertEqual(p['quantity'],'source_specific_surface_smoke_pm25');self.assertEqual(p['unit'],'ug/m3');self.assertNotIn('aqi_level',p);self.assertTrue(shape(feature['geometry']).is_valid)
if __name__=='__main__':unittest.main()
