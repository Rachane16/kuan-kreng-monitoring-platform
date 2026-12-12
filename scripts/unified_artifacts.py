"""Bounded trusted Actions snapshots, shared by every Pages publisher."""
import argparse,hashlib,io,json,os,shutil,tempfile,zipfile
from pathlib import Path,PurePosixPath
import requests
from unified_common import load,save,stamp
PUBLIC_NAME='thailand-public-data';STATE_NAME='thailand-engine-checkpoint'
def client():
 s=requests.Session();s.headers.update(Accept='application/vnd.github+json',Authorization='Bearer '+os.environ['GH_TOKEN']);return s
def endpoint(path):return 'https://api.github.com/repos/'+os.environ.get('GITHUB_REPOSITORY','Rachane16/kuan-kreng-monitoring-platform')+'/'+path
def inventory(root):
 root=Path(root);files={}
 for p in sorted(root.rglob('*')):
  if not p.is_file() or p.name=='publication.json':continue
  if p.is_symlink():raise ValueError('No snapshot symlinks')
  if '.private' in p.relative_to(root).parts or p.suffix in ['.pkl','.grib','.nc','.aesgcm'] or p.name.endswith('.cdsapirc'):raise ValueError('Private/raw file in public namespace')
  files[p.relative_to(root).as_posix()]=dict(bytes=p.stat().st_size,sha256=hashlib.sha256(p.read_bytes()).hexdigest())
 if sum(v['bytes'] for v in files.values())>90*1024*1024:raise ValueError('Public Thailand snapshot exceeds90MiB budget')
 save(root/'publication.json',dict(schema_version=1,mock=False,generated_at_utc=stamp(),code_sha=os.getenv('GITHUB_SHA'),run_id=os.getenv('GITHUB_RUN_ID'),files=files));return files
def verify(root):
 root=Path(root);manifest=load(root/'publication.json')
 if manifest.get('schema_version')!=1 or manifest.get('mock') is not False:raise ValueError('Invalid public snapshot manifest')
 for name,item in manifest['files'].items():
  path=PurePosixPath(name)
  if path.is_absolute() or '..' in path.parts or '\\' in name:raise ValueError('Unsafe snapshot path')
  raw=(root/name).read_bytes()
  if len(raw)!=item['bytes'] or hashlib.sha256(raw).hexdigest()!=item['sha256']:raise ValueError('Snapshot checksum mismatch')
 return manifest
def restore(kind='public',target=Path('web/data/thailand')):
 name=PUBLIC_NAME if kind=='public' else STATE_NAME;s=client();r=s.get(endpoint('actions/artifacts'),params=dict(name=name,per_page=20),timeout=30);r.raise_for_status();candidates=r.json()['artifacts']
 candidates=[a for a in candidates if not a['expired'] and a.get('workflow_run',{}).get('head_branch')=='main'];candidates.sort(key=lambda a:a['created_at'],reverse=True)
 for artifact in candidates:
  run=s.get(endpoint('actions/runs/'+str(artifact['workflow_run']['id'])),timeout=30);run.raise_for_status();run=run.json()
  if run['conclusion']!='success' or run['path']!='.github/workflows/unified-data.yml':continue
  r=s.get(endpoint(f"actions/artifacts/{artifact['id']}/zip"),stream=True,timeout=90);r.raise_for_status();raw=bytearray()
  for part in r.iter_content(65536):
   raw.extend(part)
   if len(raw)>110*1024*1024:raise ValueError('Artifact byte budget')
  digest=artifact.get('digest')
  if digest and digest!='sha256:'+hashlib.sha256(raw).hexdigest():raise ValueError('GitHub artifact digest mismatch')
  target=Path(target);target.parent.mkdir(parents=True,exist_ok=True)
  with tempfile.TemporaryDirectory(prefix='verified-artifact-',dir=target.parent) as folder:
   folder=Path(folder)
   with zipfile.ZipFile(io.BytesIO(raw)) as bundle:
    if sum(i.file_size for i in bundle.infolist())>180*1024*1024:raise ValueError('Expanded artifact budget')
    for item in bundle.infolist():
     path=PurePosixPath(item.filename)
     if path.is_absolute() or '..' in path.parts or '\\' in item.filename or (item.external_attr>>16)&0o170000==0o120000:raise ValueError('Unsafe archive path')
    bundle.extractall(folder)
   if kind=='public':verify(folder)
   # Every consumer reads a fully verified, job-private extracted snapshot.
   target.mkdir(parents=True,exist_ok=True);shutil.copytree(folder,target,dirs_exist_ok=True)
  print(f'Restored verified {name} artifact {artifact["id"]} from main');return True
 print(f'No successful {name} artifact yet; committed last-good snapshot retained');return False
def prune():
 s=client()
 for name,keep in [(PUBLIC_NAME,1),(STATE_NAME,1)]:
  r=s.get(endpoint('actions/artifacts'),params=dict(name=name,per_page=100),timeout=30);r.raise_for_status();items=sorted(r.json()['artifacts'],key=lambda a:a['created_at'],reverse=True)
  protected=set();successful=0
  for artifact in items:
   run=s.get(endpoint('actions/runs/'+str(artifact['workflow_run']['id'])),timeout=30);run.raise_for_status();run=run.json()
   if run['status']!='completed':protected.add(artifact['id'])
   elif run['conclusion']=='success' and successful<keep:protected.add(artifact['id']);successful+=1
  for artifact in items:
   if artifact['id'] in protected:continue
   response=s.delete(endpoint(f"actions/artifacts/{artifact['id']}"),timeout=30);response.raise_for_status()
 print('Retained current publication/checkpoint and one completed last-good predecessor')
def prune_pages():
 """Consumed deployment transports are not rollback versions: Git backups are.

 Remove only known Pages transport archives from completed successful jobs,
 plus this job's archive after deploy-pages has returned success. Live/in-flight
 deployments from other runs remain protected.
 """
 s=client();r=s.get(endpoint('actions/artifacts'),params=dict(name='github-pages',per_page=100),timeout=30);r.raise_for_status()
 allowed={'.github/workflows/'+n for n in ['platform.yml','stations.yml','smoke.yml','smoke-hindcast.yml','unified-data.yml']}
 for artifact in r.json()['artifacts']:
  run_id=str(artifact['workflow_run']['id']);r=s.get(endpoint('actions/runs/'+run_id),timeout=30);r.raise_for_status();run=r.json()
  if run['path'] not in allowed or run.get('head_branch')!='main':continue
  if run_id!=os.getenv('GITHUB_RUN_ID') and (run['status']!='completed' or run['conclusion']!='success'):continue
  r=s.delete(endpoint(f"actions/artifacts/{artifact['id']}"),timeout=30);r.raise_for_status()
 print('Consumed successful Pages transport artifacts removed; Git rollback branches unchanged')
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('action',choices=['restore','inventory','verify','prune','prune-pages']);p.add_argument('--kind',choices=['public','state'],default='public');p.add_argument('--target',type=Path,default=Path('web/data/thailand'));a=p.parse_args()
 if a.action=='restore':restore(a.kind,a.target)
 elif a.action=='inventory':inventory(a.target)
 elif a.action=='verify':verify(a.target);print('Publication checksums passed')
 elif a.action=='prune-pages':prune_pages()
 else:prune()
