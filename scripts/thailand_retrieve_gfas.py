"""Manual/resumable ADS request. Never accepts licences or logs credentials."""
import argparse,json,logging,os
from pathlib import Path
from datetime import date
from unified_common import save,load

def retrieve(day,config,output):
 import cdsapi
 date.fromisoformat(day)
 if config:os.environ['CDSAPI_RC']=str(Path(config).resolve())
 logging.disable(logging.CRITICAL)
 client=cdsapi.Client(quiet=True,debug=False,timeout=30,retry_max=0,wait_until_complete=False)
 request=dict(variable=['wildfire_flux_of_particulate_matter_d_2_5_µm'],date=[day],time=['00:00'],temporal_aggregation=['daily'],data_format='grib')
 output=Path(output);output.parent.mkdir(parents=True,exist_ok=True);jobfile=output.with_suffix('.job.json')
 if jobfile.exists():
  record=load(jobfile)
  if record['request']!=request:raise ValueError('Existing job belongs to another request')
  job=client.client.get_remote(record['request_id'])
 else:
  job=client.client.submit('cams-global-fire-emissions-gfas',request);save(jobfile,dict(request=request,request_id=job.request_id))
 state=job.status
 if job.results_ready:
  results=job.get_results();size=results.content_length
  if size is not None and size>40*1024*1024:raise ValueError('GFAS download exceeds 40 MiB budget')
  if not output.exists():
   pending=output.with_suffix('.pending');job.download(str(pending))
   if pending.stat().st_size>40*1024*1024:raise ValueError('GFAS download exceeded budget')
   os.replace(pending,output)
 return dict(status=state,ready=output.exists(),request_id=job.request_id)
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--date',required=True);p.add_argument('--config',type=Path);p.add_argument('--output',type=Path,default=Path('.private/unified/gfas-daily.grib'));a=p.parse_args();print(json.dumps(retrieve(a.date,a.config,a.output)))
