"""Adapt pinned Phase 1 data, run Rust, validate and atomically publish smoke.

Uses shared source snapshots and, in quasi-3D mode, verified regional NOAA fields.
Durable .smoke-state belongs on the smoke-state branch, never Pages/cache.
"""
from __future__ import annotations
import argparse
from datetime import datetime, timezone, timedelta
import gzip
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def timestamp(s):
    d = datetime.fromisoformat(s.replace('Z', '+00:00'))
    if d.utcoffset() is None:
        raise ValueError('Timestamp must include timezone')
    return int(d.timestamp())


def load(p):
    return json.loads(gzip.decompress(p.read_bytes())) if p.suffix == '.gz' else json.loads(p.read_text(encoding='utf-8'))


def atomic_json(p, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix('.pending')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')
    tmp.replace(p)


def adapt_wind(w):
    if w.get('unit') != 'm/s' or w.get('height_m') != 10:
        raise ValueError('Require validated 10m m/s U/V')
    if w.get('dataset_id') != 'noaa_gfs_10m_wind':
        raise ValueError('This adapter requires the verified NOAA Phase 1 contract')
    # Any Open-Meteo adapter must validate its own units/axes/run first; never relabel.
    return dict(run=w['model_run_time'], latitudes=w['latitudes'], longitudes=w['longitudes'],
                frames=[dict(time=timestamp(f['valid_time']), u=f['u'], v=f['v']) for f in w['frames']])


def adapt_events(day):
    if day.get('model_id') != 'full_grid_1km_v1':
        raise ValueError('Unknown emission method')
    events, seen = [], set()
    for f in day['by_source']['ALL']['cells']['features']:
        p = f['properties']
        # Stable event identity deliberately excludes upstream content/retrieval hashes.
        identity = f"{day['date']}:{p['grid_id']}:uniform24h_including_peat_v1"
        if identity in seen:
            raise ValueError('Duplicate ALL grid/day')
        seen.add(identity)
        mass = p['emission_kg']  # Includes peat exactly as existing fuel-specific scenario.
        if not isinstance(mass, (int, float)) or not math.isfinite(mass) or mass < 0:
            raise ValueError('Invalid emission mass')
        total = sum(x['emission_kg'] for x in p['fuels'])
        if not math.isclose(mass, total, abs_tol=1e-6):
            raise ValueError('Fuel mass does not match cell total')
        # Existing source grid is UTM 47N; centroid in native metric coordinates.
        from shapely.geometry import shape
        from shapely.ops import transform
        from pyproj import Transformer
        to_utm = Transformer.from_crs(4326, 32647, always_xy=True).transform
        to_ll = Transformer.from_crs(32647, 4326, always_xy=True).transform
        point = transform(to_utm, shape(f['geometry'])).centroid
        lon, lat = to_ll(point.x, point.y)
        events.append(dict(id=identity, grid_id=p['grid_id'], start=timestamp(p['first_acquired_utc']),
                           mass_kg=mass, lon=lon, lat=lat))
    return events


def prepare(data, durable, reference, code_sha, quasi=False):
    manifest = load(data / 'manifest.json')
    wind = load(data / 'air/wind_gfs.json')
    met=None
    if quasi:
        from smoke_meteorology import acquire_current,engine_met
        pack=hashlib.sha256(wind['model_run_time'].encode()).hexdigest()[:16]
        met,wind=acquire_current(timestamp(wind['model_run_time']),reference,durable/'met-cache'/pack)
        public=durable/'current-regional-wind.json.gz';public.parent.mkdir(parents=True,exist_ok=True)
        public.write_bytes(gzip.compress(json.dumps(wind,separators=(',',':')).encode(),mtime=0))
    current = adapt_wind(wind)
    durable.mkdir(parents=True, exist_ok=True)
    archive_path = durable / 'winds.json.gz'
    archives = [load(p) for p in sorted((durable/'wind').glob('*.json.gz'))] if (durable/'wind').exists() else (json.loads(gzip.decompress(archive_path.read_bytes())) if archive_path.exists() else [])
    # Keep earlier frames of the same run (current upstream uses a moving start).
    existing = next((w for w in archives if w['run'] == current['run']), None)
    if existing:
        merged = {f['time']: f for f in existing['frames']}
        merged.update({f['time']: f for f in current['frames']})
        current['frames'] = sorted(merged.values(), key=lambda f: f['time'])
    # Old runs retain historical frames and one bracketing hour, not 72h of obsolete forecasts.
    archives = [dict(w,frames=[f for f in w['frames'] if f['time']<=reference+3600]) for w in archives if w['run'] != current['run']]
    retention_start=reference-96*3600
    if (durable/'state.json').exists():
        previous=load(durable/'state.json')
        if previous.get('active_puffs',0)>0:retention_start=min(retention_start,previous['replay_required_from_utc'])
    archives = [w for w in archives if w['frames'] and w['frames'][-1]['time'] >= retention_start]
    archives.append(current)
    archives.sort(key=lambda w: timestamp(w['run']))
    events, states, files, hotspots = [], [], {}, []
    complete_days = set()
    # Reconcile revisions of recent independent daily scenarios, never resurrect Sept fires in Nov wind.
    dates = load(data / 'fire/index.json')['dates']
    start = datetime.fromtimestamp(reference-96*3600, timezone.utc).date().isoformat()
    stop = datetime.fromtimestamp(reference, timezone.utc).astimezone(timezone(timedelta(hours=7))).date().isoformat()
    for date in dates:
        if not start <= date <= stop:
            continue
        path = data / f'fire/daily/{date}.json'
        day = load(path)
        events.extend(adapt_events(day))
        if day['data_state'] == 'ok':
            complete_days.add(date)
        if date == stop:
            states.append(day['data_state'])
        files[date] = hashlib.sha256(path.read_bytes()).hexdigest()
        hotspots.extend(day['hotspots']['features'])
    # Explicitly withdrawn events replay as zero mass only for complete revised days.
    previous_events = load(durable/'events.json') if (durable/'events.json').exists() else []
    current_ids = {e['id'] for e in events}
    for old in previous_events:
        if old['id'].split(':')[0] in complete_days and old['id'] not in current_ids:
            events.append(dict(old, mass_kg=0))
    source_state = 'ok' if states and all(s == 'ok' for s in states) else 'partial'
    from smoke_gaussian import PARAMETERS
    payload = dict(schema_version=1, reference=reference, mock=False, source_state=source_state,dispersion=PARAMETERS,
                   events=events, winds=archives, provenance=dict(
                       code_sha=code_sha,
                       air_commit=manifest['sources']['air']['commit_sha'],
                       fire_commit=manifest['sources']['fire']['commit_sha'],
                       emission_files_sha256=files,
                       wind_content_sha256=wind['content_sha256'],
                       wind_model_run_time=wind['model_run_time'],
                       wind_retrieved_at_utc=wind['retrieved_at_utc'],
                       native_resolution_degrees=wind['native_resolution_degrees'],
                       first_available_wind_utc=datetime.fromtimestamp(min(w['frames'][0]['time'] for w in archives), timezone.utc).isoformat()))
    if quasi:
        from smoke_gaussian import QUASI_PARAMETERS
        payload['dispersion']=QUASI_PARAMETERS
        met_dir=durable/'met';met_dir.mkdir(exist_ok=True)
        path=met_dir/(hashlib.sha256(met['run'].encode()).hexdigest()[:16]+'.json.gz')
        path.write_bytes(gzip.compress(json.dumps(engine_met(met),separators=(',',':')).encode(),mtime=0))
        payload['meteorology']=[load(p) for p in sorted(met_dir.glob('*.json.gz'))]
        payload['meteorology']=[m for m in payload['meteorology'] if m['run'] in {w['run'] for w in archives}]
        retained_runs={hashlib.sha256(m['run'].encode()).hexdigest()[:16] for m in payload['meteorology']}
        for old in met_dir.glob('*.json.gz'):
            if old.name.removesuffix('.json.gz') not in retained_runs:old.unlink()
        # Delete only verified obsolete cache packs inside this task's cache root.
        # Keep the source hours of every run still required by the active state.
        cache_root=(durable/'met-cache').resolve()
        required_runs={m['run'] for m in payload['meteorology']}
        for old in cache_root.iterdir():
            marker=old/'f000.json.gz'
            if old.is_dir() and marker.exists() and load(marker)['run'] not in required_runs:
                target=old.resolve()
                if target.parent!=cache_root:raise ValueError('Unsafe meteorological cache path')
                shutil.rmtree(target)
        if sum(p.stat().st_size for p in durable.rglob('*') if p.is_file())>200*1024*1024:raise ValueError('Quasi-3D archive exceeds 200 MiB budget; checkpoint retained, explicit replay/archive review required')
        payload['provenance']['vertical_meteorology_measurement']=met['measurement']
        payload['provenance']['vertical_meteorology_sha256']=hashlib.sha256(json.dumps(met,separators=(',',':'),sort_keys=True).encode()).hexdigest()
    return payload, archives, dict(type='FeatureCollection', features=hotspots)


def validate_output(root):
    m = load(root / 'manifest.json')
    if m['schema_version'] != 1 or m['mock'] or m['scientific_mode'] not in ('trajectory_only','horizontal_gaussian_puff','quasi_3d_gaussian_puff'):
        raise ValueError('Invalid production scientific mode')
    quasi=m['scientific_mode']=='quasi_3d_gaussian_puff'
    gaussian=m['scientific_mode'] in ('horizontal_gaussian_puff','quasi_3d_gaussian_puff')
    if quasi:
        if not m.get('concentration_available') or not m.get('physics_configuration_complete') or m.get('units',{}).get('concentration')!='ug/m3' or m.get('concentration_gate',{}).get('status')!='numerical_raster_geometry_gates_passed_pending_observations':raise ValueError('Unvalidated quasi-3D metadata')
    elif m['concentration_available']:raise ValueError('Concentration is unavailable in horizontal mode')
    if gaussian:
        from smoke_gaussian import VALIDATION
        if not m.get('mass_loading_available') or m.get('scientific_validation_status')!=VALIDATION or m.get('units',{}).get('mass_loading')!='kg/km2':raise ValueError('Unvalidated Gaussian metadata')
    elif m.get('mass_loading_available'):raise ValueError('Trajectory is not mass loading')
    base = timestamp(m['reference_time_utc'])
    if not 1 <= len(m['frames']) <= 73:
        raise ValueError('Invalid forecast length')
    for i, f in enumerate(m['frames']):
        if f['forecast_hour'] != i or timestamp(f['valid_time_utc']) != base + i*3600:
            raise ValueError('Frame time mismatch')
        if gaussian:
            from smoke_gaussian import validate_frame
            for key,folder,ext in [('mass_loading_path','mass_loading','geojson'),('raster_path','raster','json')]:
                expected=f"runs/{m['active_run_id']}/{folder}/f{i:03}.{ext}"
                if f.get(key,'').removesuffix('.gz')!=expected:raise ValueError('Gaussian path crosses run')
            validate_frame(root,m,f)
        if quasi:
            expected=f"runs/{m['active_run_id']}/surface_raster/f{i:03}.json"
            if f.get('surface_raster_path','').removesuffix('.gz')!=expected:raise ValueError('Surface raster crosses run')
            from smoke_gaussian import validate_surface_frame
            validate_surface_frame(root,m,f)
        for key in ['concentration_path', 'trajectory_path']:
            p = root / f[key]
            if not p.resolve().is_relative_to(root.resolve()):
                raise ValueError('Unsafe frame path')
            fc = load(p)
            if fc['type'] != 'FeatureCollection' or not isinstance(fc['features'], list):
                raise ValueError('Invalid GeoJSON')
            if key == 'concentration_path' and quasi:continue
            if key == 'concentration_path' and fc['features']:
                raise ValueError('Unvalidated concentration polygon')
            for item in fc['features']:
                if item['geometry']['type'] != 'LineString' or len(item['geometry']['coordinates']) < 2:
                    raise ValueError('Invalid trajectory geometry')
                props = item['properties']
                if timestamp(props['valid_time_utc']) != base+i*3600:
                    raise ValueError('Trajectory time mismatch')
                if len(props['point_times_utc']) != len(item['geometry']['coordinates']):
                    raise ValueError('Trajectory vertex times missing')
                for lon, lat in item['geometry']['coordinates']:
                    if not math.isfinite(lon+lat) or not -180 <= lon <= 180 or not -90 <= lat <= 90:
                        raise ValueError('Invalid WGS84')
        b=f['mass_balance']
        if abs(b['residual_kg']) > max(1, b['released_kg'])*1e-7:
            raise ValueError('Mass balance')
    return m


def run(data, durable, engine, reference, code_sha, quasi=False):
    started = time.perf_counter()
    payload, archives, hotspots = prepare(data, durable, reference, code_sha,quasi)
    with tempfile.TemporaryDirectory(prefix='smoke-', dir=data.parent.parent) as tmp:
        tmp = Path(tmp)
        atomic_json(tmp/'input.json', payload)
        # Engine may only mutate staging. Failed integration/validation leaves checkpoint intact.
        if (durable/'state.bin').exists():
            shutil.copy2(durable/'state.bin', tmp/'state.bin')
            shutil.copy2(durable/'state.json', tmp/'state.json')
        subprocess.run([str(engine.resolve()), '--input', str(tmp/'input.json'), '--state', str(tmp/'state.bin'), '--output', str(tmp/'output')], check=True)
        from smoke_gaussian import normalize_output
        normalize_output(tmp/'output')
        m = validate_output(tmp/'output')
        atomic_json(tmp/'output'/f"runs/{m['active_run_id']}/wind.json",load(durable/'current-regional-wind.json.gz') if quasi else load(data/'air/wind_gfs.json'))
        # Compress each lazy-load frame independently. Never commit changing rasters/GRIB.
        for f in m['frames']:
            for key in ['concentration_path', 'trajectory_path']+(['mass_loading_path','raster_path'] if m.get('mass_loading_available') else [])+(['surface_raster_path'] if m.get('concentration_available') else []):
                path=tmp/'output'/f[key]
                path.with_suffix(path.suffix+'.gz').write_bytes(gzip.compress(path.read_bytes(),mtime=0))
                path.unlink()
                f[key]+='.gz'
        m['wind_path']=f"runs/{m['active_run_id']}/wind.json.gz"
        wind_path=tmp/'output'/f"runs/{m['active_run_id']}/wind.json"
        wind_path.with_suffix('.json.gz').write_bytes(gzip.compress(wind_path.read_bytes(),mtime=0))
        wind_path.unlink()
        atomic_json(tmp/'output'/f"runs/{m['active_run_id']}/metadata.json",m)
        atomic_json(tmp/'output'/'manifest.json',m)
        validate_output(tmp/'output')
        if sum(p.stat().st_size for p in (tmp/'output').rglob('*') if p.is_file())>(72 if quasi else 40)*1024*1024:raise ValueError('Compressed smoke run exceeds budget; keep last good snapshot')
        atomic_json(tmp/'output'/f"runs/{m['active_run_id']}/hotspots.geojson", hotspots)
        output = data/'smoke'
        output.mkdir(parents=True, exist_ok=True)
        run_path = f"runs/{m['active_run_id']}"
        if (output/run_path/'metadata.json').exists():
            # Idempotent rerun: immutable files and original successful publication time.
            m=load(output/run_path/'metadata.json')
        else:
            shutil.copytree(tmp/'output'/run_path, output/run_path)
        # Manifest is the final publication pointer, after immutable run files validate.
        atomic_json(output/'manifest.json', m)
        for name in ['state.bin','state.json']:
            shutil.copy2(tmp/name, durable/name)
        # Per-model-run packs keep unchanged history immutable and reduce binary Git churn.
        wind_dir=durable/'wind';wind_dir.mkdir(exist_ok=True)
        retained=set()
        for field in archives:
            name=hashlib.sha256(field['run'].encode()).hexdigest()[:16]+'.json.gz'
            retained.add(name)
            compressed=gzip.compress(json.dumps(field,separators=(',',':')).encode(),mtime=0)
            path=wind_dir/name
            if not path.exists() or path.read_bytes()!=compressed:
                path.write_bytes(compressed)
        for old in wind_dir.glob('*.json.gz'):
            if old.name not in retained:old.unlink()
        if (durable/'winds.json.gz').exists():(durable/'winds.json.gz').unlink()
        atomic_json(durable/'events.json', payload['events'])
        # Keep 3 recent immutable runs, not 73*unbounded runs in Pages.
        runs=sorted((output/'runs').iterdir(),key=lambda p:load(p/'metadata.json')['published_at_utc'],reverse=True)
        keep={m['active_run_id']}|{p.name for p in [p for p in runs if p.name!=m['active_run_id']][:2]}
        for old in runs:
            if old.name not in keep:
                if not old.resolve().is_relative_to((output/'runs').resolve()):
                    raise ValueError('Unsafe smoke retention path')
                shutil.rmtree(old)
        stats=dict(run_id=m['active_run_id'], reference_time_utc=m['reference_time_utc'],
                   frames=len(m['frames']), status=m['status'], elapsed_seconds=time.perf_counter()-started,
                   checkpoint_sha256=hashlib.sha256((durable/'state.bin').read_bytes()).hexdigest(),
                   public_bytes=sum(p.stat().st_size for p in output.rglob('*') if p.is_file()),
                   durable_bytes=sum(p.stat().st_size for p in durable.rglob('*') if p.is_file()),
                   mass_balance=m['mass_balance'])
        atomic_json(durable/'last_success.json', stats)
        print(json.dumps(stats))
        return stats


if __name__ == '__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--data',type=Path,default=Path('web/data'))
    p.add_argument('--durable',type=Path,default=Path('.smoke-state'))
    p.add_argument('--engine',type=Path,default=Path('wildfire_smoke_engine/target/release/wildfire_smoke_engine'))
    p.add_argument('--reference',help='UTC ISO; default actual current UTC hour')
    p.add_argument('--quasi',action='store_true',help='Separate quasi-3D state; keep horizontal output as fallback')
    a=p.parse_args()
    ref=timestamp(a.reference) if a.reference else int(datetime.now(timezone.utc).timestamp())//3600*3600
    code=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
    run(a.data,a.durable,a.engine,ref,code)
    if a.quasi:
        try:run(a.data,a.durable/'quasi3d',a.engine,ref,code,True)
        except Exception as error:
            # Horizontal publication succeeded independently. Never fabricate a zero
            # concentration when NOAA/physics fails; retain its verified fallback.
            m=load(a.data/'smoke/manifest.json');m['concentration_gate']=dict(available=False,reason='Quasi-3D unavailable; verified horizontal fallback: '+str(error)[:500]);atomic_json(a.data/'smoke/manifest.json',m)
            print('::warning::Quasi-3D unavailable; verified Phase 2B layer retained: '+str(error)[:500],flush=True)
