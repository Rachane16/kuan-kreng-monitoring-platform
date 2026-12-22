"""Transactional public refresh with independent sources and bounded retention."""
import argparse,os,shutil,tempfile,time,traceback
from pathlib import Path
from datetime import datetime,timezone,timedelta
from unified_common import load,save,stamp
from unified_artifacts import inventory,verify

def pin_previous_wind(root):
 p=root/'smoke/manifest.json'
 if not p.exists():return
 m=load(p)
 if m.get('wind_paths'):return
 base=m['frames'][0]['trajectory_path'].split('/trajectories/')[0];m['wind_paths']=[]
 for i,record in enumerate(load(root/'wind/index.json')['runs']):
  path=base+f'/wind/{i}.json.gz';save(root/'smoke'/path,load(root/record['path']));m['wind_paths'].append(path)
 save(p,m)

def retain(root):
 """Delete only unreferenced generated runs inside the staged national namespace."""
 root=Path(root).resolve();m=load(root/'smoke/manifest.json');runs=root/'smoke/runs'
 active=m['frames'][0]['trajectory_path'].split('/')[1];dirs=sorted([p for p in runs.iterdir() if p.is_dir()],key=lambda p:p.name,reverse=True)
 keep={active};keep.update(p.name for p in dirs if p.name!=active and len(keep)<2)
 for p in dirs:
  if p.name in keep:continue
  if p.resolve().parent!=runs.resolve() or not p.resolve().is_relative_to(root):raise ValueError('Unsafe staged retention path')
  shutil.rmtree(p)
 if (root/'fire/index.json').exists():
  index=load(root/'fire/index.json');cutoff=(datetime.now(timezone.utc)-timedelta(days=31)).date().isoformat();index['days']=[d for d in index['days'] if d['date']>=cutoff];save(root/'fire/index.json',index)
  allowed={Path(d['path']).name for d in index['days']}
  for p in (root/'fire').glob('*.geojson.gz'):
   if p.name not in allowed:p.unlink()
 # Only immutable packs referenced by the current wind index are needed here;
 # smoke cases own their pinned copies, independent of the live wind pointer.
 allowed={Path(r['path']).name for r in load(root/'wind/index.json')['runs']}
 for p in (root/'wind').glob('*.json.gz'):
  if p.name not in allowed:p.unlink()

def gfas_source(reference):
 from thailand_retrieve_gfas import retrieve
 from thailand_gfas import decode
 day=(datetime.fromtimestamp(reference,timezone.utc)-timedelta(days=1)).date().isoformat();path=Path('.private/unified/gfas')/day/'daily.grib'
 for attempt in range(7):
  state=retrieve(day,Path('.private/unified/ads.cdsapirc'),path)
  if state['ready']:
   source=decode(path);save(Path('.private/unified/gfas-events.json.gz'),source);return source
  if attempt<6:time.sleep(5)
 raise RuntimeError('GFAS job still queued; do not fabricate an observation')

def retain_private_cache():
 import re
 base=Path('.private/unified').resolve()
 for name,pattern,count in [('weather',r'\d{10}-regional',4),('weather/sea-v2',r'\d{10}-regional',4),('weather/sea-v2',r'\d{10}-regional',4),('gfas',r'\d{4}-\d{2}-\d{2}',3)]:
  root=base/name
  if not root.exists():continue
  dirs=sorted([p for p in root.iterdir() if p.is_dir() and re.fullmatch(pattern,p.name)],key=lambda p:p.name,reverse=True)
  for path in dirs[count:]:
   if path.resolve().parent!=root.resolve() or not path.resolve().is_relative_to(base):raise ValueError('Unsafe private cache retention')
   shutil.rmtree(path)

def refresh(output,engine,tracks_engine,require_fresh=False):
 from thailand_air import sync as air
 from thailand_fire import sync as fire
 from thailand_wind import sync as wind
 from thailand_smoke import run as smoke
 root=Path(output);private=Path('.private/unified');private.mkdir(parents=True,exist_ok=True);reference=int(datetime.now(timezone.utc).timestamp())//3600*3600;status={};source=None
 started=time.monotonic()
 with tempfile.TemporaryDirectory(prefix='national-staging-',dir=private) as tmp:
  stage=Path(tmp)/'thailand';shutil.copytree(root,stage);pin_previous_wind(stage)
  def attempt(name,action):
   try:
    result=action();status[name]=dict(status='updated',completed_at_utc=stamp());print(name+': updated',flush=True);return result
   except Exception as error:
    status[name]=dict(status='retained',reason=type(error).__name__+': '+str(error)[:250]);print(name+': failed; complete prior snapshot retained ('+status[name]['reason']+')',flush=True);return None
  attempt('cams',lambda:air(stage,private/'Extra_Trees_model.pkl'))
  attempt('firms',lambda:fire(stage))
  source=attempt('gfas',lambda:gfas_source(reference))
  oldest=min(e['start'] for e in source['events']) if source and source['events'] else reference-36*3600
  attempt('wind',lambda:wind(stage,reference=reference,history_start=oldest))
  if source and status['wind']['status']=='updated' and status['firms']['status']=='updated':
   result=attempt('smoke',lambda:smoke(stage,engine,tracks_engine,private/'gfas-events.json.gz'))
   if result and (not result.get('concentration_available') or result.get('refresh_warning') or result['reference_time_utc']!=datetime.fromtimestamp(reference,timezone.utc).isoformat().replace('+00:00','Z')):status['smoke']=dict(status='retained',reason='Quantitative run gate failed; old complete surface snapshot retained')
  else:status['smoke']=dict(status='retained',reason='Verified GFAS/wind/fire prerequisite missing')
  complete=all(status.get(k,{}).get('status')=='updated' for k in ['cams','firms','gfas','wind','smoke'])
  if require_fresh and not complete:
   save(private/'last-refresh.json',dict(status='failed',components=status));raise RuntimeError('Fresh integration gate failed; original national snapshot untouched')
  retain(stage)
  report=dict(schema_version=1,mock=False,status='updated' if complete else 'partial',reference_time_utc=datetime.fromtimestamp(reference,timezone.utc).isoformat().replace('+00:00','Z'),generated_at_utc=stamp(),components=status,elapsed_seconds=time.monotonic()-started,smoke_scenario='latest available observed GFAS24h window only, not cumulative multi-day ambient smoke',next_update_target_hours=3)
  save(stage/'status.json',report);inventory(stage);verify(stage)
  backup=root.with_name(root.name+'.prior-refresh')
  if backup.exists():raise ValueError('Previous interrupted refresh backup needs review')
  os.replace(root,backup)
  try:os.replace(stage,root)
  except Exception:os.replace(backup,root);raise
  # Verified task-owned sibling after atomic pointer exchange; source/live old
  # publications remain in independent Actions snapshots for rollback.
  if backup.resolve().parent!=root.resolve().parent:raise ValueError('Unsafe staging backup')
  shutil.rmtree(backup);save(private/'last-refresh.json',report)
 if source and status.get('smoke',{}).get('status')=='updated':
  checkpoint=private/'checkpoint';checkpoint.mkdir(exist_ok=True);name=source['source_sha256'][:16];target=checkpoint/'gfas-sea-v2'/name;target.mkdir(parents=True,exist_ok=True)
  for filename in ['state.bin','state.json']:shutil.copy2(private/'state/gfas-sea-v2'/name/filename,target/filename)
 retain_private_cache();print('National refresh result: '+report['status'],flush=True);return report
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path('web/data/thailand'));p.add_argument('--engine',type=Path,default=Path('wildfire_smoke_engine/target/release/wildfire_smoke_engine'));p.add_argument('--tracks-engine',type=Path,default=Path('wildfire_smoke_engine/target/release/smoke_tracks'));p.add_argument('--require-fresh',action='store_true');a=p.parse_args();refresh(a.output,a.engine,a.tracks_engine,a.require_fresh)
