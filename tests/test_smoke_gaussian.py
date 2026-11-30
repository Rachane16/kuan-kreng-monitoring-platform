import sys,unittest,copy,os,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import smoke_gaussian as G
sys.path.pop(0)

class GaussianGateTests(unittest.TestCase):
    @unittest.skipUnless(os.environ.get('KK_CONTOUR_TEST_FIXTURE'),'cross-language fixture is enabled by smoke-verify CI')
    def test_actual_rust_marching_squares_all_16_cases_have_valid_geos_topology(self):
        from shapely.geometry import shape
        rows=json.loads(Path(os.environ['KK_CONTOUR_TEST_FIXTURE']).read_text(encoding='utf-8'))
        self.assertEqual([r['case'] for r in rows],list(range(16)))
        for row in rows:
            covered=None
            for f in reversed(row['features']):
                g=shape(f['geometry']);self.assertTrue(g.is_valid,row['case'])
                band=g if covered is None else g.difference(covered)
                self.assertTrue(band.is_valid,row['case'])
                covered=g if covered is None else covered.union(g)
    def feature(self):
        return dict(type='FeatureCollection',features=[dict(type='Feature',geometry=dict(type='Polygon',coordinates=[[[100,8],[100.1,8],[100,8.1],[100,8]]]),properties=dict(valid_time_utc='2026-09-08T12:00:00Z',forecast_hour=48,mass_loading_band=1,mass_loading_lower_kg_km2=.01,mass_loading_upper_kg_km2=.1,unit='kg/km2',quantity='vertically_integrated_pm25_mass_loading'))])
    def test_wrong_units_time_and_self_intersection_refused(self):
        frame=dict(valid_time_utc='2026-09-08T12:00:00Z',forecast_hour=48)
        fc=self.feature();self.assertEqual(len(G.validate_polygon(fc,frame)),1)
        for key,value in [('unit','µg/m3'),('forecast_hour',0),('mass_loading_upper_kg_km2',15.)]:
            bad=copy.deepcopy(fc);bad['features'][0]['properties'][key]=value
            with self.assertRaises(ValueError):G.validate_polygon(bad,frame)
        fc['features'][0]['geometry']['coordinates']=[[[100,8],[100.1,8.1],[100,8.1],[100.1,8],[100,8]]]
        with self.assertRaises(ValueError):G.validate_polygon(fc,frame)
    def test_overlapping_bands_refused(self):
        fc=self.feature();fc['features']*=2
        with self.assertRaises(ValueError):G.validate_polygon(fc,dict(valid_time_utc='2026-09-08T12:00:00Z',forecast_hour=48))
    def test_no_health_thresholds_or_vertical_shortcut(self):
        self.assertEqual(G.THRESHOLDS,[.01,.1,1.,10.,100.,1000.])
        self.assertNotIn('receptor_height',G.PARAMETERS)
        self.assertEqual(G.PARAMETERS['cutoff_sigma'],4.)
