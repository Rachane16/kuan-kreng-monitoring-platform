import copy
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from sync_onedata_wind import normalize

def fixture():
    h=dict(parameterUnit='m.s-1',parameterCategory=2,nx=2,ny=2,lo1=100,lo2=100.25,la1=8,la2=7.75,dx=.25,dy=.25,refTime='2026-11-30T06:00:00+00:00')
    return dict(model='gfs_0p25',refTime=h['refTime'],forecastHour=8,validTime='2026-11-30T14:00:00+00:00',stale=False,
        records=[dict(header=dict(h,parameterNumber=2),data=[1,2,3,4]),dict(header=dict(h,parameterNumber=3),data=[5,6,7,8])])

class OneDataWind(unittest.TestCase):
    def test_native_north_to_south_vectors_reverse_rows_without_changing_values(self):
        d=normalize(fixture(),datetime(2026,11,30,14,tzinfo=timezone.utc))
        self.assertEqual(d['latitudes'],[7.75,8])
        self.assertEqual(d['frames'][0]['u'],[3,4,1,2])
        self.assertEqual(d['frames'][0]['v'],[7,8,5,6])
        self.assertEqual(len(d['frames']),1)
        self.assertEqual(d['window_start_utc'],d['window_end_utc'])
    def test_invalid_units_grid_time_or_vectors_are_rejected(self):
        for kind in ['units','grid','time','vector']:
            d=copy.deepcopy(fixture())
            if kind=='units': d['records'][0]['header']['parameterUnit']='knots'
            if kind=='grid': d['records'][1]['header']['la1']=9
            if kind=='time': d['validTime']='2026-11-30T15:00:00+00:00'
            if kind=='vector': d['records'][0]['data'][0]=float('nan')
            with self.subTest(kind=kind),self.assertRaises(ValueError): normalize(d)
