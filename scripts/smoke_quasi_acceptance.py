"""Real-data Phase 2C acceptance, controlled sensitivity, and resource evidence.

Synthetic tests live in tests/. This command requires verified archived GFS and
original fire files. Scientific outputs are isolated, never copied into Pages.
"""
import argparse,copy,gzip,hashlib,json,subprocess,tempfile,time
from pathlib import Path
from smoke_pipeline import load,adapt_events,adapt_wind,atomic_json,timestamp,validate_output
from smoke_gaussian import PARAMETERS,QUASI_PARAMETERS,normalize_output,run_engine
from smoke_meteorology import engine_met

def verify(data,engine,output,full=False):
 folder=data/'smoke/history/september-6-9';wind=load(folder/'meteo.json.gz');met=load(folder/'meteo-quasi3d.json.gz');ref=timestamp('2026-09-08T12:00:00Z')
 if wind['model_run_time']!='2026-09-05T00:00:00Z' or met['run']!=wind['model_run_time']:raise ValueError('Acceptance needs original event GFS model run')
 original=load(folder/'phase2b-manifest.json');expected=next(f for f in original['frames'] if f['valid_time_utc']=='2026-09-08T12:00:00Z')
 params=copy.deepcopy(QUASI_PARAMETERS)
 cases=[('phase2b_baseline',dict(PARAMETERS),0,ref),('quasi_reference',params,0,ref)]
 if full:
  for name,change in [('H5',dict(injection_height_agl_m=5.)),('H100',dict(injection_height_agl_m=100.)),('H500',dict(injection_height_agl_m=500.)),('Kz0.1',dict(kz_m2_s=.1)),('Kz10',dict(kz_m2_s=10.)),('multilevel_H30',dict(transport='multilevel_horizontal_transport')),('multilevel_H500',dict(transport='multilevel_horizontal_transport',injection_height_agl_m=500.)),('dry',dict(dry_velocity_m_s=.001)),('wet',dict(wet_enabled=True)),('dry_and_wet',dict(dry_velocity_m_s=.001,wet_enabled=True))]:
   p=copy.deepcopy(params);p['vertical'].update(change);cases.append((name,p,0,ref))
  for name,change in [('Kxy10',dict(kx_m2_s=10.,ky_m2_s=10.)),('Kxy100',dict(kx_m2_s=100.,ky_m2_s=100.)),('grid500',dict(grid_m=500.)),('grid2000',dict(grid_m=2000.)),('cutoff3',dict(cutoff_sigma=3.)),('dt60',dict(integration_dt_seconds=60))]:
   p=copy.deepcopy(params);p.update(change);cases.append((name,p,0,ref))
  cases.extend([('forecast24h',copy.deepcopy(params),24,ref),('forecast72h',copy.deepcopy(params),72,timestamp('2026-09-06T12:00:00Z'))])
 evidence=[];output.mkdir(parents=True,exist_ok=True)
 for name,p,horizon,reference in cases:
  events=[]
  for date in ['2026-09-05','2026-09-06','2026-09-07','2026-09-08']:
   events.extend(e for e in adapt_events(load(data/f'fire/daily/{date}.json')) if e['start']<=reference)
  w=adapt_wind(wind);w['frames']=[f for f in w['frames'] if f['time']<=reference+horizon*3600]
  payload=dict(schema_version=1,reference=reference,mock=False,source_state='ok',dispersion=p,events=events,winds=[w],provenance=dict(code_sha=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),wind_model_run_time=wind['model_run_time'],purpose='actual historical numerical/sensitivity experiment, not original forecast skill',sources_only_at_or_before_reference=True))
  if p['mode']=='quasi_3d_gaussian_puff':
   m=engine_met(met);m['frames']=[f for f in m['frames'] if f['time']<=reference+horizon*3600];payload['meteorology']=[m]
  total_start=time.perf_counter()
  with tempfile.TemporaryDirectory(prefix='quasi-acceptance-') as directory:
   tmp=Path(directory);atomic_json(tmp/'input.json',payload)
   command=[str(engine.resolve()),'--input',str(tmp/'input.json'),'--state',str(tmp/'state.bin'),'--output',str(tmp/'result')]
   try:
    measured=run_engine(command);post=time.perf_counter();normalize_output(tmp/'result');m=validate_output(tmp/'result');post=time.perf_counter()-post
   except (RuntimeError,ValueError) as error:
    # A high injection outside bounded profile coverage must fail closed.
    # Every other scenario is a required numerical gate, not a soft failure.
    if name!='multilevel_H500' or 'missing meteorology' not in str(error):raise
    evidence.append(dict(name=name,status='blocked_not_published',reason=str(error)[-2000:],parameters=p));continue
   if m['available_hours']!=horizon:raise ValueError('Acceptance forecast coverage mismatch')
   f=m['frames'][0]
   if name in ('phase2b_baseline','quasi_reference'):
    if f['active_puffs']!=1346:raise ValueError('Phase 2B active-puff baseline not reproduced')
    for key in ['released_kg','airborne_kg','exported_kg']:
     if abs(f['mass_balance'][key]-expected['mass_balance'][key])>1e-5:raise ValueError('Phase 2B mass baseline changed: '+key)
    if abs(f['mass_loading_stats']['maximum_kg_km2']-33.884317251709085)>1e-7:raise ValueError('Phase 2B peak not reproduced')
   if name=='quasi_reference':
    polygons=load(tmp/'result'/f['concentration_path'])
    if not polygons['features']:raise ValueError('Actual surface concentration must reach display threshold in acceptance')
    checksum=hashlib.sha256((tmp/'state.bin').read_bytes()).hexdigest();run_engine(command)
    if checksum!=hashlib.sha256((tmp/'state.bin').read_bytes()).hexdigest():raise ValueError('Nonempty quasi-3D checkpoint changed on identical restart')
   sizes={};bands=0
   for frame in m['frames']:
    for key in ['concentration_path','mass_loading_path','raster_path']+(['surface_raster_path'] if m['concentration_available'] else []):
     raw=(tmp/'result'/frame[key]).read_bytes();sizes[key]=sizes.get(key,0)+len(gzip.compress(raw,mtime=0))
    bands+=len(load(tmp/'result'/frame['concentration_path'])['features'])
   evidence.append(dict(name=name,status='implemented_and_verified_numerically',parameters=p,reference_time_utc=m['reference_time_utc'],forecast_hours=m['available_hours'],frames=len(m['frames']),active_puffs_max=max(f['active_puffs'] for f in m['frames']),meteorological_grid_points=2385,meteorological_variables=19 if m['concentration_available'] else 2,raster_cells=f['mass_loading_stats']['shape'][0]*f['mass_loading_stats']['shape'][1],rust_measurement=measured,python_postprocessing_seconds=post,total_pipeline_seconds=time.perf_counter()-total_start,gzip_bytes=sizes,concentration_bands_across_frames=bands,frame0_mass_balance=f['mass_balance'],last_mass_balance=m['frames'][-1]['mass_balance'],mass_loading_stats=f['mass_loading_stats'],surface_stats=f.get('concentration_stats'),peak_surface_ugm3=max((f.get('concentration_stats',{}).get('maximum_ugm3',0) for f in m['frames'])),maximum_mass_residual_kg=max(abs(f['mass_balance']['residual_kg']) for f in m['frames'])))
  print(json.dumps(dict(verified_scenario=name,frames=horizon+1)),flush=True)
 result=dict(mock=False,acceptance_utc='2026-09-08T12:00:00Z',wind_model_run_time=wind['model_run_time'],scientific_validation='pending_time_averaging_background_separation_and_observational_validation',meteorological_source='actual archived GFS; no current weather substituted',cases=evidence)
 atomic_json(output/'benchmark.json',result);return result

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--data',type=Path,default=Path('web/data'));p.add_argument('--engine',type=Path,default=Path('wildfire_smoke_engine/target/release/wildfire_smoke_engine'));p.add_argument('--output',type=Path,default=Path('.private/quasi-verification'));p.add_argument('--full',action='store_true');a=p.parse_args();verify(a.data,a.engine,a.output,a.full)
