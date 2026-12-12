# Thailand air quality

DONE: CAMS Global ผ่าน Open-Meteo ครบ 368 native0.4° cells ที่ตัดกับ ADM0 จริง, WGS84 overlap area weights, 97 provider hourly frames (past24+forecast73). Native timestep3h/provider1h ระบุชัด Model initialization ไม่เปิดเผยจาก provider จึงเก็บ null ไม่เดาจาก retrieval time

ตัวเลือกแยก: CAMS AOD550 ไม่มีหน่วย; CAMS AOD550 → original ExtraTrees PM2.5; CAMS Direct PM2.5 รับค่าตรงไม่ผ่าน ET ไม่ผสมสองผลิตภัณฑ์ เจ้าของยืนยันใช้ CAMS550 → ET ต่อ ไม่มี spectral conversion หรือ AOD469 substitution

โมเดลเดิม ExtraTreesRegressor200trees feature `AOD 0.47` sklearn1.4.2; ถอดรหัสจาก encrypted artifact ที่เจ้าของระบุด้วย Windows DPAPI-protected config เดิม เก็บ plain model เฉพาะ ignored `.private/unified/Extra_Trees_model.pkl` ไม่เก็บ key/config/model ใน Git/Pages ไม่มี training/calibration ใหม่ การถ่ายโอนพื้นที่และช่วงคลื่นยังเป็น experimental แม้เจ้าของยอมรับ

ใช้ shared `KKData.concentration`: PM1=.80PM2.5−.71, PM0.1=.14PM2.5−.40 ค่าติดลบเป็น NoData การเลือกเวลา explicit ต้องมี frame ตรงเวลา ไม่ยืมใกล้เคียง Silent fallback ถูกทดสอบ ไม่มีค่าฝุ่นอนาคตจาก MAIAC

MAIAC อยู่เฉพาะ Kuan Kreng Mode ตาม scope ล่าสุด ไม่มีตัวเลือก/ข้อมูล/งาน refresh MAIAC ระดับประเทศ

Reproduce (repo root, private environment): `python scripts/thailand_air.py --model .private/unified/Extra_Trees_model.pkl` ต้องมี original model ที่เจ้าของอนุญาตแล้ว Public requests cache/retry/byte budget; บันทึก SHA256/sourceURL/retrieval; `save` ใช้ temp+os.replace. Snapshot เปลี่ยนเมื่อ batch validation ผ่านทั้งหมด หากไม่มี model จะระบุ ET blocked ไม่ใช้ direct แทน ET
