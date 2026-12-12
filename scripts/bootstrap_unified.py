"""Decrypt the owner's hash-pinned model only inside the ephemeral private job."""
import base64,hashlib,os
from pathlib import Path
import requests
ENCRYPTED_SHA='a95ecf82a96e6d75d2343f0287da7d1939d20a94128ab6e8c1be130e345aab7a'
MODEL_SHA='f83e49358768b0854ffc3f77a2e9c3766155230f602d733fcbbbb2409eebd37d'
def bootstrap(root=Path('.private/unified')):
 from cryptography.hazmat.primitives.ciphers.aead import AESGCM
 root.mkdir(parents=True,exist_ok=True)
 key=base64.b64decode(os.environ['MODEL_DECRYPT_KEY_B64'],validate=True)
 if len(key)!=32:raise ValueError('Original model key contract')
 with requests.get('https://raw.githubusercontent.com/Rachane16/kuan-kreng-maiac-pm25/main/models/Extra_Trees_model.pkl.aesgcm',timeout=60,stream=True) as response:
  response.raise_for_status();raw=bytearray()
  for part in response.iter_content(65536):
   raw.extend(part)
   if len(raw)>3*1024*1024:raise ValueError('Encrypted model byte budget')
 if hashlib.sha256(raw).hexdigest()!=ENCRYPTED_SHA:raise ValueError('Original encrypted model checksum changed')
 plain=AESGCM(key).decrypt(bytes(raw[:12]),bytes(raw[12:]),b'kkpsf-extra-trees-v1')
 if hashlib.sha256(plain).hexdigest()!=MODEL_SHA:raise ValueError('Original plaintext model checksum')
 path=root/'Extra_Trees_model.pkl';path.write_bytes(plain);path.chmod(0o600)
 config=root/'ads.cdsapirc';config.write_text(os.environ['UNIFIED_ADS_CONFIG'],encoding='utf-8');config.chmod(0o600)
 print('Original ET checksum verified; model and ADS config available only in private job directory')
if __name__=='__main__':bootstrap()
