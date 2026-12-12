"""National native CAMS cells and unchanged trusted ET inference; no retraining."""
import argparse,hashlib,math
from pathlib import Path
from datetime import datetime,timezone,timedelta
from shapely.geometry import shape,box,mapping
from shapely.ops import unary_union
from unified_common import fetch,load,save,stamp,GEOD

PRODUCTS={'cams_aod550':('CAMS AOD 550 nm','dimensionless'),'cams_et_pm25':('CAMS AOD → Extra Trees PM₂.₅','ug/m3'),'cams_direct_pm25':('CAMS Direct PM₂.₅','ug/m3')}
def trusted_model(path):
 import joblib
 model=joblib.load(path)
 if type(model).__name__!='ExtraTreesRegressor' or list(model.feature_names_in_)!=['AOD 0.47']:raise ValueError('Original Extra Trees/feature contract mismatch')
 return model
def inference(model,values):
 import pandas as pd
 result=model.predict(pd.DataFrame({'AOD 0.47':values}))
 if any(not math.isfinite(float(v)) or v<0 for v in result):raise ValueError('Invalid original model output')
 return [round(float(v),5) for v in result]
def cells(geometry):
 west,south,east,north=geometry.bounds;features=[]
 for iy in range(math.floor((south-.2)/.4),math.ceil((north+.2)/.4)+1):
  for ix in range(math.floor((west-.2)/.4),math.ceil((east+.2)/.4)+1):
   lat,lon=round(iy*.4,1),round(ix*.4,1);clip=geometry.intersection(box(lon-.2,lat-.2,lon+.2,lat+.2))
   if clip.is_empty or clip.area==0:continue
   features.append(dict(type='Feature',properties=dict(grid_id=f'CAMS_{lat:.1f}_{lon:.1f}',latitude=lat,longitude=lon,native_resolution_degrees=.4,overlap_m2=abs(GEOD.geometry_area_perimeter(clip)[0])),geometry=mapping(clip)))
 if not 1<=len(features)<=700:raise ValueError('National CAMS request budget exceeded')
 return features
def sync(output,model_path=None):
 output=Path(output);geometry=unary_union([shape(f['geometry']) for f in load(output/'boundary-full.geojson.gz')['features']]);grid=cells(geometry)
 model=trusted_model(model_path) if model_path and Path(model_path).exists() else None
 per_time={};sources=[]
 for start in range(0,len(grid),40):
  batch=grid[start:start+40];params=dict(latitude=','.join(str(f['properties']['latitude']) for f in batch),longitude=','.join(str(f['properties']['longitude']) for f in batch),hourly='aerosol_optical_depth,pm2_5',domains='cams_global',cell_selection='nearest',timezone='GMT',forecast_hours=73,past_hours=24)
  source=fetch('https://air-quality-api.open-meteo.com/v1/air-quality',params);import json;responses=json.loads(source['body']);responses=responses if isinstance(responses,list) else [responses]
  if len(responses)!=len(batch):raise ValueError('CAMS native point count mismatch')
  sources.append({k:v for k,v in source.items() if k!='body'})
  for cell,response in zip(batch,responses):
   p=cell['properties'];units=response['hourly_units'];h=response['hourly']
   if abs(response['latitude']-p['latitude'])>.002 or abs(response['longitude']-p['longitude'])>.002 or response['utc_offset_seconds']!=0:raise ValueError('CAMS snapped to unexpected grid/UTC')
   if units['pm2_5'] not in ('µg/m³','μg/m³') or units['aerosol_optical_depth'] not in ('','dimensionless'):raise ValueError('Unexpected CAMS units')
   if len(set(h['time']))!=len(h['time']) or not len(h['time'])==len(h['pm2_5'])==len(h['aerosol_optical_depth']):raise ValueError('CAMS time dimensions')
   for t,aod,direct in zip(h['time'],h['aerosol_optical_depth'],h['pm2_5']):
    if any(v is not None and (not math.isfinite(v) or v<0) for v in [aod,direct]):raise ValueError('Invalid atmospheric value')
    per_time.setdefault(t+':00Z',[]).append((p['grid_id'],aod,direct))
  print(f'CAMS native cells {min(start+40,len(grid))}/{len(grid)}',flush=True)
 products={}
 for product,(title,unit) in PRODUCTS.items():
  frames=[]
  for t,rows in sorted(per_time.items()):
   if product=='cams_et_pm25':
    valid=[(i,a) for i,a,_ in rows if a is not None];predictions=inference(model,[v for _,v in valid]) if model else [];values=[[i,v] for (i,_),v in zip(valid,predictions)]
   else:values=[[i,a if product=='cams_aod550' else d] for i,a,d in rows if (a if product=='cams_aod550' else d) is not None]
   frames.append(dict(valid_time_utc=t,cells=values))
  products[product]=dict(id=product,title=title,unit=unit,status='available' if product!='cams_et_pm25' or model else 'blocked',reason=None if product!='cams_et_pm25' or model else 'Original model unavailable',native_resolution_degrees=.4,native_timestep_hours=3,provider_timestep_hours=1,model_run_time_utc=None,model_run_status='not_exposed_by_provider',retrieved_at_utc=min(s['retrieved_at_utc'] for s in sources),experimental_transfer=product=='cams_et_pm25',feature='AOD 0.47' if product=='cams_et_pm25' else None,input_wavelength_nm=550,frames=frames)
 save(output/'cams-grid.geojson.gz',dict(type='FeatureCollection',features=grid))
 result=dict(schema_version=1,mock=False,provider='CAMS Global via Open-Meteo',generated_at_utc=stamp(),grid_path='cams-grid.geojson.gz',products=products,sources=sources,model_sha256=hashlib.sha256(Path(model_path).read_bytes()).hexdigest() if model else None,scientific_validation='not_performed_experimental_spatial_and_wavelength_transfer')
 save(output/'cams.json.gz',result);return result
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path('web/data/thailand'));p.add_argument('--model',type=Path);a=p.parse_args();r=sync(a.output,a.model);print({k:dict(status=v['status'],frames=len(v['frames'])) for k,v in r['products'].items()})
