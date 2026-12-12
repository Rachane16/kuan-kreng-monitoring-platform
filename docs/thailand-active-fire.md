# Thailand active fire

DONE: `scripts/thailand_fire.py` รับ official NASA FIRMS SouthEast Asia7d CSV: MODIS C6.1, NOAA20 VIIRS C2, NOAA21 VIIRS C2 ไม่อ้าง S-NPP ที่ feed ชุดนี้ไม่มี เก็บ acquisition UTC, Thai calendar day, FRP MW, original confidence, actual satellite, product และ stable detection ID

ทดสอบจริง: 15,262 regional observations /4,401 inside Thailand /8 Thai dates (UTC feed เปลี่ยนวันไทย). ADM0 จาก shapefile เจ้าของ full geometry ใช้ point-in-polygon ไม่ใช้ bbox แทนประเทศ ก่อนแสดงกรอง acquisition<=selected time; วันที่หายเป็น NoData ไม่มีอนาคตหรือค่าศูนย์สมมติ Chart แสดงเฉพาะวันที่ตรวจพบจริง

ไม่มี national fuel classification, peat loading, area-burned conversion หรือ emissions จาก detection count/FRP จุดหนึ่งเป็นการตรวจพบ ไม่เท่ากับเหตุไฟหนึ่งเหตุหรือพื้นที่ไหม้จริง เก็บ daily files incremental รวมประวัติเดิมตาม detection ID Source failure ระบุ unavailable; หากทั้งชุดไม่มี usable observations จะคง snapshot ก่อนหน้า

Reproduce: `python scripts/thailand_fire.py` ข้อมูลสาธารณะไม่ใช้ MAP_KEY สำหรับ recent feeds นี้ ข้อจำกัด: recent7d และ retained local days เท่านั้น การย้อนหลังไกลต้องนำเข้าจริงเพิ่ม ไม่แทนด้วยข้อมูล KK
