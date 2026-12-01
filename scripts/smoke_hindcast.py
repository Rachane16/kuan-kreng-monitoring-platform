"""Reconstruct real historical fire episodes using archived NOAA GFS fields.

Each episode has isolated scratch state and an immutable public run. This never
restores, advances, or overwrites the live smoke ledger/manifest.
"""
from __future__ import annotations
import argparse
from datetime import datetime, timedelta, timezone
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

from smoke_pipeline import adapt_events, adapt_wind, atomic_json, load, timestamp, validate_output

BUCKET = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com'
BOUNDS = (95., 3., 108., 14.)
# Native hourly GFS output exists through lead 120. Every episode stays below it.
EPISODES = {
    'august-13-16': ('2026-08-12', '2026-08-13', '2026-08-16', '2026-08-15'),
    'august-15-18': ('2026-08-14', '2026-08-15', '2026-08-18', '2026-08-17'),
    'august-27-30': ('2026-08-26', '2026-08-27', '2026-08-30', '2026-08-30'),
    'august31-september3': ('2026-08-30', '2026-08-31', '2026-09-03', '2026-09-03'),
    'september-6-9': ('2026-09-05', '2026-09-06', '2026-09-09', '2026-09-09'),
}


def iso(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat().replace('+00:00', 'Z')


def field_url(run, lead):
    d = datetime.fromtimestamp(run, timezone.utc)
    return f'{BUCKET}/gfs.{d:%Y%m%d}/{d:%H}/atmos/gfs.t{d:%H}z.pgrb2.0p25.f{lead:03d}'


def wind_range(index):
    rows = [line.split(':') for line in index.splitlines() if line.strip()]
    selected = []
    for i, row in enumerate(rows):
        if len(row) >= 6 and row[3] in ('UGRD', 'VGRD') and row[4] == '10 m above ground':
            if i+1 == len(rows):
                raise ValueError('Wind field has no bounded next byte offset')
            selected.append((row[3], int(row[1]), int(rows[i+1][1])-1))
    if len(selected) != 2 or {r[0] for r in selected} != {'UGRD', 'VGRD'}:
        raise ValueError('Require exactly one U/V pair at 10m')
    selected.sort(key=lambda r:r[1])
    if selected[0][2]+1 != selected[1][1]:
        raise ValueError('U/V records must be adjacent; refuse unrelated global fields')
    start, end = selected[0][1], selected[1][2]
    if not 0 < end-start+1 <= 8*1024*1024:
        raise ValueError('Unexpected wind byte-range budget')
    return start, end


def decode(path, run, lead):
    import numpy as np
    from eccodes import codes_grib_new_from_file, codes_get, codes_get_array, codes_release
    components, axes = {}, None
    with path.open('rb') as stream:
        while (message := codes_grib_new_from_file(stream)) is not None:
            try:
                get = lambda key: codes_get(message, key)
                name = get('shortName')
                base = datetime.strptime(str(get('dataDate'))+f"{get('dataTime'):04d}", '%Y%m%d%H%M').replace(tzinfo=timezone.utc)
                if name not in ('10u', '10v') or name in components or get('typeOfLevel') != 'heightAboveGround' or get('level') != 10:
                    raise ValueError('Unexpected wind field or height')
                if int(base.timestamp()) != run or int(get('endStep')) != lead or get('units') not in ('m s**-1', 'm/s'):
                    raise ValueError('Wrong GFS run/lead/units')
                if get('gridType') != 'regular_ll' or get('iScansNegatively') or get('jPointsAreConsecutive') or get('alternativeRowScanning') or get('uvRelativeToGrid'):
                    raise ValueError('Unsupported grid scanning/vector orientation')
                if any(abs(float(get(k))-.25)>1e-8 for k in ('iDirectionIncrementInDegrees','jDirectionIncrementInDegrees')):
                    raise ValueError('Require native 0.25-degree GFS')
                ni, nj = int(get('Ni')), int(get('Nj'))
                lon = float(get('longitudeOfFirstGridPointInDegrees'))+np.arange(ni)*.25
                lat = float(get('latitudeOfFirstGridPointInDegrees'))+np.arange(nj)*(.25 if get('jScansPositively') else -.25)
                if abs(lat[-1]-float(get('latitudeOfLastGridPointInDegrees')))>1e-6:
                    raise ValueError('Latitude scanning disagrees with GRIB endpoints')
                ys = np.where((lat>=BOUNDS[1]) & (lat<=BOUNDS[3]))[0]
                xs = np.where((lon>=BOUNDS[0]) & (lon<=BOUNDS[2]))[0]
                ys = ys[np.argsort(lat[ys])]
                if len(ys)!=int((BOUNDS[3]-BOUNDS[1])*4)+1 or len(xs)!=int((BOUNDS[2]-BOUNDS[0])*4)+1:
                    raise ValueError('Incomplete regional wind coverage')
                current_axes = (lat[ys].tolist(), lon[xs].tolist())
                if axes is not None and axes != current_axes:
                    raise ValueError('U/V axes differ')
                axes = current_axes
                values = np.asarray(codes_get_array(message, 'values')).reshape(nj, ni)[np.ix_(ys,xs)]
                if not np.isfinite(values).all() or (np.abs(values)>=150).any():
                    raise ValueError('Invalid regional wind values')
                components[name] = values.ravel().round(6).tolist()
            finally:
                codes_release(message)
    if set(components) != {'10u','10v'}:
        raise ValueError('Missing U or V')
    return dict(model_run_time=iso(run), forecast_hour=lead, valid_time=iso(run+lead*3600),
                u=components['10u'], v=components['10v']), axes


def download_wind(run, last, cache, existing=None):
    import requests
    if existing and existing.exists():
        w=load(existing)
        if w['model_run_time']==iso(run) and len(w['frames'])==last+1 and w.get('archive_verified') and w.get('bounds')==list(BOUNDS):
            return w
    cache.mkdir(parents=True,exist_ok=True)
    session=requests.Session()
    session.headers['User-Agent']='Kuan-Kreng-Smoke-Hindcast/1.0 (public NOAA archive; regional U/V only)'
    frames,axes=[],None
    for lead in range(last+1):
        url=field_url(run,lead)
        cached=cache/f'f{lead:03d}.json'
        if cached.exists() and load(cached).get('bounds')==list(BOUNDS):
            saved=load(cached); frame=saved['frame'];current_axes=tuple(saved['axes'])
        else:
            for attempt in range(4):
                try:
                    response=session.get(url+'.idx',timeout=45)
                    response.raise_for_status()
                    start,end=wind_range(response.text)
                    with session.get(url,headers={'Range':f'bytes={start}-{end}'},stream=True,timeout=90) as r:
                        if r.status_code!=206 or not r.headers.get('Content-Range','').startswith(f'bytes {start}-{end}/'):
                            raise ValueError('Server did not honor a bounded byte range; full-file download refused')
                        raw=bytearray()
                        for chunk in r.iter_content(64*1024):
                            raw.extend(chunk)
                            if len(raw)>end-start+1:raise ValueError('Oversized range response')
                    if len(raw)!=end-start+1 or not raw.startswith(b'GRIB') or not raw.endswith(b'7777'):
                        raise ValueError('Incomplete GRIB byte-range pair')
                    path=cache/f'f{lead:03d}.grib2'
                    path.write_bytes(raw)
                    frame,current_axes=decode(path,run,lead)
                    path.unlink()
                    frame.update(source_url=url,byte_range=f'{start}-{end}',raw_subset_sha256=hashlib.sha256(raw).hexdigest())
                    atomic_json(cached,dict(frame=frame,axes=current_axes,bounds=list(BOUNDS)))
                    break
                except (requests.RequestException,ValueError):
                    if attempt==3:raise
                    time.sleep(2**attempt)
            time.sleep(.15)
        if frame['model_run_time']!=iso(run) or frame['forecast_hour']!=lead:
            raise ValueError('Cached historical field belongs to another run/lead')
        if axes is not None and axes!=current_axes:raise ValueError('Grid changed within archived run')
        axes=current_axes;frames.append(frame)
        if lead%12==0 or lead==last: print(f'NOAA archive {iso(run)}: {lead+1}/{last+1} fields verified',flush=True)
    w=dict(schema_version=2,dataset_id='noaa_gfs_10m_wind',provider='NOAA NODD public GFS archive (AWS)',
           model_run_time=iso(run),retrieved_at_utc=iso(int(time.time())),native_resolution_degrees=.25,
           height_m=10,unit='m/s',row_order='south_to_north',column_order='west_to_east',flattening='row_major',
           latitudes=axes[0],longitudes=axes[1],bounds=list(BOUNDS),frames=frames,archive_verified=True,
           window_start_utc=frames[0]['valid_time'],window_end_utc=frames[-1]['valid_time'],
           interpolation={'spatial':'bilinear_uv','temporal':'linear_uv_no_extrapolation'},
           archive_note='Actual archived forecast run, not observed/reanalysis wind; not current wind shifted in time')
    w['content_sha256']=hashlib.sha256(json.dumps(w,separators=(',',':'),sort_keys=True).encode()).hexdigest()
    return w


def prune_history(output):
    """Keep original Phase2B and active runs; intermediate runs remain in Git."""
    manifest=load(output/'manifest.json');keep={manifest['active_run_id']}
    if (output/'phase2b-manifest.json').exists():keep.add(load(output/'phase2b-manifest.json')['active_run_id'])
    runs=(output/'runs').resolve()
    for identity in keep:
        target=(runs/identity).resolve()
        if target.parent!=runs or not (target/'metadata.json').is_file():raise ValueError('Missing protected historical run')
    removed=[]
    for old in runs.iterdir():
        if old.name in keep:continue
        target=old.resolve()
        if target.parent!=runs or not old.is_dir() or load(old/'metadata.json')['active_run_id']!=old.name:raise ValueError('Unsafe historical retention path')
        shutil.rmtree(target);removed.append(old.name)
    return removed


def reconstruct(case, data, engine, cache, quasi=False):
    from smoke_gaussian import PARAMETERS,normalize_output,run_engine
    model_date,first,last,preferred=EPISODES[case]
    run=timestamp(model_date+'T00:00:00Z')
    reference=timestamp(first+'T12:00:00Z')
    end=timestamp(last+'T12:00:00Z')
    final_lead=(end-run)//3600
    if end-reference!=72*3600 or final_lead>120:raise ValueError('Episode exceeds hourly native coverage')
    output=data/'smoke'/'history'/case
    wind=download_wind(run,final_lead,cache/case,output/'meteo.json.gz')
    met=None
    if quasi:
        from smoke_meteorology import acquire_archive,engine_met
        retained=output/'meteo-quasi3d.json.gz'
        met=load(retained) if retained.exists() else acquire_archive(run,final_lead,cache/case/'vertical')
        if met['run']!=iso(run) or len(met['frames'])!=final_lead+1:raise ValueError('Quasi-3D archived meteorology identity mismatch')
    index=load(data/'fire/index.json');hub=load(data/'manifest.json')
    events,hotspots,days,hashes=[],[],[],{}
    for date in index['dates']:
        if model_date<=date<=last:
            p=data/f'fire/daily/{date}.json';day=load(p)
            # Preserve the original acquisition times; never shift a source to another date.
            events.extend(e for e in adapt_events(day) if e['start']<=end)
            hotspots.extend(f for f in day['hotspots']['features'] if timestamp(f['properties']['acquired_utc'])<=end)
            hashes[date]=hashlib.sha256(p.read_bytes()).hexdigest()
            if first<=date<=last and day['by_source']['ALL']['observation_count']>0:
                days.append(dict(date=date,observations=day['by_source']['ALL']['observation_count'],
                                 grid_count=day['by_source']['ALL']['grid_count'],data_state=day['data_state'],
                                 valid_time_utc=date+'T12:00:00Z'))
    if not events or not days:raise ValueError('No real fire events in selected historical episode')
    payload=dict(schema_version=1,reference=reference,mock=False,dispersion=PARAMETERS,source_state='ok' if model_date>=index['dates'][0] and all(d['data_state']=='ok' for d in days) else 'partial',
                 events=events,winds=[adapt_wind(wind)],provenance=dict(
                     code_sha=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip(),
                     fire_commit=hub['sources']['fire']['commit_sha'],air_commit=None,
                     emission_files_sha256=hashes,wind_content_sha256=wind['content_sha256'],
                     wind_model_run_time=wind['model_run_time'],wind_retrieved_at_utc=wind['retrieved_at_utc'],
                     native_resolution_degrees=.25,weather_provider=wind['provider'],
                     time_basis='retrospective_reconstruction',observations_known_through_utc=iso(end),
                     forecast_skill_evaluation=False))
    with tempfile.TemporaryDirectory(prefix='hindcast-',dir=data.parent.parent) as temporary:
        if quasi:
            from smoke_gaussian import QUASI_PARAMETERS
            payload['dispersion']=QUASI_PARAMETERS
            payload['meteorology']=[engine_met(met)]
            payload['provenance']['vertical_meteorology_sha256']=hashlib.sha256(json.dumps(met,separators=(',',':'),sort_keys=True).encode()).hexdigest()
        tmp=Path(temporary);atomic_json(tmp/'input.json',payload)
        measured=run_engine([str(engine.resolve()),'--input',str(tmp/'input.json'),'--state',str(tmp/'isolated-state.bin'),'--output',str(tmp/'result')])
        processing_started=time.perf_counter()
        normalize_output(tmp/'result')
        m=validate_output(tmp/'result')
        postprocessing_seconds=time.perf_counter()-processing_started
        scientific_limitations=m['limitations']
        if len(m['frames'])!=73:raise ValueError('Historical episode must have complete 72-hour coverage')
        m.update(historical=True,case_id=case,time_basis='retrospective_reconstruction',runtime_measurement=measured,
                 provider=wind['provider'],meteorological_model='GFS 0.25° · 10m · archived forecast',
                 title=f'{first} – {last}',fire_dates=days,preferred_time_utc=preferred+'T12:00:00Z',
                 source_count=len(events),observations_count=len(hotspots),
                 release_scenario='Observed FIRMS acquisition times; independent daily full-grid fuel-specific mass; uniform 24h release',
                 warmup_start_utc=iso(run),source_history_complete_from_warmup=model_date>=index['dates'][0],automatic_update_target_minutes=None,
                 limitations=[
                     'Historical reconstruction using actual archived GFS forecast fields, not wind observations or a real-time forecast',
                     'Includes real FIRMS sources acquired after the reconstruction reference time; hindsight input, not forecast skill',
                     'Experimental horizontal Gaussian column mass loading; not surface concentration, AQI or health classification; no vertical motion',
                     'Constant Kx=Ky=25 m2/s experimental scenario, source sigma=1000/sqrt(12)m, rectangular 4-sigma cutoff; not observationally calibrated',
                     'Full-grid daily fuel scenario and uniform 24h release are assumptions, not observed burned area or burning duration',
                     'Puff mass exiting the native wind domain is recorded as exported; no current wind substituted for historical gaps'])
        run_dir=tmp/'result'/f"runs/{m['active_run_id']}"
        if quasi:
            m['limitations']=m['limitations'][:2]+scientific_limitations
            m['meteorological_model']='NOAA GFS 0.25° 10m transport + dynamic HPBL; optional verified wind profiles'
            m['meteorological_measurement']=met['measurement']
            m['python_postprocessing_seconds']=postprocessing_seconds
            m['phase2b_baseline_manifest_path']='phase2b-manifest.json'
        atomic_json(run_dir/'scenario.json',{k:v for k,v in payload.items() if k not in ('winds','meteorology')})
        atomic_json(run_dir/'hotspots.geojson',dict(type='FeatureCollection',features=hotspots))
        visible_wind=dict(wind,frames=[f for f in wind['frames'] if reference<=timestamp(f['valid_time'])<=end],
                          window_start_utc=iso(reference),window_end_utc=iso(end))
        atomic_json(run_dir/'wind.json',visible_wind)
        for frame in m['frames']:
            frame['observed_sources_count']=sum(e['start']<=timestamp(frame['valid_time_utc']) for e in events)
            for key in ['concentration_path','trajectory_path']+(['mass_loading_path','raster_path'] if m.get('mass_loading_available') else [])+(['surface_raster_path'] if m.get('concentration_available') else []):
                p=tmp/'result'/frame[key];p.with_suffix(p.suffix+'.gz').write_bytes(gzip.compress(p.read_bytes(),mtime=0));p.unlink();frame[key]+='.gz'
        p=run_dir/'wind.json';p.with_suffix('.json.gz').write_bytes(gzip.compress(p.read_bytes(),mtime=0));p.unlink()
        m['wind_path']=f"runs/{m['active_run_id']}/wind.json.gz"
        atomic_json(run_dir/'metadata.json',m);atomic_json(tmp/'result'/'manifest.json',m)
        validate_output(tmp/'result')
        public_bytes=sum(p.stat().st_size for p in (tmp/'result').rglob('*') if p.is_file())
        if public_bytes>(72 if quasi else 40)*1024*1024:raise ValueError('Historical episode exceeds compressed scientific output budget')
        output.mkdir(parents=True,exist_ok=True)
        target=output/f"runs/{m['active_run_id']}"
        if not target.exists():shutil.copytree(run_dir,target)
        (output/'meteo.json.gz').write_bytes(gzip.compress(json.dumps(wind,separators=(',',':')).encode(),mtime=0))
        if quasi:
            baseline=output/'phase2b-manifest.json'
            if not baseline.exists() and (output/'manifest.json').exists():shutil.copy2(output/'manifest.json',baseline)
            (output/'meteo-quasi3d.json.gz').write_bytes(gzip.compress(json.dumps(met,separators=(',',':')).encode(),mtime=0))
        atomic_json(output/'manifest.json',m)
        prune_history(output)
        print(json.dumps(dict(case=case,run_id=m['active_run_id'],historical=True,mock=False,real_fire_days=days,
                              source_grid_days=len(events),observations=len(hotspots),public_bytes=public_bytes,
                              nonempty_frames=sum(f['active_puffs']>0 for f in m['frames']),mass_balance=m['mass_balance'])),flush=True)
    return m


def catalog(data):
    root=data/'smoke';cases=[]
    for case in EPISODES:
        p=root/f'history/{case}/manifest.json'
        if not p.exists():continue
        m=validate_output(p.parent)
        if m.get('case_id')!=case or not m.get('historical'):raise ValueError('Invalid historical case identity')
        cases.append(dict(id=case,title=m['title'],manifest_path=f'history/{case}/manifest.json',
                          reference_time_utc=m['reference_time_utc'],end_time_utc=m['frames'][-1]['valid_time_utc'],
                          preferred_time_utc=m['preferred_time_utc'],fire_dates=m['fire_dates'],
                          observations_count=m['observations_count'],source_count=m['source_count']))
    cases.sort(key=lambda c:c['fire_dates'][-1]['date'],reverse=True)
    atomic_json(root/'catalog.json',dict(schema_version=1,cases=cases))
    return cases


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--case',choices=list(EPISODES))
    parser.add_argument('--catalog-only',action='store_true')
    parser.add_argument('--quasi',action='store_true')
    parser.add_argument('--data',type=Path,default=Path('web/data'))
    parser.add_argument('--cache',type=Path,default=Path('.private/historical-gfs'))
    parser.add_argument('--engine',type=Path,default=Path('wildfire_smoke_engine/target/release/wildfire_smoke_engine'))
    args=parser.parse_args()
    if not args.catalog_only:
        if not args.case:parser.error('--case is required')
        reconstruct(args.case,args.data,args.engine,args.cache,args.quasi)
    print(json.dumps({'historical_cases':len(catalog(args.data))}))
