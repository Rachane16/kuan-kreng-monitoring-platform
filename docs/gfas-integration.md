# Real GFAS integration

DONE data access: ใช้ ADS config เดิมผ่าน `CDSAPI_RC` เฉพาะ process ไม่พิมพ์/คัดลอก credentials ลง repo Licence เดิมได้รับการยอมรับไว้แล้ว ไม่มีการรับข้อตกลงใหม่แทนเจ้าของ

Official current request schema ยืนยันจาก catalogue/form: variable=`wildfire_flux_of_particulate_matter_d_2_5_µm`, date,time,temporal_aggregation,data_format. Form ไม่มี area filter จึงรับ bounded one-variable GRIB แล้ว crop regional locally Version2026 supports hourly/daily, native0.1°

Actual small probe:10Dec2026 00UTC hourly, successful90.8kB, GRIB `pm2p5fire`, `kg m**-2 s**-1`, avg step0–1h, valid01UTC ไม่ตีความ instant การทดสอบจริงถัดมา11Dec00UTC daily233kB, avg step0–24h valid12Dec00UTC

`scripts/thailand_gfas.py` รับเฉพาะ daily24h interval จริงเพื่อใช้ uniform24h temporal allocation ของ engine เดิม ไม่ยืด hourly data เป็น24h. SEA [90,0,112,26] มี57,200cells/814positive; total423,467.9642486418kg. Mass=real mean flux × geodesic WGS84 cell area ×86,400s, reject missing/nonfinite/negative flux, wrong variable/units/grid/interval และduplicatecell-period. Zero flux remains measured zero

`scripts/thailand_retrieve_gfas.py --date 2026-12-11 --config <local ADS config>` resumable cached job ID ไม่ส่งคำขอใหม่ซ้ำ; ready/download/size budget40MiB ก่อนรับไฟล์ มีการทดสอบ resume กับ successful job จริงแล้ว ไม่ใช้ endpoint modelled/guessed

Raw GRIB, full events, authentication, engine inputs/checkpoints เก็บ private เท่านั้น Public metadataมี period/checksum/unit ไม่มี key. GFAS เป็นมวลแยก ไม่บวก FIRMS detections หรือ fuel-specific KK emission ซ้ำ ไม่สร้าง future fire flux อัตโนมัติ
