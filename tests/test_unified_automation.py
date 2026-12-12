import sys,tempfile,unittest,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from unified_common import save,load
from unified_artifacts import inventory,verify
from refresh_thailand import retain,pin_previous_wind
class AutomationContracts(unittest.TestCase):
 def test_checksum_rejects_incomplete_or_modified_publication(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);save(root/'cams.json',dict(mock=False,value=3));inventory(root);verify(root);save(root/'cams.json',dict(mock=False,value=4))
   with self.assertRaises(ValueError):verify(root)
 def test_private_models_can_never_enter_public_inventory(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);(root/'model.pkl').write_bytes(b'private')
   with self.assertRaises(ValueError):inventory(root)
 def test_public_staging_may_live_in_private_parent_without_publishing_parent(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)/'.private'/'staging'/'thailand';save(root/'status.json',dict(mock=False,status='updated'));inventory(root);verify(root)
   self.assertEqual(set(load(root/'publication.json')['files']),{'status.json'})
 def test_pinning_preserves_actual_old_wind_before_live_replacement(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);save(root/'smoke/manifest.json',dict(frames=[dict(trajectory_path='runs/old/trajectories/f000.geojson.gz')]))
   save(root/'wind/index.json',dict(runs=[dict(path='wind/old.json.gz')]));save(root/'wind/old.json.gz',dict(run='actual old run'));pin_previous_wind(root);save(root/'wind/old.json.gz',dict(run='replacement'))
   path=load(root/'smoke/manifest.json')['wind_paths'][0];self.assertEqual(load(root/'smoke'/path)['run'],'actual old run')
 def test_retention_keeps_active_and_prior_without_touching_outside(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp)/'thailand';other=Path(tmp)/'unrelated';other.mkdir();(other/'keep.txt').write_text('keep')
   for run in ['001','002','003']:
    save(root/f'smoke/runs/{run}/data.json',dict(run=run))
   save(root/'smoke/manifest.json',dict(frames=[dict(trajectory_path='runs/002/trajectories/f000.geojson.gz')]));save(root/'wind/index.json',dict(runs=[]));retain(root)
   self.assertTrue((root/'smoke/runs/002').exists());self.assertTrue((root/'smoke/runs/003').exists());self.assertFalse((root/'smoke/runs/001').exists());self.assertTrue((other/'keep.txt').exists())
if __name__=='__main__':unittest.main()
