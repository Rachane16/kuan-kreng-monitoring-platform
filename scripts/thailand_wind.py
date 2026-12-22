"""Reuse verified GFS decoder for a separate Southeast Asia simulation domain."""
import argparse,hashlib
from pathlib import Path
from datetime import datetime,timezone
from unified_common import load,save,DOMAINS,stamp
from smoke_meteorology import acquire_current,engine_met
from smoke_pipeline import timestamp,adapt_wind

def discover_run(reference):
 # A candidate becomes a published run only after native GRIB identity verifies.
 cycle=reference//21600*21600
 if reference-cycle<4*3600:cycle-=21600
 for candidate in [cycle,cycle-21600,cycle-43200]:
  identity=datetime.fromtimestamp(candidate,timezone.utc).strftime('%Y%m%d%H')+'-regional'
  try:
   acquire_current(candidate,candidate,Path('.private/unified/weather/sea-v2')/identity,bounds=tuple(DOMAINS['regional']),horizon=0);return candidate
  except Exception as error:print('GFS candidate unavailable: '+type(error).__name__,flush=True)
 raise ValueError('No verified recent GFS run; keep last good wind')

def sync(output,reference=None,run=None,history_hours=24,history_start=None):
 root=Path(output);reference=reference or int(datetime.now(timezone.utc).timestamp())//3600*3600
 run=run or discover_run(reference)
 if not 0<=reference-run<=24*3600:raise ValueError('Upstream verified run is not current; do not relabel old data')
 runs=[];meteo=[];winds=[]
 old_run=int(history_start)//21600*21600 if history_start is not None else run-history_hours*3600
 if reference-old_run>96*3600:raise ValueError('History outside recent NOAA retention; do not relabel current wind')
 for model_run,horizon in [(old_run,0),(run,72)]:
  identity=datetime.fromtimestamp(model_run,timezone.utc).strftime('%Y%m%d%H')+'-regional';cache=Path('.private/unified/weather/sea-v2')/identity
  met,wind=acquire_current(model_run,reference,cache,bounds=tuple(DOMAINS['regional']),horizon=horizon)
  # Identical same-run native arrays power the renderer and Rust, not animation speed.
  meteo.append(engine_met(met));winds.append(adapt_wind(wind));save(root/f'wind/{identity}.json.gz',wind)
  save(Path('.private/unified/meteorology')/(identity+'.json.gz'),met)
  runs.append(dict(path=f'wind/{identity}.json.gz',model_run_time=wind['model_run_time'],start=wind['frames'][0]['valid_time'],end=wind['frames'][-1]['valid_time'],bounds=DOMAINS['regional'],source='NOAA GFS native0.25 regional U/V/HPBL',measurement=met['measurement']))
 result=dict(schema_version=1,mock=False,runs=runs,reference_time_utc=datetime.fromtimestamp(reference,timezone.utc).isoformat().replace('+00:00','Z'),generated_at_utc=stamp(),native_resolution_degrees=.25,height_m=10,unit='m/s',domain=DOMAINS['regional'])
 save(root/'wind/index.json',result);save(Path('.private/unified/engine-weather.json'),dict(reference=reference,winds=winds,meteorology=meteo));return result
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path('web/data/thailand'));p.add_argument('--reference');p.add_argument('--run');a=p.parse_args();r=sync(a.output,timestamp(a.reference) if a.reference else None,timestamp(a.run) if a.run else None);print(dict(runs=len(r['runs']),reference=r['reference_time_utc']))
