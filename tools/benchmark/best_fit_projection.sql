-- Disposable benchmark DB. The types and function inputs below are the fields
-- read by V26/V27 BookingService.rooms and the deployed availability function.
CREATE TABLE rooms(id bigint PRIMARY KEY,name text,building text,floor_no int,capacity int,category text,
                   status text,note text,loan_authorized boolean,timetable_verified boolean,catalog_source text,
                   listed boolean,resource_keys text[]);
CREATE TABLE p1_calendar(room_id bigint,kind text,start_at timestamptz,occupied_until timestamptz,
                         active boolean,request_id bigint);
CREATE TABLE academic_timetable_coverage(first_day date,last_day date);
CREATE TABLE room_return_safety_blocks(room_id bigint,cleared_at timestamptz);
CREATE TABLE room_use_safety_holds(incident_id bigint,room_id bigint,cleared_at timestamptz,stopped_at timestamptz);
CREATE TABLE room_use_transfers(incident_id bigint,handed_over_at timestamptz);
CREATE TABLE room_use_returns(room_id bigint,actual_end_at timestamptz,effective_end_at timestamptz);

-- An invented class/club student and an invented authorized research borrower.
CREATE TABLE users(id bigint,active boolean,role text);
CREATE TABLE organizations(id bigint,approver_id bigint,active boolean,type text);
CREATE TABLE organization_members(user_id bigint,organization_id bigint,can_book boolean);
INSERT INTO users VALUES (3,true,'ADVISOR');
INSERT INTO organizations VALUES (1,3,true,'OTHER');
INSERT INTO organization_members VALUES (2,1,true);

CREATE TEMP TABLE payload(line text);
