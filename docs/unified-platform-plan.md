# Unified Thailand development prototype

งานทดลองในเครื่องบน `codex/unified-thailand-monitoring-v1` ตั้งจาก `03eddcc2017728b2b6d88c1e53385dac1edf16a4` ซึ่งมี Phase2C เดิมครบ ไม่ merge main ไม่ push branch และไม่ deploy Thailand Mode ก่อนเจ้าของตรวจ ใช้โครงการเดิม ไม่สร้าง Site/Cloud service ใหม่

ลำดับ:00 audit/baseline/boundary/GFAS →01 shared dynamic wind →02 mode router/shared map →03 national CAMS/ET/direct →04 FIRMS →05 massless trajectories using existing Rust RK2 →06 GFAS →07 original quasi3D adapter →08 manual-only automation/cache →09 software/regression/UI checks

เจ้าของปรับ scope ระหว่างทำ: MAIAC ใช้เฉพาะควนเคร็ง ไม่ดึงและไม่แสดงใน Thailand Mode; ยืนยันคง CAMS AOD550 → original ET โดยยอมรับ wavelength transfer ไม่เปลี่ยนเป็น AOD469 และไม่ใช้ Ångström สมมติ คง CAMS Direct PM2.5 เป็นคนละผลิตภัณฑ์

รักษา KK algorithms, source snapshots, fuel/peat emissions, historical smoke cases และ deep links ทุกชุด งานรอบนี้ตรวจ software, data integrity, units, geometry และ numerical accounting เท่านั้น ไม่ scientific validation, calibration, retraining หรือ external model comparison

หน้าเลือกโหมดโหลดข้อมูลตามโหมดเท่านั้น การเปลี่ยนโหมดใช้ navigation ใหม่พร้อม URL state เพื่อทำลาย map/RAF/fetch context เดิม ไม่มีการคัดลอกทั้ง application เฉพาะ domain controller/config แยก ใช้ shared wind interpolation/rendering, basemap controls, map initialization, common timeline/data rules และ Rust transport เดิม

National output namespace `web/data/thailand/`; private raw/model/cache/state under ignored `.private/unified/`. GFAS mass is separate from FIRMS detections and KK fuel emissions. No synthetic concentration, automatic ambient blending, fake ADM1, or paid infrastructure.
