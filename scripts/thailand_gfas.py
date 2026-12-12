"""Strict real GFAS daily GRIB adapter; private raw/state, no FIRMS-derived mass."""
import argparse,hashlib,math
from pathlib import Path
from datetime import datetime,timedelta,timezone
from unified_common import load,save,flux_mass,stamp,DOMAINS

def decode(path):
 import eccodes as e
 import numpy as np
 raw=Path(path).read_bytes()
 if len(raw)>40*1024*1024:raise ValueError('GFAS GRIB byte budget')
 events=[];periods=[];seen=set()
 with open(path,'rb') as stream:
  while (handle:=e.codes_grib_new_from_file(stream)) is not None:
   try:
    meta={k:e.codes_get(handle,k) for k in ['shortName','units','dataDate','dataTime','stepType','startStep','endStep','stepUnits','iDirectionIncrementInDegrees','jDirectionIncrementInDegrees']}
    if meta['shortName']!='pm2p5fire' or meta['units']!='kg m**-2 s**-1' or meta['stepType']!='avg' or meta['stepUnits']!=1:raise ValueError('Require GFAS PM2.5 mean flux kg/m2/s with hourly step units')
    seconds=int((meta['endStep']-meta['startStep'])*3600)
    # The preserved engine allocates a daily observed mass over its actual 24h
    # interval. Hourly fields are NOT stretched into a fictitious daily source.
    if seconds!=86400:raise ValueError('Daily adapter requires an actual 24h averaging interval')
    base=datetime.strptime(str(meta['dataDate'])+str(meta['dataTime']).zfill(4),'%Y%m%d%H%M').replace(tzinfo=timezone.utc);start=base+timedelta(hours=meta['startStep']);end=start+timedelta(seconds=seconds)
    resolution=meta['iDirectionIncrementInDegrees']
    if abs(resolution-.1)>1e-7 or abs(meta['jDirectionIncrementInDegrees']-.1)>1e-7:raise ValueError('Unexpected GFAS grid')
    lon=e.codes_get_array(handle,'longitudes');lat=e.codes_get_array(handle,'latitudes');values=e.codes_get_values(handle);west,south,east,north=DOMAINS['regional'];mask=(lon>=west)&(lon<=east)&(lat>=south)&(lat<=north)
    if not np.isfinite(values[mask]).all() or (values[mask]<0).any() or (values[mask]>1).any():raise ValueError('Missing or invalid GFAS flux')
    for index in np.flatnonzero(mask & (values>0)):
     x,y=round(float(lon[index]),5),round(float(lat[index]),5);identity=f'GFAS:{start.isoformat()}:{x:.2f}:{y:.2f}'
     if identity in seen:raise ValueError('Duplicate GFAS cell/period')
     seen.add(identity);mass=flux_mass(float(values[index]),x,y,resolution,seconds)
     events.append(dict(id=identity,grid_id=f'GFAS_{x:.2f}_{y:.2f}',start=int(start.timestamp()),mass_kg=mass,lon=x,lat=y))
    periods.append(dict(start_utc=start.isoformat(),end_utc=end.isoformat(),interval_seconds=seconds,native_resolution_degrees=resolution,valid_cells=int(mask.sum()),positive_cells=len(events),units=meta['units']))
   finally:e.codes_release(handle)
 if not periods:raise ValueError('Empty GFAS GRIB')
 return dict(schema_version=1,mock=False,dataset='cams-global-fire-emissions-gfas',source_sha256=hashlib.sha256(raw).hexdigest(),retrieved_at_utc=stamp(),domain=DOMAINS['regional'],periods=periods,events=events,total_observed_mass_kg=sum(e['mass_kg'] for e in events),temporal_allocation='actual daily mean flux allocated uniformly within its real 24h averaging interval; no future source persistence')

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--grib',type=Path,required=True);p.add_argument('--output',type=Path,default=Path('.private/unified/gfas-events.json.gz'));a=p.parse_args();r=decode(a.grib);save(a.output,r);print(dict(real_gfas_cells=len(r['events']),periods=r['periods'],mass_kg=r['total_observed_mass_kg']))
