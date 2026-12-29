-- Standalone CI / test database only, never run on an imported catalogue.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT FROM rooms) OR EXISTS (SELECT FROM academic_term) THEN
   RAISE EXCEPTION 'P1 test fixture requires an empty room catalogue';
 END IF;
END $$;
insert into rooms(id,name,building,capacity,status,note) values (1,'105-G2','Tòa G2',60,'AVAILABLE','Phòng học tiêu chuẩn · máy chiếu, điều hòa'),(2,'201-G2','Tòa G2',100,'AVAILABLE','Phòng học lớn · máy chiếu, điều hòa'),(3,'Hội trường 3-G3','Tòa G3',300,'AVAILABLE','Hội trường · âm thanh tiêu chuẩn'),(4,'302-G2','Tòa G2',45,'MAINTENANCE','Đang bảo trì hệ thống điện'),(5,'401-E3','Tòa E3',80,'LOCKED','Đang kiểm tra an toàn, không khả dụng') on conflict do nothing;
insert into room_calendar(room_id,kind,title,start_at,end_at,occupied_until) select 1,'TEACHING','Lịch học mẫu · Lập trình căn bản',((current_date+d)+time '08:00') at time zone 'Asia/Ho_Chi_Minh',((current_date+d)+time '10:00') at time zone 'Asia/Ho_Chi_Minh',((current_date+d)+time '10:15') at time zone 'Asia/Ho_Chi_Minh' from generate_series(1,90) d where extract(isodow from current_date+d) in (1,3,5) and not exists(select 1 from room_calendar c where c.room_id=1 and c.start_at=((current_date+d)+time '08:00') at time zone 'Asia/Ho_Chi_Minh') on conflict do nothing;
insert into room_calendar(room_id,kind,title,start_at,end_at,occupied_until) select 2,'ROOM_CHANGE','Lịch đổi phòng học phần mẫu',((current_date+d)+time '13:00') at time zone 'Asia/Ho_Chi_Minh',((current_date+d)+time '15:00') at time zone 'Asia/Ho_Chi_Minh',((current_date+d)+time '15:15') at time zone 'Asia/Ho_Chi_Minh' from generate_series(1,90) d where extract(isodow from current_date+d)=2 and not exists(select 1 from room_calendar c where c.room_id=2 and c.start_at=((current_date+d)+time '13:00') at time zone 'Asia/Ho_Chi_Minh') on conflict do nothing;
COMMIT;
