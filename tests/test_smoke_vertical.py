import copy,json,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import smoke_meteorology as M
import smoke_gaussian as G
sys.path.pop(0)

class MeteorologySelectionTests(unittest.TestCase):
 def test_instantaneous_prate_chosen_without_averaged_or_accumulated_shortcut(self):
  index='1:10:d=2026090500:PRATE:surface:48 hour fcst:\n2:30:d=2026090500:PRATE:surface:42-48 hour ave fcst:\n3:50:d=2026090500:APCP:surface:42-48 hour acc fcst:\n4:70:d=2026090500:TMP:surface:48 hour fcst:'
  self.assertEqual(M.select_records(index,['prate']),{'prate':(10,29)})
  with self.assertRaises(ValueError):M.select_records(index.replace('48 hour fcst:','42-48 hour ave fcst:',1),['prate'])
 def test_duplicate_missing_and_unbounded_inventory_refused(self):
  with self.assertRaises(ValueError):M.select_records('1:10:d=x:HPBL:surface:anl:', ['hpbl'])
  with self.assertRaises(ValueError):M.select_records('1:10:d=x:HPBL:surface:anl:\n2:30:d=x:HPBL:surface:anl:\n3:50:d=x:TMP:surface:anl:', ['hpbl'])
 def test_global_200_response_is_not_accepted_as_a_byte_range(self):
  from unittest.mock import patch,MagicMock
  response=MagicMock();response.__enter__.return_value=response;response.status_code=200;response.headers={}
  with patch('smoke_meteorology.requests.get',return_value=response),patch('smoke_meteorology.time.sleep'):
   with self.assertRaises(ValueError):M.bounded_get('https://example.invalid/never-requested',10,29)
 def test_truncated_grib_is_rejected_before_decoding(self):
  with self.assertRaises(ValueError):M.decode(b'not a GRIB',0,0,['hpbl'],'test',None)
 def test_unverified_met_never_adapted(self):
  with self.assertRaises(ValueError):M.engine_met(dict(verified=False))
 def test_partial_json_cache_can_continue_with_fresh_grib_axes(self):
  import tempfile,gzip
  from unittest.mock import patch,MagicMock
  run=1797076800;axes=([0.,.25],[90.,90.25]);fields={k:[1.,1.,1.,1.] for k in ['u10','v10','hpbl']};record={'hpbl':{'retrieved_at':'2026-12-12T12:00:00Z'}}
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);value=dict(run=M.iso(run),lead=0,axes=axes,fields=fields,records=record);(root/'f000.json.gz').write_bytes(gzip.compress(json.dumps(value).encode()))
   response=MagicMock();response.__enter__.return_value=response;response.url='unit-test';response.iter_content.return_value=[b'unit-test-bytes']
   with patch.object(M.requests,'get',return_value=response),patch.object(M,'decode',return_value=(fields,record,axes)),patch.object(M.time,'sleep'):
    met,wind=M.acquire_current(run,run+3600,root,bounds=(90.,0.,90.25,.25),horizon=0)
   self.assertEqual(len(wind['frames']),2);self.assertEqual(met['latitudes'],[0.,.25]);self.assertEqual(wind['frames'][1]['u'],[1.,1.,1.,1.])
 def test_baseline_configuration_is_declared_not_calibrated(self):
  self.assertEqual(G.QUASI_PARAMETERS['mode'],'quasi_3d_gaussian_puff')
  self.assertEqual(G.VERTICAL['declaration'],'experimental_sensitivity_not_calibrated')
  self.assertFalse(G.VERTICAL['wet_enabled']);self.assertEqual(G.VERTICAL['dry_velocity_m_s'],0)
  self.assertEqual(G.VERTICAL['boundary'],'ground_reflection')
 def test_concentration_units_receptor_and_thresholds(self):
  frame=dict(valid_time_utc='2026-09-08T12:00:00Z',forecast_hour=48)
  fc=dict(type='FeatureCollection',features=[dict(geometry=dict(type='Polygon',coordinates=[[[100,8],[100.01,8],[100,8.01],[100,8]]]),properties=dict(valid_time_utc=frame['valid_time_utc'],forecast_hour=48,concentration_band=2,concentration_lower_ugm3=5.,concentration_upper_ugm3=15.,unit='ug/m3',quantity='source_specific_surface_smoke_pm25',receptor_height_agl_m=2))])
  self.assertEqual(len(G.validate_polygon(fc,frame,True)),1)
  for key,value in [('unit','kg/km2'),('quantity','total_ambient_pm25'),('concentration_lower_ugm3',0),('forecast_hour',0)]:
   bad=copy.deepcopy(fc);bad['features'][0]['properties'][key]=value
   with self.assertRaises(ValueError):G.validate_polygon(bad,frame,True)
