"""Verified native GFS meteorology for experimental quasi-3D smoke.

AWS bounded messages are regionalized AFTER ecCodes decoding; NOMADS performs
regional filtering. Instantaneous PRATE alone drives optional wet removal.
Accumulation/radiation inventories are retained but never treated as hourly rain.
"""
from __future__ import annotations
import argparse,gzip,hashlib,json,time,tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from pathlib import Path
import requests
from smoke_pipeline import load,atomic_json,timestamp
from smoke_hindcast import BOUNDS,field_url,iso

# name: (inventory parameter, inventory level, ecCodes level type, level, units)
FIELDS={
 'hpbl':('HPBL','surface','surface',0,('m',)),
 'hgt_surface':('HGT','surface','surface',0,('gpm','m')),
 'pres_surface':('PRES','surface','surface',0,('Pa',)),
 'temp2':('TMP','2 m above ground','heightAboveGround',2,('K',)),
 'u100':('UGRD','100 m above ground','heightAboveGround',100,('m s**-1','m/s')),
 'v100':('VGRD','100 m above ground','heightAboveGround',100,('m s**-1','m/s')),
 'u925':('UGRD','925 mb','isobaricInhPa',925,('m s**-1','m/s')),
 'v925':('VGRD','925 mb','isobaricInhPa',925,('m s**-1','m/s')),
 'hgt925':('HGT','925 mb','isobaricInhPa',925,('gpm','m')),
 'temp925':('TMP','925 mb','isobaricInhPa',925,('K',)),
 'u850':('UGRD','850 mb','isobaricInhPa',850,('m s**-1','m/s')),
 'v850':('VGRD','850 mb','isobaricInhPa',850,('m s**-1','m/s')),
 'hgt850':('HGT','850 mb','isobaricInhPa',850,('gpm','m')),
 'temp850':('TMP','850 mb','isobaricInhPa',850,('K',)),
 'prate':('PRATE','surface','surface',0,('kg m**-2 s**-1','kg m-2 s-1')),
 'fricv':('FRICV','surface','surface',0,('m s**-1','m/s')),
 'cloud':('TCDC','entire atmosphere','atmosphere',0,('%',)),
}
BASELINE=('hpbl',)
ARCHIVE_FIELDS=tuple(FIELDS)
FIELDS.update(u10=('UGRD','10 m above ground','heightAboveGround',10,('m s**-1','m/s')),v10=('VGRD','10 m above ground','heightAboveGround',10,('m s**-1','m/s')))

def select_records(index,names):
 rows=[line.split(':') for line in index.splitlines() if line.strip()];selected={}
 for name in names:
  parameter,level,*_=FIELDS[name]
  matches=[i for i,r in enumerate(rows) if len(r)>5 and r[3]==parameter and r[4]==level and 'ave' not in r[5] and 'acc' not in r[5]]
  if len(matches)!=1 or matches[0]+1==len(rows):raise ValueError('Missing/ambiguous bounded instantaneous field '+name)
  i=matches[0];a,b=int(rows[i][1]),int(rows[i+1][1])-1
  if not 0<b-a+1<=16*1024*1024:raise ValueError('Field byte budget')
  selected[name]=(a,b)
 return selected

def decode(raw,run,lead,names,source_url,byte_range,regional=False,bounds=BOUNDS):
 import numpy as np
 from eccodes import codes_new_from_message,codes_get,codes_get_array,codes_release
 ny=int(round((bounds[3]-bounds[1])/.25))+1;nx=int(round((bounds[2]-bounds[0])/.25))+1
 if not 4<=nx*ny<=20000:raise ValueError("Regional meteorology cell budget")
 result={};records={};axes=None
 offset=0
 while offset<len(raw):
  if len(raw)-offset<16 or raw[offset:offset+4]!=b'GRIB' or raw[offset+7]!=2:raise ValueError('Not GRIB2')
  length=int.from_bytes(raw[offset+8:offset+16],'big')
  if length<20 or offset+length>len(raw) or raw[offset+length-4:offset+length]!=b'7777':raise ValueError('Truncated GRIB2 message')
  message=codes_new_from_message(bytes(raw[offset:offset+length]));offset+=length
  try:
   get=lambda k:codes_get(message,k)
   # Param ID resolves GRIB aliases (HPBL can be 'blh' rather than 'hpbl').
   parameter=str(get('shortName'));level_type=get('typeOfLevel');level=int(get('level'))
   aliases={'hpbl':('blh','hpbl'),'hgt_surface':('orog','gh'),'hgt925':('gh',),'hgt850':('gh',),'pres_surface':('sp','pres'),'temp2':('2t',),'u100':('100u','u'),'v100':('100v','v'),'u925':('u',),'v925':('v',),'temp925':('t',),'u850':('u',),'v850':('v',),'temp850':('t',),'prate':('prate',),'fricv':('fricv','fricv2'),'cloud':('tcc',),'u10':('10u','u'),'v10':('10v','v')}
   matches=[name for name in names if (parameter in aliases[name] or (name=='hpbl' and get('centre')=='kwbc' and (get('discipline'),get('parameterCategory'),get('parameterNumber'))==(0,3,196))) and level_type==FIELDS[name][2] and level==FIELDS[name][3]]
   if len(matches)!=1:raise ValueError(f'Unexpected GRIB field {parameter}/{level_type}/{level}')
   name=matches[0]
   if name in result:raise ValueError('Duplicate GRIB field')
   base=datetime.strptime(str(get('dataDate'))+f"{get('dataTime'):04d}",'%Y%m%d%H%M').replace(tzinfo=timezone.utc)
   valid=datetime.strptime(str(get('validityDate'))+f"{get('validityTime'):04d}",'%Y%m%d%H%M').replace(tzinfo=timezone.utc)
   if int(base.timestamp())!=run or int(valid.timestamp())!=run+lead*3600:raise ValueError('Wrong model run/valid time')
   step_type=get('stepType');start=int(get('startStep'));end=int(get('endStep'));units=get('units');grib_units_label=units
   if name=='hpbl' and units=='unknown':units='m' # NCEP local table 4.2-0-3 parameter196, verified kwbc triple above
   if step_type!='instant' or start!=lead or end!=lead or units not in FIELDS[name][4]:raise ValueError(f'Invalid units/step for {name}: {units}, {step_type}/{start}/{end}')
   if get('gridType')!='regular_ll' or get('iScansNegatively') or get('jPointsAreConsecutive') or get('alternativeRowScanning') or get('uvRelativeToGrid'):raise ValueError('Unsupported grid/scanning/vector orientation')
   if any(abs(float(get(k))-.25)>1e-8 for k in ('iDirectionIncrementInDegrees','jDirectionIncrementInDegrees')):raise ValueError('Not native 0.25 degree grid')
   ni,nj=int(get('Ni')),int(get('Nj'));lon=float(get('longitudeOfFirstGridPointInDegrees'))+np.arange(ni)*.25;lat=float(get('latitudeOfFirstGridPointInDegrees'))+np.arange(nj)*(.25 if get('jScansPositively') else -.25)
   if abs(lat[-1]-float(get('latitudeOfLastGridPointInDegrees')))>1e-6:raise ValueError('Invalid latitude endpoints')
   ys=np.where((lat>=bounds[1])&(lat<=bounds[3]))[0];xs=np.where((lon>=bounds[0])&(lon<=bounds[2]))[0];ys=ys[np.argsort(lat[ys])]
   current=(lat[ys].tolist(),lon[xs].tolist())
   if len(ys)!=ny or len(xs)!=nx or (axes is not None and axes!=current):raise ValueError('Incomplete or mismatched native regional grid')
   axes=current;values=np.asarray(codes_get_array(message,'values')).reshape(nj,ni)[np.ix_(ys,xs)]
   if not np.isfinite(values).all() or (abs(values)>1e9).any():raise ValueError('Missing/invalid meteorological values')
   if name=='hpbl' and ((values<=0)|(values>10000)).any():raise ValueError('Invalid HPBL')
   if name=='prate' and ((values<0)|(values>.2)).any():raise ValueError('Invalid precipitation')
   if name.startswith('hgt'):values=6371008.8*values/(6371008.8-values) # geometric metres, same transform for surface/profile
   result[name]=values.ravel().round(12 if name=='prate' else 8).tolist()
   records[name]=dict(source_provider='NOAA NOMADS' if regional else 'NOAA NODD AWS archive',source_model='GFS 0.25',model_run_time_utc=iso(run),forecast_hour=lead,valid_time_utc=iso(run+lead*3600),parameter=FIELDS[name][0],level_type=level_type,level_value=level,units=units,grib_units_label=grib_units_label,unit_validation_basis='NCEP GRIB2 parameter table and encoded discipline/category/number/level',parameter_codes=[int(get('discipline')),int(get('parameterCategory')),int(get('parameterNumber'))],output_units='geometric_m' if name.startswith('hgt') else units,step_type=step_type,start_step=start,end_step=end,grid_geometry=dict(native_resolution_degrees=.25,shape=[ny,nx],bounds=list(bounds)),source_url=source_url,byte_range=byte_range,source_checksum=hashlib.sha256(raw).hexdigest(),retrieved_at=iso(int(time.time())),quality_status='verified')
  finally:codes_release(message)
 if set(result)!=set(names):raise ValueError('Missing decoded field')
 return result,records,axes

def bounded_get(url,start,end):
 for attempt in range(4):
  try:
   with requests.get(url,headers={'Range':f'bytes={start}-{end}','User-Agent':'KuanKreng-Quasi3D/1.0 verified regional research'},stream=True,timeout=90) as r:
    if r.status_code!=206 or not r.headers.get('Content-Range','').startswith(f'bytes {start}-{end}/'):raise ValueError('Full global GRIB refused: bounded 206 required')
    raw=bytearray()
    for chunk in r.iter_content(65536):
     raw.extend(chunk)
     if len(raw)>end-start+1:raise ValueError('Oversized range')
   if len(raw)!=end-start+1 or not raw.startswith(b'GRIB') or not raw.endswith(b'7777'):raise ValueError('Truncated GRIB')
   return raw
  except (requests.RequestException,ValueError):
   if attempt==3:raise
   time.sleep(2**attempt)

def acquire_archive(run,last,cache,enhanced=True):
 cache.mkdir(parents=True,exist_ok=True);names=ARCHIVE_FIELDS if enhanced else BASELINE;frames=[];total_bytes=0;download_seconds=0.;decode_seconds=0.;axes=None
 for lead in range(last+1):
  saved=cache/f'vertical-{lead:03d}.json.gz'
  if saved.exists():
   value=load(saved)
   if value['model_run_time_utc']!=iso(run) or not set(names)<=set(value['frame']['fields']):raise ValueError('Meteorological cache identity mismatch')
  else:
   url=field_url(run,lead);start_time=time.perf_counter();r=requests.get(url+'.idx',timeout=45);r.raise_for_status();selected=select_records(r.text,names)
   with ThreadPoolExecutor(max_workers=3) as pool:raws=list(pool.map(lambda name:bounded_get(url,*selected[name]),names))
   download_seconds+=time.perf_counter()-start_time;total_bytes+=sum(map(len,raws))
   if total_bytes>3*1024**3:raise ValueError('Historical 3 GiB network budget exceeded')
   values={};records={};start_time=time.perf_counter()
   for name,raw in zip(names,raws):
    fields,provenance,current_axes=decode(raw,run,lead,[name],url,f'{selected[name][0]}-{selected[name][1]}')
    if axes is not None and axes!=current_axes:raise ValueError('Historical grids changed')
    axes=current_axes;values.update(fields);records.update(provenance)
   decode_seconds+=time.perf_counter()-start_time
   value=dict(model_run_time_utc=iso(run),axes=axes,frame=dict(time=run+lead*3600,fields=values),records=records,optional_inventory=[line for line in r.text.splitlines() if any(':'+p+':surface:' in line for p in ['APCP','DSWRF','SHTFL'])])
   saved.write_bytes(gzip.compress(json.dumps(value,separators=(',',':')).encode(),mtime=0))
  if axes is not None and tuple(value['axes'])!=tuple(axes):raise ValueError('Cached axes mismatch')
  axes=tuple(value['axes']);frames.append(value)
  if lead%12==0 or lead==last:print(f'NOAA quasi-3D {iso(run)}: {lead+1}/{last+1}, {len(names)} fields/hour',flush=True)
 return dict(schema_version=1,run=iso(run),latitudes=axes[0],longitudes=axes[1],frames=[v['frame'] for v in frames],records=[dict(valid_time_utc=iso(v['frame']['time']),fields=v['records'],optional_inventory=v['optional_inventory']) for v in frames],bounds=list(BOUNDS),native_resolution_degrees=.25,verified=True,measurement=dict(downloaded_bytes=total_bytes,download_seconds=download_seconds,decode_seconds=decode_seconds,variables=len(names),grid_points=45*53))

def engine_met(m):
 if not m.get('verified') or len(m['bounds'])!=4 or m['native_resolution_degrees']!=.25:raise ValueError('Unverified vertical meteorology')
 points=len(m['latitudes'])*len(m['longitudes'])
 if not 4<=points<=20000 or m['bounds']!=[m['longitudes'][0],m['latitudes'][0],m['longitudes'][-1],m['latitudes'][-1]]:raise ValueError('Vertical domain/axes mismatch')
 if len(m['frames'])!=len(m['records']):raise ValueError('Missing meteorological provenance')
 for f,record in zip(m['frames'],m['records']):
  fields=record.get('fields',record)
  for name,values in f['fields'].items():
   r=fields.get(name,{})
   if name not in FIELDS or len(values)!=points or r.get('quality_status')!='verified' or r.get('model_run_time_utc')!=m['run'] or timestamp(r.get('valid_time_utc','1970-01-01T00:00:00Z'))!=f['time'] or r.get('step_type')!='instant' or r.get('start_step')!=r.get('forecast_hour') or r.get('end_step')!=r.get('forecast_hour') or r.get('units') not in FIELDS[name][4] or len(r.get('source_checksum',''))!=64:raise ValueError('Unverified field/run/units/interval: '+name)
 return dict(run=m['run'],latitudes=m['latitudes'],longitudes=m['longitudes'],frames=[dict(time=f['time'],fields={k:v for k,v in f['fields'].items() if k not in ('u10','v10')}) for f in m['frames']])

def acquire_current(run,reference,cache,bounds=BOUNDS,horizon=72):
 """Cache immutable native regional U10/V10/HPBL fields of ONE current run.

 Serialization and 0.6s pacing stay below NOMADS' documented 120 hits/minute.
 Profiles remain optional: live baseline uses 10m transport explicitly.
 """
 cache.mkdir(parents=True,exist_ok=True);points=(int(round((bounds[3]-bounds[1])/.25))+1)*(int(round((bounds[2]-bounds[0])/.25))+1)
 if not 4<=points<=20000:raise ValueError("Regional meteorology cell budget")
 last=min(120,(reference-run)//3600+horizon)
 if not 0<=reference-run<=120*3600:raise ValueError('Current GFS run does not cover NOW')
 frames=[];records=[];axes=None;downloaded=0;started=time.perf_counter();network=0.
 for lead in range(last+1):
  path=cache/f'f{lead:03d}.json.gz'
  if path.exists():value=load(path)
  else:
   d=datetime.fromtimestamp(run,timezone.utc)
   params=dict(file=f'gfs.t{d:%H}z.pgrb2.0p25.f{lead:03d}',dir=f'/gfs.{d:%Y%m%d}/{d:%H}/atmos',var_UGRD='on',var_VGRD='on',var_HPBL='on',lev_10_m_above_ground='on',lev_surface='on',subregion='',leftlon=bounds[0],rightlon=bounds[2],bottomlat=bounds[1],toplat=bounds[3])
   start=time.perf_counter()
   for attempt in range(4):
    try:
     with requests.get('https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl',params=params,stream=True,timeout=90) as response:
      response.raise_for_status();url=response.url;raw=bytearray()
      for chunk in response.iter_content(65536):
       raw.extend(chunk)
       if len(raw)>4*1024*1024:raise ValueError('Regional NOMADS response exceeds 4 MiB; global download refused')
     fields,provenance,current=decode(raw,run,lead,['hpbl','u10','v10'],url,None,True,bounds=bounds)
     value=dict(run=iso(run),lead=lead,axes=current,fields=fields,records=provenance);break
    except (requests.RequestException,ValueError):
     if attempt==3:raise
     time.sleep(2**attempt)
   network+=time.perf_counter()-start;downloaded+=len(raw)
   path.write_bytes(gzip.compress(json.dumps(value,separators=(',',':')).encode(),mtime=0));time.sleep(.6)
  # JSON restores tuples as lists. Canonicalize before comparing cached hours
  # with freshly decoded GRIB axes; values/row order stay exactly unchanged.
  value['axes']=[list(axis) for axis in value['axes']]
  if value['run']!=iso(run) or value['lead']!=lead:raise ValueError('Live cache run mismatch')
  if axes is not None and axes!=value['axes']:raise ValueError('Live grid changed')
  axes=value['axes']
  if [axes[1][0],axes[0][0],axes[1][-1],axes[0][-1]]!=list(bounds):raise ValueError('Cached regional domain differs')
  frames.append(dict(time=run+lead*3600,fields=value['fields']));records.append(value['records'])
  if lead%24==0:print(f'NOAA NOMADS regional smoke: {lead+1}/{last+1} hours',flush=True)
 m=dict(schema_version=1,run=iso(run),latitudes=axes[0],longitudes=axes[1],frames=frames,records=records,bounds=list(bounds),native_resolution_degrees=.25,verified=True,measurement=dict(downloaded_bytes=downloaded,download_seconds=network,total_seconds=time.perf_counter()-started,variables=3,grid_points=points))
 w=dict(schema_version=2,dataset_id='noaa_gfs_10m_wind',provider='NOAA NOMADS verified regional U/V + HPBL',model_run_time=iso(run),retrieved_at_utc=records[-1]['hpbl']['retrieved_at'],native_resolution_degrees=.25,height_m=10,unit='m/s',row_order='south_to_north',column_order='west_to_east',flattening='row_major',latitudes=axes[0],longitudes=axes[1],bounds=list(bounds),window_start_utc=iso(run),window_end_utc=iso(run+last*3600),frames=[dict(forecast_hour=i,model_run_time=iso(run),valid_time=iso(f['time']),u=f['fields']['u10'],v=f['fields']['v10']) for i,f in enumerate(frames)])
 w['content_sha256']=hashlib.sha256(json.dumps(w,separators=(',',':'),sort_keys=True).encode()).hexdigest()
 return m,w

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--run',required=True);p.add_argument('--last',type=int,default=108);p.add_argument('--cache',type=Path,required=True);p.add_argument('--output',type=Path,required=True);p.add_argument('--baseline-only',action='store_true');a=p.parse_args()
 m=acquire_archive(timestamp(a.run),a.last,a.cache,not a.baseline_only);a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_bytes(gzip.compress(json.dumps(m,separators=(',',':')).encode(),mtime=0));print(json.dumps(m['measurement']))
