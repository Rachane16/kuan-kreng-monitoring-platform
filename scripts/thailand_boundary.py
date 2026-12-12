"""Convert the supplied ADM0 without modifying its original files."""
import argparse,hashlib
from pathlib import Path
import shapefile
from shapely.geometry import shape,mapping
from shapely.ops import transform,unary_union
from pyproj import CRS,Transformer
from unified_common import save,stamp,GEOD

def build(source,output):
 source=Path(source);files=[source.with_suffix(s) for s in ['.shp','.shx','.dbf','.prj']]
 if not all(p.is_file() for p in files):raise ValueError('Require SHP, SHX, DBF and PRJ')
 crs=CRS.from_wkt(files[-1].read_text());to_ll=Transformer.from_crs(crs,4326,always_xy=True).transform
 geometry=unary_union([transform(to_ll,shape(s.__geo_interface__)) for s in shapefile.Reader(str(source),encoding='utf-8').shapes()])
 if not geometry.is_valid or geometry.geom_type not in ('Polygon','MultiPolygon'):raise ValueError('Invalid ADM0; original retained')
 display=geometry.simplify(.0025,preserve_topology=True)
 if not display.is_valid:raise ValueError('Invalid simplified ADM0')
 full_area=abs(GEOD.geometry_area_perimeter(geometry)[0]);display_area=abs(GEOD.geometry_area_perimeter(display)[0])
 if abs(display_area/full_area-1)>.01:raise ValueError('Simplification changes area by >1%')
 def fc(g):return dict(type='FeatureCollection',features=[dict(type='Feature',properties=dict(name='ประเทศไทย',iso3='THA',admin_level=0,source='User supplied geoBoundaries ADM0'),geometry=mapping(g))])
 output=Path(output);save(output/'boundary-full.geojson.gz',fc(geometry));save(output/'boundary.geojson',fc(display))
 meta=dict(crs='EPSG:4326',admin_level=0,bounds=list(geometry.bounds),source_crs=crs.to_string(),originals_unchanged=True,source_files={p.name:dict(sha256=hashlib.sha256(p.read_bytes()).hexdigest(),bytes=p.stat().st_size) for p in files},simplification_tolerance_degrees=.0025,geodesic_area_m2=full_area,display_area_relative_change=display_area/full_area-1,generated_at_utc=stamp())
 save(output/'boundary-metadata.json',meta);return meta
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--source',type=Path,required=True);p.add_argument('--output',type=Path,default=Path('web/data/thailand'));a=p.parse_args();print(build(a.source,a.output))
