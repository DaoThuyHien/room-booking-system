-- Invoke explicitly with psql -X -v ON_ERROR_STOP=1 -v mode=Preview|Apply|Verify.
\if :{?mode}
\else
  \set mode Preview
\endif
select :'mode'='Apply' as apply, :'mode'='Verify' as verify,
       :'mode' in ('Preview','Apply','Verify') as valid_mode \gset
\if :valid_mode
\else
  do $$ begin raise exception 'Use mode=Preview, Apply or Verify'; end $$;
\endif
begin;
select pg_advisory_xact_lock(71001010);
\if :verify
\else
DO $setup$
DECLARE student bigint; advisor bigint; research bigint; route bigint;
BEGIN
 SELECT id INTO STRICT student FROM users WHERE user_code='SV-DEMO-01' AND email='demo@vnu.edu.vn' AND role='STUDENT' AND active;
 SELECT id INTO STRICT advisor FROM users WHERE user_code='CVHT-DEMO-01' AND email='cvht.demo@vnu.edu.vn' AND role='ADVISOR' AND active;
 INSERT INTO users(email,full_name,user_code,role,password_hash)
 SELECT 'research.demo@example.invalid','Giảng viên Nghiên cứu Demo','GVNC-DEMO-01','ADVISOR',password_hash
 FROM users WHERE id=advisor
 ON CONFLICT (email) DO NOTHING;
 SELECT id INTO STRICT research FROM users WHERE email='research.demo@example.invalid'
    AND user_code='GVNC-DEMO-01' AND full_name='Giảng viên Nghiên cứu Demo' AND role='ADVISOR' AND active;
 INSERT INTO organizations(id,name,type,approver_id,confirmer_role)
 SELECT 900004,'Nhóm Nghiên cứu Demo','OTHER',research,'Giảng viên phụ trách'
 WHERE NOT EXISTS (SELECT FROM organizations WHERE lower(trim(name))=lower('Nhóm Nghiên cứu Demo') AND type='OTHER' AND active)
 ON CONFLICT DO NOTHING;
 SELECT id INTO STRICT route FROM organizations WHERE lower(trim(name))=lower('Nhóm Nghiên cứu Demo')
   AND type='OTHER' AND active AND approver_id=research AND confirmer_role='Giảng viên phụ trách';
 INSERT INTO organization_members(organization_id,user_id,can_book) VALUES(route,student,true)
 ON CONFLICT (organization_id,user_id) DO NOTHING;
END $setup$;
\endif
DO $verify$
BEGIN
 IF NOT EXISTS(SELECT FROM organizations o JOIN users u ON u.id=o.approver_id
   JOIN organization_members m ON m.organization_id=o.id JOIN users s ON s.id=m.user_id
   WHERE o.name='Nhóm Nghiên cứu Demo' AND o.type='OTHER' AND o.active AND o.confirmer_role='Giảng viên phụ trách'
     AND u.email='research.demo@example.invalid' AND u.user_code='GVNC-DEMO-01'
     AND u.full_name='Giảng viên Nghiên cứu Demo' AND u.active AND u.role='ADVISOR'
     AND s.email='demo@vnu.edu.vn' AND s.user_code='SV-DEMO-01' AND s.active AND s.role='STUDENT' AND m.can_book)
 THEN RAISE EXCEPTION 'Research Demo assignment or representation is missing or withdrawn'; END IF;
END $verify$;
select 'Nhóm Nghiên cứu Demo' organization,'Giảng viên Nghiên cứu Demo' advisor,'research.demo@example.invalid' email;
\if :apply
 commit;
\else
 rollback;
\endif
