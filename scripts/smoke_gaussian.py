"""Independent numerical/GEOS publication gates for experimental column mass loading."""
from __future__ import annotations
import math
from pathlib import Path
from smoke_pipeline import load, atomic_json

PARAMETERS=dict(mode='horizontal_gaussian_puff',kx_m2_s=25.,ky_m2_s=25.,source_width_m=1000.,grid_m=1000.,cutoff_sigma=4.)
THRESHOLDS=[.01,.1,1.,10.,100.,1000.]
SURFACE_THRESHOLDS=[1.,5.,15.,25.,37.5,75.]
VERTICAL=dict(scenario_id="unallocated_grid_reference_H30_Kz1",declaration="experimental_sensitivity_not_calibrated",transport="surface_wind_transport",injection_height_agl_m=30.,initial_sigma_z_m=10.,kz_m2_s=1.,receptor_height_agl_m=2.,boundary="ground_reflection",dry_velocity_m_s=0.,wet_enabled=False)
QUASI_PARAMETERS=dict(PARAMETERS,mode="quasi_3d_gaussian_puff",vertical=VERTICAL)
VALIDATION='numerically_verified_experimental_not_observationally_validated'

def run_engine(command):
    import subprocess,time,psutil
    start=time.perf_counter();peak=0
    process=subprocess.Popen(command,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
    observed=psutil.Process(process.pid)
    while process.poll() is None:
        try:peak=max(peak,observed.memory_info().rss)
        except psutil.NoSuchProcess:pass
        time.sleep(.05)
    stdout,stderr=process.communicate()
    if process.returncode:raise RuntimeError(f'Engine failed: {stderr[-5000:]}')
    if stdout:print(stdout.strip(),flush=True)
    return dict(engine_elapsed_seconds=time.perf_counter()-start,peak_rss_bytes=peak,measurement='psutil sampled process RSS every 50ms; excludes Python postprocessing',exit_code=process.returncode)

def validate_polygon(fc,frame,surface=False):
    levels=SURFACE_THRESHOLDS if surface else THRESHOLDS
    band_key="concentration_band" if surface else "mass_loading_band"
    lower="concentration_lower_ugm3" if surface else "mass_loading_lower_kg_km2"
    upper_key="concentration_upper_ugm3" if surface else "mass_loading_upper_kg_km2"
    unit="ug/m3" if surface else "kg/km2"
    quantity="source_specific_surface_smoke_pm25" if surface else "vertically_integrated_pm25_mass_loading"
    from shapely.geometry import shape
    from shapely.ops import unary_union
    if fc.get('type')!='FeatureCollection' or not isinstance(fc.get('features'),list):raise ValueError('Invalid mass-loading GeoJSON')
    shapes=[]
    for feature in fc['features']:
        p=feature['properties'];band=p[band_key]
        if type(band) is not int or not 1<=band<=len(levels):raise ValueError('Invalid mass-loading band')
        upper=levels[band] if band<len(levels) else None
        if p.get('unit')!=unit or p.get('quantity')!=quantity or p[lower]!=levels[band-1] or p[upper_key]!=upper:raise ValueError('Wrong mass-loading quantity/units/threshold')
        if p['valid_time_utc']!=frame['valid_time_utc'] or p['forecast_hour']!=frame['forecast_hour']:raise ValueError('Mass-loading time mismatch')
        geom=shape(feature['geometry'])
        if geom.geom_type not in ('Polygon','MultiPolygon') or geom.is_empty or not geom.is_valid or not all(math.isfinite(v) for v in geom.bounds):raise ValueError('Invalid smoke polygon topology')
        if not (-180<=geom.bounds[0]<=geom.bounds[2]<=180 and -90<=geom.bounds[1]<=geom.bounds[3]<=90):raise ValueError('Invalid WGS84 polygon')
        shapes.append(geom)
    if shapes and sum(g.area for g in shapes)-unary_union(shapes).area>max(1e-12,sum(g.area for g in shapes)*1e-8):raise ValueError('Overlapping mass-loading bands')
    return shapes

def normalize_output(root,surface=False,preserve_geometry=False):
    """Clip to actual wind domain; topology-preserving 0.05-cell simplification.

    Process high to low bands and remove their union from lower bands, retaining
    exclusive intervals. Reject material area/extent changes; never buffer paths.
    """
    m=load(root/'manifest.json')
    if not m.get('concentration_available' if surface else 'mass_loading_available'):return
    stats_key='concentration_stats' if surface else 'mass_loading_stats'
    path_key='concentration_path' if surface else 'mass_loading_path'
    state_key='concentration_display_state' if surface else 'display_state'
    from pyproj import Transformer
    from shapely.geometry import shape,mapping,box,MultiPolygon
    from shapely.ops import transform,unary_union
    from shapely import make_valid,set_precision
    plane='+proj=laea +lat_0=8 +lon_0=100 +R=6371008.8 +units=m +no_defs'
    forward=Transformer.from_crs(4326,plane,always_xy=True).transform
    inverse=Transformer.from_crs(plane,4326,always_xy=True).transform
    def convert_frame(fc,frame,factor):
        bounds=frame[stats_key]['meteorological_bounds'];domain=box(*bounds)
        covered=None;covered_ll=None;original_covered=None;features=[];max_shift=0.;area_change=0.
        for feature in reversed(fc['features']):
            g=shape(feature['geometry'])
            if not g.is_valid:raise ValueError('Raw marching-squares topology invalid')
            g=set_precision(transform(forward,g.intersection(domain)),.00001)
            if g.is_empty:continue
            if fc.get('geometry_representation')=='cumulative_superlevel_candidates':
                original=g
                if original_covered is not None:g=g.difference(original_covered)
                original_covered=original if original_covered is None else unary_union([original_covered,original])
                if g.is_empty:continue
            tol=frame[stats_key]['grid_resolution_m']*factor
            small=g if preserve_geometry else g.simplify(tol,preserve_topology=True)
            if covered is not None:small=small.difference(covered)
            if small.is_empty:continue
            shift=0. if g.equals(small) else g.hausdorff_distance(small)
            change=g.symmetric_difference(small).area
            if shift>max(tol*2,0.02) or change>max(g.area*.05,max(tol,.01)**2):raise ValueError('Material polygon simplification error')
            max_shift=max(max_shift,shift);area_change+=change
            if small.geom_type=='Polygon':small=MultiPolygon([small])
            if small.geom_type!='MultiPolygon' or not small.is_valid:raise ValueError('Simplified topology invalid')
            covered=small if covered is None else unary_union([covered,small])
            geographic=transform(inverse,small)
            repair_area=0.
            if not geographic.is_valid:
                # Straight segments become very slightly curved under inverse
                # projection. Densify only such rings before a bounded repair.
                geographic=transform(inverse,small.segmentize(100.))
                geographic=make_valid(geographic,method='structure',keep_collapsed=False)
                if geographic.geom_type=='GeometryCollection':
                    geographic=unary_union([g for g in geographic.geoms if g.geom_type in ('Polygon','MultiPolygon')])
                back=transform(forward,geographic)
                repair_area=back.symmetric_difference(small).area
                if repair_area>max(1.,small.area*1e-5) or back.hausdorff_distance(small)>1.:raise ValueError('Material inverse-projection geometry repair')
            geographic=set_precision(geographic,1e-8)
            # Nonlinear inverse projection can give independently segmented shared
            # edges tiny slivers. Enforce exclusive intervals in final CRS too.
            if covered_ll is not None:geographic=geographic.difference(covered_ll)
            if geographic.is_empty:continue
            if geographic.geom_type=='Polygon':geographic=MultiPolygon([geographic])
            if geographic.geom_type!='MultiPolygon' or not geographic.is_valid:raise ValueError('Final WGS84 topology invalid')
            covered_ll=geographic if covered_ll is None else unary_union([covered_ll,geographic])
            feature=dict(feature,geometry=mapping(geographic));feature['properties']=dict(feature['properties'],inverse_projection_topology_repair_m2=repair_area)
            features.append(feature)
        fc['features']=list(reversed(features));fc['bands_exclusive']=True;fc['geometry_representation']='exclusive_isobands';fc['geometry_validation']=dict(method='Rust marching-squares superlevels + GEOS difference + topology-preserving simplification + wind-domain clip',max_shift_m=max_shift,symmetric_difference_m2=area_change,simplification_tolerance_m=frame[stats_key]['grid_resolution_m']*factor)
        if not features and fc['display_state']=='available':fc['display_state']='below_display_threshold'
        frame[state_key]=fc['display_state']
        validate_polygon(fc,frame,surface)
        return fc

    from copy import deepcopy
    from shapely.errors import GEOSException
    for frame in m['frames']:
        original=load(root/frame[path_key])
        last_error=None
        for factor in ((0.,) if preserve_geometry else (.05,.01,.001,0.)):
            try:
                fc=convert_frame(deepcopy(original),frame,factor)
                break
            except (ValueError,GEOSException) as error:
                last_error=error
        else:raise ValueError('No topology-safe polygon simplification: '+str(last_error))
        atomic_json(root/frame[path_key],fc)
    m['scientific_validation_status']=VALIDATION
    if surface:m['concentration_gate']=dict(available=True,status='numerical_raster_geometry_gates_passed_pending_observations')
    atomic_json(root/'manifest.json',m)
    if not surface and m.get('concentration_available'):normalize_output(root,True)

def validate_frame(root,m,f,validate_geometry=True):
    stats=f['mass_loading_stats'];p=m['dispersion_parameterization']['configuration']
    if stats['puffs_used']!=f['active_puffs']:raise ValueError('Gaussian must use every active puff')
    mass=f['mass_balance']['airborne_kg'];kept=mass*math.erf(p['cutoff_sigma']/math.sqrt(2))**2
    if not math.isclose(stats['airborne_mass_kg'],mass,abs_tol=1e-6,rel_tol=1e-8) or not math.isclose(stats['gaussian_truncation_kg'],mass-kept,abs_tol=1e-6):raise ValueError('Gaussian cutoff mass mismatch')
    r=load(root/f['raster_path']);ny,nx=r['shape'];values=r['values'];grid=r['grid_resolution_m']
    if r.get('unit')!='kg/km2' or r.get('quantity')!='vertically_integrated_pm25_mass_loading' or len(values)!=nx*ny or nx*ny>1_500_000 or grid not in (500,1000,2000,5000):raise ValueError('Invalid mass-loading raster')
    if any(v is not None and (not isinstance(v,(int,float)) or not math.isfinite(v) or v<0) for v in values):raise ValueError('Invalid raster value')
    total=math.fsum(v for v in values if v is not None)*grid*grid/1e6
    if not math.isclose(total,stats['integrated_mass_kg'],abs_tol=1e-5,rel_tol=1e-8):raise ValueError('Raster mass integral mismatch')
    if stats['output_domain_cropped_kg']<0 or not math.isclose(kept-total,stats['output_domain_cropped_kg'],abs_tol=1e-5,rel_tol=1e-8):raise ValueError('Raster crop mass accounting')
    # National mode publishes only surface smoke. It still checks every mass
    # raster/accounting term, but need not normalize an unpublished column layer.
    if not validate_geometry:return None
    fc=load(root/f['mass_loading_path']);validate_polygon(fc,f)
    if fc.get('bands_exclusive') is not True or fc.get('geometry_representation')!='exclusive_isobands':raise ValueError('Unprocessed cumulative contour candidates cannot be published')
    if fc.get('display_state')!=f.get('display_state') or f['display_state'] not in ('available','below_display_threshold','no_active_smoke'):raise ValueError('Invalid smoke display state')
    if not fc['features'] and f['display_state']=='available':raise ValueError('Available polygon missing')
    return fc


def validate_surface_frame(root,m,f):
    stats=f['concentration_stats'];r=load(root/f['surface_raster_path']);ny,nx=r['shape'];values=r['values'];grid=r['grid_resolution_m']
    if r.get('unit')!='ug/m3' or r.get('quantity')!='source_specific_surface_smoke_pm25' or len(values)!=ny*nx or ny*nx>1_500_000:raise ValueError('Invalid surface raster/units')
    if r['shape']!=f['mass_loading_stats']['shape'] or grid!=f['mass_loading_stats']['grid_resolution_m']:raise ValueError('Surface/mass grids differ')
    if any(v is not None and (not isinstance(v,(int,float)) or not math.isfinite(v) or v<0) for v in values):raise ValueError('Invalid surface concentration')
    integral=math.fsum(v for v in values if v is not None)*grid*grid/1e6
    if not math.isclose(integral,stats['surface_integral_ug_m3_km2'],abs_tol=1e-4,rel_tol=1e-8):raise ValueError('Surface integral mismatch')
    if stats['puffs_used']!=f['active_puffs'] or stats['receptor_height_agl_m']!=m['receptor_height_agl_m']:raise ValueError('Surface puff/receptor mismatch')
    v=m['vertical_parameterization'];v0=math.sqrt(2/math.pi)/v['initial_sigma_z_m']*1000
    if stats['maximum_ugm3']>f['mass_loading_stats']['maximum_kg_km2']*v0+1e-6:raise ValueError('Concentration exceeds normalized vertical density bound')
    fc=load(root/f['concentration_path']);validate_polygon(fc,f,True)
    if not fc.get('bands_exclusive') or fc.get('geometry_representation')!='exclusive_isobands':raise ValueError('Unprocessed concentration contours')
    if fc.get('display_state')!=f['concentration_display_state'] or (fc['display_state']=='available' and not fc['features']):raise ValueError('Concentration state mismatch')
    for p in fc['features']:
        if p['properties'].get('receptor_height_agl_m')!=m['receptor_height_agl_m'] or 'aqi_level' in p['properties']:raise ValueError('Surface quantity mixed with AQI')
    return fc
