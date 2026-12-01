"""Audit actual public cases and prepare station pairing without claiming skill."""
import argparse,csv,hashlib,json,math,subprocess
from datetime import datetime,timezone
from pathlib import Path
from pyproj import Transformer
from smoke_pipeline import load,validate_output,atomic_json
from smoke_meteorology import engine_met

def audit(data,output,baseline='a0eb71a667ea5342c38a14a27c275448b70f048b'):
 output.mkdir(parents=True,exist_ok=True);cases=[];pairs=[]
 stations=load(data/'stations/index.json')['stations']
 transform=Transformer.from_crs('EPSG:4326','+proj=laea +lat_0=8 +lon_0=100 +R=6371008.8 +units=m +no_defs',always_xy=True)
 for folder in sorted((data/'smoke/history').iterdir()):
  if not (folder/'manifest.json').exists():continue
  m=validate_output(folder);met=load(folder/'meteo-quasi3d.json.gz');engine_met(met)
  assert m['concentration_available'] and not m['mock'] and len(m['frames'])==73
  old=json.loads(subprocess.check_output(['git','show',f'{baseline}:web/data/smoke/history/{folder.name}/manifest.json']))
  assert load(folder/'phase2b-manifest.json')==old
  for old_frame in old['frames']:
   for key in ['trajectory_path','concentration_path','mass_loading_path','raster_path']:
    assert (folder/old_frame[key]).exists(), 'Missing preserved Phase2B product'
  verified_hashes={}
  for date,digest in m['provenance']['emission_files_sha256'].items():
   p=data/f'fire/daily/{date}.json';raw=p.read_bytes()
   original=subprocess.check_output(['git','show',f'{baseline}:web/data/fire/daily/{date}.json'])
   assert hashlib.sha256(raw).hexdigest()==digest==hashlib.sha256(original).hexdigest()
   verified_hashes[date]=digest
  wind_original=subprocess.check_output(['git','show',f'{baseline}:web/data/smoke/history/{folder.name}/meteo.json.gz'])
  assert wind_original==(folder/'meteo.json.gz').read_bytes()
  nonempty=0;positive=0;observed=0
  for frame in m['frames']:
   r=load(folder/frame['surface_raster_path']);assert r['unit']=='ug/m3'
   fc=load(folder/frame['concentration_path']);nonempty+=bool(fc['features']);positive+=frame['concentration_stats']['maximum_ugm3']>0
   stamp=frame['valid_time_utc'];day=(data/'stations/daily'/f'{stamp[:10]}.json')
   # The provider files use Thai dates; look on both adjacent dates for exact UTC interval ends.
   records=[]
   for p in (data/'stations/daily').glob('*.json'):
    if abs((datetime.fromisoformat(p.stem)-datetime.fromisoformat(stamp[:10])).days)<=1:
     records.extend(h for h in load(p)['hours'] if h['end_utc']==stamp)
   record=records[0] if records else None
   ny,nx=r['shape'];x0,y0=r['origin_cell_corner_m'];spacing=r['grid_resolution_m']
   for station in stations:
    lat,lon=station['coordinate'];x,y=transform.transform(lon,lat);ix,iy=math.floor((x-x0)/spacing),math.floor((y-y0)/spacing)
    prediction=r['values'][iy*nx+ix] if 0<=iy<ny and 0<=ix<nx else None
    observation=record['values'].get(station['id']) if record else None
    observed+=observation is not None
    pairs.append(dict(case=folder.name,valid_time_utc=stamp,station_id=station['id'],station_name=station['name'],lon=lon,lat=lat,model_cell_mean_instantaneous_ugm3=prediction,observed_ambient_hour_mean_ugm3=observation,observation_interval_start_utc=record['start_utc'] if record else '',observation_interval_end_utc=record['end_utc'] if record else '',comparison_status='not_skill_metric_instantaneous_vs_hourly_and_background_not_separated',model_grid_m=spacing))
  cases.append(dict(case=folder.name,code_sha=m['provenance']['code_sha'],run=m['active_run_id'],frames=len(m['frames']),nonempty_surface_frames=nonempty,positive_surface_frames=positive,station_observation_pairs=observed,source_files_sha256=verified_hashes,phase2b_sources_and_wind_byte_identical=True,original_phase2b_run_retained=old['active_run_id'],gfs_model_run=met['run'],gfs_hours=len(met['frames']),gfs_field_records=sum(len(f['fields']) for f in met['frames']),gfs_measurement=met['measurement'],rust_measurement=m['runtime_measurement'],python_postprocessing_seconds=m.get('python_postprocessing_seconds'),max_active_puffs=max(f['active_puffs'] for f in m['frames']),max_surface_ugm3=max(f['concentration_stats']['maximum_ugm3'] for f in m['frames']),max_mass_residual_kg=max(abs(f['mass_balance']['residual_kg']) for f in m['frames'])))
 assert len(cases)==5 and sum(c['frames'] for c in cases)==365, 'Incomplete historical release'
 with (output/'phase2c-station-pairing.csv').open('w',newline='',encoding='utf-8-sig') as stream:
  writer=csv.DictWriter(stream,fieldnames=list(pairs[0]));writer.writeheader();writer.writerows(pairs)
 result=dict(audited_at_utc=datetime.now(timezone.utc).isoformat(),mock=False,baseline_ref=baseline,cases=cases,total_frames=sum(c['frames'] for c in cases),web_bytes=sum(p.stat().st_size for p in data.parent.rglob('*') if p.is_file()),station_pairing_rows=len(pairs),station_observations_available=sum(c['station_observation_pairs'] for c in cases),skill_metrics_published=False,observational_validation='pending_time_averaging_background_separation_and_independent_validation')
 atomic_json(output/'phase2c-data-audit.json',result);print(json.dumps({k:v for k,v in result.items() if k!='cases'}));return result

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--data',type=Path,default=Path('web/data'));p.add_argument('--output',type=Path,default=Path('docs'));p.add_argument('--baseline',default='a0eb71a667ea5342c38a14a27c275448b70f048b');a=p.parse_args();audit(a.data,a.output,a.baseline)
