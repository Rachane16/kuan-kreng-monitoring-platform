"""Recent official FIRMS feeds; detections only, never national fuel emissions."""
import argparse,csv,io,json,hashlib,math
from pathlib import Path
from datetime import datetime,timezone,timedelta
from shapely.geometry import shape,Point
from shapely.ops import unary_union
from unified_common import fetch,save,load,stamp,DOMAINS
FEEDS={'MODIS':'modis-c6.1/csv/MODIS_C6_1_SouthEast_Asia_7d.csv','NOAA-20':'noaa-20-viirs-c2/csv/J1_VIIRS_C2_SouthEast_Asia_7d.csv','NOAA-21':'noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_7d.csv'}
def parse(text,satellite,boundary):
 rows=[];ids=set()
 for row in csv.DictReader(io.StringIO(text)):
  lon,lat=float(row['longitude']),float(row['latitude']);clock=str(row['acq_time']).zfill(4);t=datetime.fromisoformat(row['acq_date']+'T'+clock[:2]+':'+clock[2:]+':00+00:00')
  if not -180<=lon<=180 or not -85<lat<85:raise ValueError('Invalid FIRMS coordinate')
  west,south,east,north=DOMAINS['regional']
  if not west<=lon<=east or not south<=lat<=north:continue
  if t>datetime.now(timezone.utc)+timedelta(minutes=5):raise ValueError('Future FIRMS acquisition')
  actual=row.get('satellite') or satellite;identity=hashlib.sha256(f'{actual}|{t.isoformat()}|{lon}|{lat}|{row.get("instrument","")}'.encode()).hexdigest()[:24]
  if identity in ids:continue
  ids.add(identity);frp=float(row['frp']) if row.get('frp') else None
  if frp is not None and (not math.isfinite(frp) or frp<0):raise ValueError('Invalid FRP')
  rows.append(dict(type='Feature',geometry=dict(type='Point',coordinates=[lon,lat]),properties=dict(id=identity,satellite=actual,product=satellite,acquired_utc=t.isoformat().replace('+00:00','Z'),thai_date=(t+timedelta(hours=7)).date().isoformat(),frp_mw=frp,confidence=row.get('confidence'),inside_thailand=boundary.covers(Point(lon,lat)))))
 return rows
def sync(output):
 root=Path(output);boundary=unary_union([shape(f['geometry']) for f in load(root/'boundary-full.geojson.gz')['features']]);features={};sources=[]
 for satellite,path in FEEDS.items():
  try:
   source=fetch('https://firms.modaps.eosdis.nasa.gov/data/active_fire/'+path,max_bytes=20*1024*1024)
   for row in parse(source['body'],satellite,boundary):features[row['properties']['id']]=row
   sources.append(dict(satellite=satellite,status='available',**{k:v for k,v in source.items() if k!='body'}))
  except Exception as e:sources.append(dict(satellite=satellite,status='unavailable',reason=type(e).__name__))
 if not features:raise ValueError('No validated recent regional FIRMS detections; retain last good snapshot')
 days={}
 for feature in features.values():days.setdefault(feature['properties']['thai_date'],[]).append(feature)
 index=[]
 for day,rows in sorted(days.items()):
  payload=dict(type='FeatureCollection',features=rows,schema_version=1,mock=False,sources=sources,generated_at_utc=stamp(),date=day,time_zone='Asia/Bangkok',quantity='active_fire_detections',national_count=sum(f['properties']['inside_thailand'] for f in rows))
  save(root/f'fire/{day}.geojson.gz',payload);index.append(dict(date=day,path=f'fire/{day}.geojson.gz',national_count=payload['national_count'],regional_count=len(rows)))
 previous=load(root/'fire/index.json') if (root/'fire/index.json').exists() else dict(days=[])
 keep={d['date']:d for d in previous['days']};keep.update({d['date']:d for d in index});save(root/'fire/index.json',dict(schema_version=1,mock=False,days=sorted(keep.values(),key=lambda d:d['date']),sources=sources,generated_at_utc=stamp(),note='Seven-day public feeds; missing dates outside retained coverage are NoData, not zero fires. No S-NPP feed claimed.'))
 return dict(days=len(index),real_detections=len(features),national=sum(f['properties']['inside_thailand'] for f in features.values()),sources=sources)
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--output',type=Path,default=Path('web/data/thailand'));a=p.parse_args();r=sync(a.output);print({k:v for k,v in r.items() if k!='sources'})
