-- Run explicitly with psql -X -v ON_ERROR_STOP=1 -v mode=Preview|Apply|Verify.
\if :{?mode}
\else
  \set mode Preview
\endif
select :'mode' = 'Apply' as apply, :'mode' = 'Verify' as verify,
       :'mode' in ('Preview','Apply','Verify') as valid_mode \gset
\if :valid_mode
\else
  do $$ begin raise exception 'Use mode=Preview, Apply or Verify'; end $$;
\endif
begin;
\if :apply
-- Serialize with catalog and inventory writes until the report and insert are complete.
lock table room_equipment in share row exclusive mode;
\endif
create temporary table demo_equipment_candidates on commit drop as
select id, name, capacity,
       case when lower(concat_ws(' ',category,name)) ~ '(lab|thí nghiệm|thực hành|máy tính|xưởng)' then 'LAB'
            when lower(concat_ws(' ',category,name)) ~ '(hội trường|auditorium|giảng đường)' then 'AUDITORIUM'
            when catalog_source='CSV' and not loan_authorized then 'FUNCTION'
            else 'CLASSROOM' end profile,
       exists(select from room_equipment e where e.room_id=r.id and
            (not e.demo_catalog or e.inspected_at is not null)) as protected
from rooms r where listed;

create temporary table demo_equipment_plan on commit drop as
select r.id room_id, t.code type_code, t.quantity standard_count
from demo_equipment_candidates r
cross join lateral (values
  ('LIGHT', greatest(4, (r.capacity+7)/8)),
  ('FAN', case when r.profile='CLASSROOM' and r.capacity<80 then greatest(2, (r.capacity+19)/20) else 0 end),
  ('AC', greatest(1, (r.capacity+34)/35)),
  ('FURNITURE', least(999, r.capacity)),
  ('BOARD', case when r.profile in ('CLASSROOM','LAB') then 1 else 0 end),
  ('PROJECTOR', case when r.profile in ('CLASSROOM','AUDITORIUM') then 1 else 0 end),
  ('SPEAKER', case when (r.profile='AUDITORIUM' or (r.profile='CLASSROOM' and r.capacity>=55)) then 2 else 0 end),
  ('MIC', case when (r.profile='AUDITORIUM' or (r.profile='CLASSROOM' and r.capacity>=70)) then 1 else 0 end)
) t(code,quantity)
where not r.protected and t.quantity>0 and not exists(
    select from room_equipment e where e.room_id=r.id and e.type_code=t.code);

create temporary table demo_equipment_written(room_id bigint) on commit drop;
\if :apply
with inserted as (
    insert into room_equipment(room_id,type_code,standard_count,demo_catalog)
    select room_id,type_code,least(999,standard_count),true from demo_equipment_plan
    on conflict do nothing returning room_id
)
insert into demo_equipment_written select room_id from inserted;
\endif
select :'mode' mode,
       (select count(*) from demo_equipment_candidates) listed_rooms,
       (select count(*) from demo_equipment_candidates where protected) protected_rooms,
       (select count(*) from demo_equipment_candidates r
            where not exists(select from room_equipment e where e.room_id=r.id and e.standard_count>0)) rooms_without_catalog,
       (select count(distinct room_id) from demo_equipment_plan) rooms_in_plan,
       (select count(*) from demo_equipment_plan) entries_in_plan,
       (select count(distinct room_id) from demo_equipment_written) rooms_added,
       (select count(*) from demo_equipment_written) entries_added,
       (select count(distinct e.room_id) from room_equipment e join demo_equipment_candidates c
            on c.id=e.room_id where e.demo_catalog) total_rooms_with_demo,
       (select count(*) from room_equipment e join demo_equipment_candidates c
            on c.id=e.room_id where e.demo_catalog) total_demo_entries;

select profile,count(*) rooms,count(*) filter(where protected) protected_rooms
from demo_equipment_candidates group by profile order by profile;

select required.code room,
       case when r.id is null then 'NOT_LISTED_OR_NOT_FOUND'
            when r.protected then 'EXISTING_CATALOG_OR_INSPECTION'
            when exists(select from room_equipment e where e.room_id=r.id and e.demo_catalog) then 'DEMO_CATALOG_READY'
            else 'DEMO_CATALOG_PLANNED' end status
from (values ('107-A'),('201-A'),('202-A'),('203-A'),('301-A')) required(code)
left join demo_equipment_candidates r on r.name=required.code
order by required.code;
\if :verify
do $$ begin
    if exists(select from demo_equipment_plan) then
        raise exception 'Demo catalog has pending rows. Run Preview and Apply first.';
    end if;
end $$;
\endif
\if :apply
commit;
\else
rollback;
\endif
