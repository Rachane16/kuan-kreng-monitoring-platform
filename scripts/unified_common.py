"""Shared national prototype I/O, provenance and geographic cell accounting."""
import gzip,hashlib,json,math,os,time
from datetime import datetime,timezone
from pathlib import Path
import requests
from pyproj import Geod

DOMAINS={'thailand':[97.,5.,106.,21.],'regional':[90.,-12.,142.,26.]}
GEOD=Geod(ellps='WGS84')
def stamp():return datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
def digest(raw):return hashlib.sha256(raw).hexdigest()
def load(path):
 p=Path(path);raw=p.read_bytes();return json.loads(gzip.decompress(raw) if p.suffix=='.gz' else raw)
def save(path,value):
 p=Path(path);p.parent.mkdir(parents=True,exist_ok=True);raw=json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
 if p.suffix=='.gz':raw=gzip.compress(raw,mtime=0)
 temp=p.with_name(p.name+'.tmp');temp.write_bytes(raw);os.replace(temp,p)
def fetch(url,params=None,cache=Path('.private/unified/cache'),max_bytes=12*1024*1024,ttl=1800):
 cache.mkdir(parents=True,exist_ok=True);key=digest((url+json.dumps(params or {},sort_keys=True)).encode());p=cache/(key+'.json')
 if p.exists() and time.time()-p.stat().st_mtime<ttl:return load(p)
 for attempt in range(3):
  try:
   with requests.get(url,params=params,stream=True,timeout=60) as r:
    r.raise_for_status();chunks=[];size=0
    for part in r.iter_content(65536):
     size+=len(part)
     if size>max_bytes:raise ValueError('Public response exceeds byte budget')
     chunks.append(part)
   raw=b''.join(chunks);record=dict(url=r.url,retrieved_at_utc=stamp(),sha256=digest(raw),body=raw.decode('utf-8-sig'),bytes=size);save(p,record);return record
  except (requests.RequestException,ValueError):
   if attempt==2:raise
   time.sleep(2**attempt)
def cell_area(lon,lat,resolution):
 h=resolution/2;area,_=GEOD.polygon_area_perimeter([lon-h,lon+h,lon+h,lon-h],[lat-h,lat-h,lat+h,lat+h]);return abs(area)
def flux_mass(flux,lon,lat,resolution,seconds):
 if not all(math.isfinite(v) for v in [flux,lon,lat,resolution,seconds]) or flux<0 or seconds<=0:raise ValueError('Invalid emission flux/time')
 return flux*cell_area(lon,lat,resolution)*seconds
