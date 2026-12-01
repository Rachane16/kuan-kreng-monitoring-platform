"""Non-mock Gaussian acceptance at 8 Sep 2026 19:00 Asia/Bangkok.

Uses actual retained historical wind and original acquisition/mass, isolated
state, no new services. --benchmark measures same real frame sensitivity.
"""
import argparse,copy,gzip,hashlib,json,subprocess,tempfile
from pathlib import Path
from smoke_pipeline import load,adapt_events,adapt_wind,atomic_json,timestamp,validate_output
from smoke_gaussian import PARAMETERS,normalize_output,run_engine

def acceptance(data,engine,output,benchmark=False):
    wind=load(data/'smoke/history/september-6-9/meteo.json.gz')
    ref=timestamp('2026-09-08T12:00:00Z')
    w=adapt_wind(wind);w['frames']=[f for f in w['frames'] if f['time']<=ref]
    events=[]
    for day in ['2026-09-05','2026-09-06','2026-09-07','2026-09-08']:
        events.extend(e for e in adapt_events(load(data/f'fire/daily/{day}.json')) if e['start']<=ref)
    source=dict(schema_version=1,reference=ref,mock=False,dispersion=PARAMETERS,source_state='ok',events=events,winds=[w],provenance=dict(purpose='actual historical numerical acceptance; not original forecast skill',wind_model_run_time=wind['model_run_time'],code_sha=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()))
    configs=[dict(PARAMETERS)]
    if benchmark:configs += [dict(PARAMETERS,cutoff_sigma=3.),dict(PARAMETERS,grid_m=500.),dict(PARAMETERS,grid_m=2000.),dict(PARAMETERS,kx_m2_s=10.,ky_m2_s=10.),dict(PARAMETERS,kx_m2_s=100.,ky_m2_s=100.)]
    evidence=[]
    output.mkdir(parents=True,exist_ok=True)
    for i,config in enumerate(configs):
        with tempfile.TemporaryDirectory(prefix='kk-gaussian-acceptance-') as directory:
            tmp=Path(directory);payload=dict(source,dispersion=config);atomic_json(tmp/'input.json',payload)
            command=[str(engine.resolve()),'--input',str(tmp/'input.json'),'--state',str(tmp/'state.bin'),'--output',str(tmp/'result')]
            measured=run_engine(command);normalize_output(tmp/'result');m=validate_output(tmp/'result');f=m['frames'][0];fc=load(tmp/'result'/f['mass_loading_path'])
            if not fc['features'] or f['active_puffs']<=128:raise ValueError('Real acceptance must contain polygons from >128 active puffs')
            checksum=hashlib.sha256((tmp/'state.bin').read_bytes()).hexdigest()
            if i==0:
                run_engine(command)
                if checksum!=hashlib.sha256((tmp/'state.bin').read_bytes()).hexdigest():raise ValueError('Nonempty Gaussian restart changed NOW checkpoint')
                atomic_json(output/'acceptance-polygons.geojson',fc)
            row=dict(parameters=config,measurement=measured,valid_time_utc=f['valid_time_utc'],polygon_bands=len(fc['features']),geojson_bytes=len(json.dumps(fc,separators=(',',':')).encode()),gzip_bytes=len(gzip.compress(json.dumps(fc,separators=(',',':')).encode(),mtime=0)),mass_balance=f['mass_balance'],diagnostics=f['mass_loading_stats'],checkpoint_sha256=checksum)
            evidence.append(row)
    atomic_json(output/'benchmark.json',dict(mock=False,scientific_mode='horizontal_gaussian_puff',acceptance_local_time='2026-09-08T19:00:00+07:00',wind_model_run_time=wind['model_run_time'],wind_bounds=wind['bounds'],cases=evidence))
    print(json.dumps(dict(real_acceptance_passed=True,configurations=len(evidence),output=str(output))))
    return evidence

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--data',type=Path,default=Path('web/data'));p.add_argument('--engine',type=Path,default=Path('wildfire_smoke_engine/target/release/wildfire_smoke_engine'));p.add_argument('--output',type=Path,default=Path('.private/gaussian-verification'));p.add_argument('--benchmark',action='store_true');a=p.parse_args();acceptance(a.data,a.engine,a.output,a.benchmark)
