# Thailand smoke engine

DONE trajectories: `smoke_tracks` เป็น binary เพิ่มใน Rust crate เดิม ใช้ WGS84 RK2 300s และ U/V interpolation เดิม ไม่สร้างมวลสมมติให้ FIRMS ไม่ต้องมี GFAS ตรวจ no-future/dedup/actual weather coverage จาก acquisition time ถึง reference; missing history กับ spatial exits แยกกัน Public path timestamps เป็น acquisition/hourly/terminal จริง

Actual run: 3,523 regional detections ที่มี weather history จริง,73hourframes ตั้งแต่12Dec2026 15UTC ถึง15Dec15UTC รวม private ทุก source แต่แสดง128 representative paths ตาม stable ID พร้อม metadataชัดเจน FIRMS point markers แสดง actual observations อิสระทั้งหมด ไม่มีการตีความเส้นทางเป็นพื้นที่ไหม้/มวล/ความเข้มข้น

DONE Rust quantitative run:814 real GFAS positive cells,423,467.9642486418kg actual24h mean source interval11Dec00–12Dec00UTC, verified regional GFS+HPBL. Original H30m,sigmaZ10m,Kz1m²/s,receptor2m,ground reflection,surface-wind transport,dry deposition0/wetoff ตาม referenceเดิม ไม่ฝึก/สอบเทียบใหม่ ไม่ต่อมวลการปล่อยอนาคตหรือบวก emission จาก FIRMS/KK

Regional software capacity: national inputระบุ bounded150,000puffs (originalKKdefault100,000ยังเดิม),5km exact Gaussian cell-area means เพื่อไม่เกิน1.5millionrastercells เพดาน output1km/2km ไม่เหมาะกับ SEA domain ทั้งหมด ไม่มีการอ้างว่าความละเอียดลม0.25°ดีขึ้น Actual active110,935puffs,engine130.361s,73frames,residual2.9827788e−8kg/unresolved0kg atNOW

National outputมีเฉพาะ surface concentration vectors + massless trajectories ในหน้า Smoke/Overview ไม่แสดง massloading/footprint/fuel controls Column mass rastersและledgerตรวจ privateเพื่อบัญชีมวล แต่ไม่ส่ง column contours ที่ไม่ได้ใช้ไปbrowser Surface normalization ต้องได้ exclusive validWGS84 isobands,all-puff usage,2m receptor/ugm3 units,raster integrals/mass residualผ่าน ก่อน final manifest pointer ไม่สร้างค่าศูนย์แทน failure

DONE surface gatesครบ73frames: exact nativeWGS84 GEOS difference/clip ไม่ลดจุด ไม่buffer ไม่ฉายกลับซ้ำ แยกexclusivebandsตามthresholdเดิม1/5/15/25/37.5/75µg/m³ ใช้33.063s; originalKKnormalizerไม่เปลี่ยน ผ่านall-mass-rasterintegralsและledgerพร้อมsurfaceintegral/unit/receptor/topology. Browser NOW/+72hแสดงจริง ไม่เรียกAQI และไม่บวกค่ากับambient

Stateแยก `.private/unified/state/gfas`,raw/outputstageแยก `.private/unified/gfas-stage` ไม่มีแก้ `.smoke-state` หรือ historical KK cases Raw GRIB,HPBL,state,full raster ไม่เข้า Git/Pages

ข้อจำกัด: surface smoke เป็น instantaneous source-specific experimental cellmean ไม่ใช่ AQI/ambient total; regional planar LAEA diffusion approximation เดิม centered100E8N ยังไม่ได้ validateเชิงสังเกตการณ์ระดับประเทศ; GFASหนึ่งวันไม่แทนประวัติทุกวัน; FIRMS seven-daycoverage ไม่ครบทุกเหตุไฟ; เส้นทางเลือก128เพื่อperformance ไม่แสดงทุก sourceพร้อมกัน
