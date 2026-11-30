"""Mirror the public OneData GFS field without inventing forecast times."""
from datetime import datetime, timezone, timedelta
import json
import math
from pathlib import Path
import urllib.request

URL='https://onedata-surv.dida.psu.ac.th/api/v1/data/wind'
OUTPUT=Path(__file__).resolve().parents[1]/'web/data/onedata/wind.json'

def normalize(payload, now=None):
    now=now or datetime.now(timezone.utc)
    stamp=lambda value: datetime.fromisoformat(value.replace('Z','+00:00'))
    run,valid=stamp(payload['refTime']),stamp(payload['validTime'])
    lead=payload['forecastHour']
    if payload.get('model')!='gfs_0p25' or run.utcoffset() is None or valid.utcoffset() is None or type(lead)!=int or valid!=run+timedelta(hours=lead):
        raise ValueError('Invalid OneData model or valid time')
    records=payload['records']
    if len(records)!=2: raise ValueError('Expected two wind components')
    parts={r['header']['parameterNumber']:r for r in records}
    u,v=parts[2],parts[3]
    h=u['header'];nx,ny=h['nx'],h['ny']
    if type(nx)!=int or type(ny)!=int or not 2<=nx<=200 or not 2<=ny<=200:
        raise ValueError('Invalid OneData dimensions')
    keys=['nx','ny','lo1','la1','lo2','la2','dx','dy','refTime','parameterUnit','parameterCategory']
    if any(h[k]!=v['header'][k] for k in keys) or h['parameterUnit']!='m.s-1' or h['parameterCategory']!=2 or h['refTime']!=payload['refTime'] or h['dx']!=.25 or h['dy']!=.25:
        raise ValueError('Inconsistent OneData grid or units')
    if abs(h['lo2']-h['lo1']-(nx-1)*.25)>1e-6 or abs(h['la1']-h['la2']-(ny-1)*.25)>1e-6:
        raise ValueError('Invalid OneData orientation')
    def flip(record):
        a=record['data']
        if len(a)!=nx*ny or any(x is not None and (type(x) not in (int,float) or not math.isfinite(x) or abs(x)>=150) for x in a):
            raise ValueError('Invalid OneData vectors')
        return [x for row in range(ny-1,-1,-1) for x in a[row*nx:(row+1)*nx]]
    return dict(schema_version=2,dataset_id='onedata_gfs_10m_wind',provider='OneData · PSU / NOAA GFS',source_url=URL,
        upstream_source_url=payload.get('source'),model_run_time=run.isoformat(),retrieved_at_utc=now.isoformat(),
        provider_fetched_at_utc=datetime.fromtimestamp(payload['fetchedAt'],timezone.utc).isoformat() if payload.get('fetchedAt') else None,
        provider_stale=bool(payload.get('stale')),window_start_utc=valid.isoformat(),window_end_utc=valid.isoformat(),
        native_resolution_degrees=.25,height_m=10,unit='m/s',row_order='south_to_north',column_order='west_to_east',flattening='row_major',
        latitudes=[h['la2']+i*.25 for i in range(ny)],longitudes=[h['lo1']+i*.25 for i in range(nx)],
        frames=[dict(model_run_time=run.isoformat(),valid_time=valid.isoformat(),forecast_hour=lead,u=flip(u),v=flip(v))])

def main():
    try:
        request=urllib.request.Request(URL,headers={'Accept':'application/json','User-Agent':'KuanKrengMonitoring/2 public wind snapshot'})
        with urllib.request.urlopen(request,timeout=45) as response:
            payload=json.loads(response.read(2000000))
        normalized=normalize(payload)
        OUTPUT.parent.mkdir(parents=True,exist_ok=True)
        temporary=OUTPUT.with_suffix('.tmp')
        temporary.write_text(json.dumps(normalized,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf-8')
        temporary.replace(OUTPUT)
        print('OneData wind: verified native field at '+normalized['window_start_utc'])
    except Exception:
        # Existing data keeps its original timestamps, never replaced by fake zeros.
        print('OneData wind unavailable; previous snapshot retained')
        if not OUTPUT.exists(): raise

if __name__=='__main__': main()
