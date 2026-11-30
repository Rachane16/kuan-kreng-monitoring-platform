import sys,unittest,copy
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import smoke_gaussian as G
sys.path.pop(0)

class GaussianGateTests(unittest.TestCase):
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
