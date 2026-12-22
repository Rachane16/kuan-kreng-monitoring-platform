"""Independent national tracks and GFAS quasi3D state; uses preserved Rust physics."""
import argparse,subprocess,shutil,hashlib,time
from pathlib import Path
from unified_common import load,save,stamp,DOMAINS
from smoke_gaussian import QUASI_PARAMETERS,validate_frame,validate_surface_frame,validate_polygon
from smoke_pipeline import timestamp

def normalize_national_surface(quant):
 """Exact WGS84 set operations, without simplifying/reprojecting national rings.

 Rust has already converted marching-squares vertices into WGS84. Subtracting
 higher superlevels in that native output CRS avoids introducing nonlinear
 inverse-projection seams. This changes neither raster values nor thresholds.
 """
 from shapely.geometry import shape,mapping,box,MultiPolygon
 from shapely.ops import unary_union
 manifest=load(quant/'manifest.json')
 for i,frame in enumerate(manifest['frames']):
  path=quant/frame['concentration_path'];fc=load(path);domain=box(*frame['concentration_stats']['meteorological_bounds']);covered=None;features=[]
  for feature in reversed(fc['features']):
   geometry=shape(feature['geometry'])
   if not geometry.is_valid:raise ValueError('Invalid native WGS84 contour topology')
   geometry=geometry.intersection(domain)
   if covered is not None:geometry=geometry.difference(covered)
   if geometry.is_empty:continue
   if geometry.geom_type=='Polygon':geometry=MultiPolygon([geometry])
   if geometry.geom_type!='MultiPolygon' or not geometry.is_valid:raise ValueError('Invalid exclusive surface topology')
   covered=geometry if covered is None else unary_union([covered,geometry]);features.append(dict(feature,geometry=mapping(geometry)))
  fc.update(features=list(reversed(features)),bands_exclusive=True,geometry_representation='exclusive_isobands',geometry_validation=dict(method='Exact native WGS84 GEOS set difference and domain clip; no simplification, buffering or reprojection',simplification_tolerance_m=0,max_shift_m=0))
  if not features and fc['display_state']=='available':fc['display_state']='below_display_threshold'
  frame['concentration_display_state']=fc['display_state'];validate_polygon(fc,frame,True);save(path,fc)
  if i%12==0:print(f'Exact WGS84 surface topology {i+1}/{len(manifest["frames"])}',flush=True)
 manifest['concentration_gate']=dict(available=True,status='numerical_raster_geometry_gates_passed_pending_observations');save(quant/'manifest.json',manifest)

def validate_national_output(quant):
 normalize_national_surface(quant);manifest=load(quant/'manifest.json')
 if manifest.get('mock') or manifest.get('scientific_mode')!='quasi_3d_gaussian_puff' or not manifest.get('concentration_available') or manifest.get('receptor_height_agl_m')!=2.:raise ValueError('Invalid real surface smoke manifest')
 if manifest.get('units',{}).get('concentration')!='ug/m3' or manifest.get('concentration_gate',{}).get('status')!='numerical_raster_geometry_gates_passed_pending_observations':raise ValueError('Surface concentration publication gate')
 reference=timestamp(manifest['reference_time_utc'])
 for i,frame in enumerate(manifest['frames']):
  if frame['forecast_hour']!=i or timestamp(frame['valid_time_utc'])!=reference+i*3600:raise ValueError('Surface frame chronology')
  balance=frame['mass_balance']
  if abs(balance['residual_kg'])>max(1,balance['released_kg'])*1e-7:raise ValueError('GFAS mass balance')
  validate_frame(quant,manifest,frame,validate_geometry=False);validate_surface_frame(quant,manifest,frame)
  if i%12==0:print(f'National surface/raster/mass gates {i+1}/{len(manifest["frames"])}',flush=True)
 return manifest

def representative_sources(sources,limit=128):
 """Spatial round-robin; every source is still integrated by Rust."""
 from collections import defaultdict,deque
 bins=defaultdict(list)
 for identity,s in sorted(sources.items()):bins[(int((s['lon']-90)//2),int((s['lat']+12)//2))].append(identity)
 queues=[deque(v) for _,v in sorted(bins.items())];selected=set()
 while queues and len(selected)<limit:
  for q in queues:
   if q and len(selected)<limit:selected.add(q.popleft())
  queues=[q for q in queues if q]
 return selected

def run(output,engine,tracks_engine,gfas=None):
 root=Path(output);private=Path('.private/unified');weather=load(private/'engine-weather.json');reference=weather['reference'];earliest=min(w['frames'][0]['time'] for w in weather['winds']);sources={}
 previous=load(root/'smoke/manifest.json') if (root/'smoke/manifest.json').exists() else None
 for item in load(root/'fire/index.json')['days']:
  for f in load(root/item['path'])['features']:
   p=f['properties'];t=timestamp(p['acquired_utc'])
   if earliest<=t<=reference:sources[p['id']]=dict(id=p['id'],lon=f['geometry']['coordinates'][0],lat=f['geometry']['coordinates'][1],acquired=t)
 if len(sources)>15000:raise ValueError('Actual FIRMS source budget exceeded; do not silently subsample')
 common=dict(schema_version=1,reference=reference,mock=False,source_state='available',events=[],winds=weather['winds'],provenance=dict(domain='southeast_asia',physical_wind_unit='m/s',experimental=True))
 display=representative_sources(sources)
 stage=private/'tracks-stage';save(private/'tracks-input.json',dict(weather=common,sources=list(sources.values()),display_source_ids=sorted(display)))
 subprocess.run([str(Path(tracks_engine).resolve()),'--input',str(private/'tracks-input.json'),'--output',str(stage)],check=True,timeout=180)
 tracks=load(stage/'manifest.json');identity=hashlib.sha256((private/'tracks-input.json').read_bytes()).hexdigest()[:16];runpath=f'runs/{reference}-{identity}';published=root/'smoke'/runpath
 # Integrate all eligible observations; publish bounded representative paths.
 # FIRMS markers retain every actual detection, independently of this display cap.
 for frame in tracks['frames']:
  relative=frame['trajectory_path'];fc=load(stage/relative);fc['features']=[f for f in fc['features'] if f['properties']['source_id'] in display];save(published/(relative+'.gz'),fc);frame['trajectory_path']=runpath+'/'+relative+'.gz'
 tracks.update(generated_at_utc=stamp(),domain='southeast_asia',coverage=dict(bounds=DOMAINS['regional'],countries_included=['TH','MY','ID'],scope='Regional rectangle including complete Thailand, Malaysia and Indonesia; other regional sources retained'),trajectory_display='128 spatially balanced deterministic representative paths; all eligible sources integrated privately',display_source_count=len(display),concentration_available=False,note='FIRMS massless trajectories; GFAS concentration unavailable until the separate daily adapter and numerical gates pass.')
 tracks['wind_paths']=[]
 for i,record in enumerate(load(root/'wind/index.json')['runs']):
  path=runpath+f'/wind/{i}.json.gz';save(root/'smoke'/path,load(root/record['path']));tracks['wind_paths'].append(path)
 if gfas:
  try:
   source=load(gfas)
   if any(e['start']<earliest for e in source['events']):raise ValueError('Missing real historical meteorology for GFAS release interval')
   # No future GFAS emissions and no inference from FIRMS counts.
   payload=dict(common,events=[e for e in source['events'] if e['start']<=reference],dispersion=dict(QUASI_PARAMETERS,grid_m=5000.),meteorology=weather['meteorology'])
   payload['provenance']=dict(common['provenance'],gfas={k:v for k,v in source.items() if k!='events'},national_fuel_classification=False,future_fire_emissions=False,compute_budget=dict(max_active_puffs=300000))
   save(private/'gfas-input.json',payload);quant=private/'gfas-stage';state=private/'state/gfas-sea-v2'/source['source_sha256'][:16]/'state.bin';state.parent.mkdir(parents=True,exist_ok=True)
   started=time.monotonic();subprocess.run([str(Path(engine).resolve()),'--input',str(private/'gfas-input.json'),'--state',str(state),'--output',str(quant)],check=True,timeout=900)
   validated=validate_national_output(quant)
   if len(tracks['frames'])!=len(validated['frames']):raise ValueError('Forecast coverage differs between tracks and surface')
   for frame,qframe in zip(tracks['frames'],validated['frames']):
    if frame['valid_time_utc']!=qframe['valid_time_utc']:raise ValueError('Smoke frame time mismatch')
    relative=f"surface/f{frame['forecast_hour']:03}.geojson.gz";save(published/relative,load(quant/qframe['concentration_path']));frame['concentration_path']=runpath+'/'+relative;frame['mass_balance']=qframe['mass_balance'];frame['surface_max_ug_m3']=qframe['concentration_stats']['maximum_ugm3'];frame['surface_display_state']=qframe['concentration_display_state']
   tracks.update(scientific_mode="quasi_3d_gaussian_puff",trajectory_mode="massless_firms_trajectories",concentration_available=True,gfas_periods=source['periods'],gfas_mass_kg=source['total_observed_mass_kg'],gfas_source_sha256=source['source_sha256'],physics=dict(QUASI_PARAMETERS,grid_m=5000.),output_grid_m=5000.,numerical_gates='preserved raster/geometry/mass gates passed; no observational calibration',engine_and_gate_seconds=time.monotonic()-started,note='GFAS observed 24h PM2.5 flux × WGS84 cell area × real interval; uniform within actual source period. Original quasi3D H30/Kz1/2m assumptions preserved, 5km output grid. FIRMS tracks are massless and not added as emissions. Experimental, not observationally validated; no future GFAS source persistence.')
  except (ValueError,subprocess.SubprocessError) as error:
   tracks['concentration_error']=str(error)[:500];tracks['note']='Real GFAS retrieved; quantitative engine unavailable: '+str(error)[:300]+'. Massless trajectories remain available, no zero concentration invented.'
 if not tracks.get('concentration_available') and previous and previous.get('concentration_available'):
  save(root/'smoke/tracks-latest.json',tracks);previous['refresh_warning']='New quantitative run failed; retaining complete prior concentration/pinned-wind snapshot';save(root/'smoke/manifest.json',previous);return previous

 save(root/'smoke/manifest.json',tracks);return tracks
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path('web/data/thailand'));p.add_argument('--engine',type=Path,required=True);p.add_argument('--tracks-engine',type=Path,required=True);p.add_argument('--gfas',type=Path);a=p.parse_args();r=run(a.output,a.engine,a.tracks_engine,a.gfas);print(dict(frames=len(r['frames']),sources=r['source_count'],concentration=r['concentration_available']))
