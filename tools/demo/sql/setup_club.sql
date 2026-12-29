-- psql -X -v ON_ERROR_STOP=1 -v mode=Preview|Apply|Verify -f setup_club.sql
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
select pg_advisory_xact_lock(71001010);
\if :verify
\else
do $club$
declare
    student bigint;
    manager bigint;
    demo_clubs integer;
    demo_id integer;
    route bigint;
begin
    select id into strict student from users
    where user_code='SV-DEMO-01' and email='demo@vnu.edu.vn' and role='STUDENT' and active;
    select id into strict manager from users
    where user_code='CLB-DEMO-01' and email='clb.demo@vnu.edu.vn' and full_name='Chủ nhiệm CLB Demo' and role='CLUB_MANAGER' and active;

    select count(*),min(organization_id) into demo_clubs,demo_id from academic_clubs
    where is_demo and organization_name in ('CLB Demo','Câu lạc bộ Demo');
    if demo_clubs>1 then raise exception 'Multiple synthetic Demo clubs already exist'; end if;
    if exists (select from academic_clubs where not is_demo and organization_name='CLB Demo') then
        raise exception 'A source club already uses the reserved Demo name';
    end if;
    if demo_id is null then
        demo_id=900001;
        insert into academic_clubs(organization_id,organization_name,is_demo) values (demo_id,'CLB Demo',true);
    else
        update academic_clubs set organization_name='CLB Demo' where organization_id=demo_id and organization_name<>'CLB Demo';
    end if;

    select id into route from organizations where club_id=demo_id;
    if route is null then
        route=900002;
        insert into organizations(id,name,type,approver_id,club_id) values (route,'CLB Demo','CLUB',manager,demo_id);
    elsif not exists(select from organizations where id=route and active and type='CLUB' and approver_id=manager) then
        raise exception 'The demo club is already linked to a different or inactive assignment';
    else
        update organizations set name='CLB Demo' where id=route and name<>'CLB Demo';
    end if;

    insert into organization_members(organization_id,user_id,can_book) values (route,student,true)
        on conflict (organization_id,user_id) do nothing;
end $club$;
\endif

do $verify$
begin
    if (select count(*) from academic_clubs where is_demo and organization_name in ('CLB Demo','Câu lạc bộ Demo'))<>1
        or not exists (
            select from academic_clubs c join organizations o on o.club_id=c.organization_id
            join users manager on manager.id=o.approver_id
            join organization_members m on m.organization_id=o.id
            join users student on student.id=m.user_id
            where c.is_demo and c.organization_name='CLB Demo' and o.active and o.type='CLUB'
                and manager.email='clb.demo@vnu.edu.vn' and manager.full_name='Chủ nhiệm CLB Demo'
                and manager.role='CLUB_MANAGER' and manager.active
                and student.email='demo@vnu.edu.vn' and student.role='STUDENT' and student.active and m.can_book
        ) then raise exception 'CLB Demo is incomplete or its permission was withdrawn'; end if;
end $verify$;
select 'CLB Demo' club,'Chủ nhiệm CLB Demo' manager,'clb.demo@vnu.edu.vn' email,
       count(*) filter(where not is_demo) source_clubs
from academic_clubs;
\if :apply
  commit;
\else
  rollback;
\endif
