\set ON_ERROR_STOP on
\prompt 'Định danh đăng nhập demo: ' demo_login
\prompt 'Email nhận thông báo (để trống để gỡ): ' demo_address

BEGIN;
SELECT set_config('studenthub.demo_login', lower(btrim(:'demo_login')), true) IS NOT NULL AS login_read,
       set_config('studenthub.demo_address', btrim(:'demo_address'), true) IS NOT NULL AS address_read \gset
DO $$
BEGIN
    UPDATE users SET notification_email=nullif(current_setting('studenthub.demo_address'),'')
    WHERE email=current_setting('studenthub.demo_login') AND active
        AND (user_code,email,role) IN (
           ('SV-DEMO-01','demo@vnu.edu.vn','STUDENT'),
           ('CVHT-DEMO-01','cvht.demo@vnu.edu.vn','ADVISOR'),
           ('CLB-DEMO-01','clb.demo@vnu.edu.vn','CLUB_MANAGER'),
           ('PDT-DEMO-01','pdt.demo@vnu.edu.vn','PDT'),
           ('NVPCG-DEMO-01','staff.demo@example.invalid','LECTURE_STAFF')
        );
    IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy tài khoản demo đang hoạt động'; END IF;
END $$;
COMMIT;
