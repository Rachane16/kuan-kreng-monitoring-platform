# Shared wind engine

DONE: `web/wind.js` ใช้ร่วมทั้งสองโหมด: native U/V, bilinear space, adjacent-hour interpolation ภายใน run เดียว, particle trails/fading และ arrow fallback มี density/speed/trail/opacity/pause; visual speed ไม่แก้ m/s ที่รายงานหรือ Rust transport ลด motion เป็น static arrows ปิด RAF เมื่อ hidden/moving/paused และถอด listeners เมื่อเปลี่ยนหน้า

`choose()` ตรวจ AOI และ valid time ก่อนเลือก source: OneData เฉพาะใกล้ปัจจุบันที่มี frame และครอบคลุมจริง; otherwise actual GFS forecast/archive; pinned smoke weather ห้าม fallback ไป current snapshot ช่องว่างเป็น NoData OneData ที่มีอยู่ครอบคลุมควนเคร็ง ไม่ครอบคลุมประเทศไทยจึงใช้ GFS national โดยไม่ขยายหรือคาดเดานอกขอบเขต

National adapter `scripts/thailand_wind.py` ใช้ decoder/provenance เดิม (`smoke_meteorology.py`) โดยเพิ่ม bounds/horizon ที่มีค่าเริ่มต้นเดิม Regional SEA [90,0,112,26], native0.25°, 105×89 จุด U10/V10/HPBL ใช้ source NOAA NOMADS จริงและเก็บ immutable hourly cache แยก `.private/unified/weather` ตัว decoder ตรวจ run/units/stepType/checksum/shape ก่อนสร้าง engine field

Actual run test 12Dec2026: run10Dec18UTC archive46frames และ11Dec18UTC94frames ถึง15Dec15UTC ทั้ง renderer/Rust ใช้ arrays ชุดเดียวกัน Source download 1,988,386 +4,015,224 bytes compressed public wind ~5MiB การเรียก NOAA serialized/paced0.6s ไม่รวมค่ารอ network เก็บ source time เดิม ไม่อ้าง retrieval ว่าเป็น model initialization

ข้อจำกัด: รุ่นต้นแบบมีสอง run ที่รับจริง ไม่อ้างว่ามี archive ทุกวันที่เลือก; เกิน coverage เป็น NoData Live refresh ต้องรับ run ใหม่ ไม่ใช้ timestamp ปัจจุบันทับ run เก่า CI schedule ยังไม่เปิด
