# Platform V2: audit และขอบเขตการเปลี่ยน

Baseline 30 พ.ย. 2569: platform d8ecb15, MAIAC upstream 919e75b
เก็บ ZIP พร้อม SHA256 และคู่มือกู้คืนที่ `D:\LAB Emission\outputs\platform-v2-baseline-20261130\README.md`
งานใหม่อยู่บน `codex/platform-v2`; production main ยังแยกจากการพัฒนา

## ผลตรวจระบบเดิม

- platform: Leaflet ดูแล geometry, popup และ overlay; MapLibre ใช้เฉพาะแผนที่ฐาน
  `web/model.js` เลือกข้อมูล; `scripts/sync_data.py` ตรวจทั้งชุดก่อนเผยแพร่ snapshot โดย pin source commit
- upstream: `cams/fetch.py`, `process.py`, `forecast.py`, `refresh.py` ใช้ ADS
  hourly schema ผูกกับ 121 ชั่วโมงและ forecast cycle ที่ทราบค่า
  daily = ET(mean ของ AOD รายชั่วโมง) แตกต่างจาก mean(ET ของแต่ละชั่วโมง)
  โมเดล AES-GCM เดิมรับ feature `AOD 0.47`; ห้ามฝึกใหม่หรือแทนด้วยโมเดลจำลอง
- ขอบเขต EPSG:32647, กริดรายงาน 1 km 1,052 ช่อง และน้ำหนักพื้นที่ตัดขอบเขตคงเดิม
  CAMS native 0.4° เก็บ geometry แยก ห้ามอ้างเป็นข้อมูล native 1 km
- MAIAC Standard/NRT และ FIRMS ยังคง acquisition/QA และการนับกริดไม่ซ้ำเดิม
- RMWeather: `scripts/sync_data.py` ใช้ gateway `/api/v1/data/wind` เป็น snapshot
  `assets/map-engine.js` มี bilinear U/V และอนุภาคลม แต่ snapshot ไม่รับประกัน 73 valid times
  ใช้เป็นแนวทาง renderer; forecast ต้องนำเข้าจาก NOAA และตรวจ run/lead/time จริง
- AirThai มีทั้งค่ารายนาทีและค่าเฉลี่ยชั่วโมงที่ครบแล้ว; ไม่สร้างค่า forecast

## ส่วนที่จะปรับตามลำดับ

1. เพิ่ม Open-Meteo ingestion แยกจาก ADS legacy, ตรวจ response/units/native coordinates,
   เก็บ CAMS ET, direct PM2.5 และ AOD550 แยกชุดพร้อม provenance
2. schema V2 rolling ปัจจุบัน UTC ถึง +72h รวม 73 จุด และ past24h;
   validator อ่าน legacy ได้ โดยไม่บังคับ Open-Meteo ต้องมี model_run_time ที่ API ไม่เปิดเผย
3. เพิ่ม GFS0.25° U/V10m subregion, run เดียว, cache และ last-known-good
4. frontend source selector และ exact-time controller ร่วมกับลม; ไม่ใช้เวลาข้างเคียงแทนค่าที่หาย
5. ปรับ typography/toolbar/sidebar/legend/chart/drawer ทั้งสามโหมดตามภาพ
6. workflow แยก preview ไม่มี production deploy, regression + API + browser verification

## ข้อกำหนดการเผยแพร่

ต้องแสดงตัวอย่างข้อมูลจริง ผลการตรวจโมเดลเดิม schema และแผน rollback ก่อนขอ merge
หากการตรวจบางส่วนยังไม่ผ่าน ต้องระบุสถานะตามจริงและคง production รุ่นเดิม
ไม่ใช้บริการเสียเงิน; ตรวจ Open-Meteo fair-use และ Actions/storage ก่อนเปิด schedule
