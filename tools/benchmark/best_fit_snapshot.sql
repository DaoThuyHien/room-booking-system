BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='20s';
SET LOCAL lock_timeout='2s';
SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh';
WITH bounds AS (
    SELECT :'first_day'::date::timestamptz - interval '15 minutes' lo,
           (:'first_day'::date + :'days'::int)::timestamptz + interval '15 minutes' hi
), holds AS (
    SELECT incident_id source_id,row_number() over(order by incident_id) incident_id,room_id,cleared_at,stopped_at
    FROM room_use_safety_holds,bounds
    WHERE cleared_at IS NULL OR (stopped_at<hi AND stopped_at+interval '15 minutes'>lo)
)
SELECT json_build_object(
    'captured_at',transaction_timestamp(),
    'first_day',:'first_day','days',:'days'::int,
    'version',(SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank DESC LIMIT 1),
    'postgres',current_setting('server_version'),
    'locale',(SELECT json_build_array(datlocprovider,datcollate,datctype,datlocale,daticurules,datcollversion)
              FROM pg_database WHERE datname=current_database()),
    'availability_body',(SELECT prosrc FROM pg_proc WHERE oid='public.p1_room_reason(rooms,timestamptz,timestamptz,integer,bigint,boolean)'::regprocedure),
    'rooms',(SELECT coalesce(json_agg(x ORDER BY x.id),'[]') FROM (
        SELECT id,name,building,floor_no,capacity,category,status,loan_authorized,
               timetable_verified,catalog_source,listed,resource_keys FROM rooms) x),
    'calendar',(SELECT coalesce(json_agg(x ORDER BY x.room_id,x.start_at,x.kind,x.occupied_until),'[]') FROM (
        SELECT room_id,kind,start_at,occupied_until,true active FROM p1_calendar,bounds
        WHERE active AND start_at<hi AND occupied_until>lo) x),
    'timetable_present',EXISTS(SELECT FROM p1_calendar,bounds
        WHERE kind='TEACHING' AND source_type='OFFICIAL_TIMETABLE'
          AND active AND start_at<hi-interval '15 minutes' AND occupied_until>lo+interval '15 minutes'),
    'coverage',(SELECT coalesce(json_agg(x ORDER BY x.first_day,x.last_day),'[]') FROM (
        SELECT first_day,last_day FROM academic_timetable_coverage) x),
    'return_blocks',(SELECT coalesce(json_agg(x ORDER BY x.room_id),'[]') FROM (
        SELECT room_id,cleared_at FROM room_return_safety_blocks WHERE cleared_at IS NULL) x),
    'holds',(SELECT coalesce(json_agg(x ORDER BY x.incident_id),'[]') FROM (
        SELECT incident_id,room_id,cleared_at,stopped_at FROM holds) x),
    'transfers',(SELECT coalesce(json_agg(x ORDER BY x.incident_id),'[]') FROM (
        SELECT h.incident_id,t.handed_over_at FROM room_use_transfers t JOIN holds h
            ON h.source_id=t.incident_id,bounds
        WHERE h.cleared_at IS NOT NULL AND h.stopped_at<hi AND h.stopped_at+interval '15 minutes'>lo
            AND t.handed_over_at IS NOT NULL) x),
    'late_returns',(SELECT coalesce(json_agg(x ORDER BY x.room_id,x.actual_end_at),'[]') FROM (
        SELECT room_id,actual_end_at,effective_end_at FROM room_use_returns,bounds
        WHERE actual_end_at>effective_end_at AND effective_end_at<hi AND actual_end_at+interval '15 minutes'>lo) x)
);
ROLLBACK;
