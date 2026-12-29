insert into academic_faculties(code,name,source_line) values ('QA-F','Khoa Kiểm thử',2);
insert into academic_majors(code,faculty_code,name,source_line) values ('QA-M','QA-F','Ngành Kiểm thử',2);
insert into academic_classes(code,major_code,cohort,source_line,directory_scope)
values ('K71-QA1','QA-M','K71',2,'IN_SCOPE'),('K71-QA2','QA-M','K71',3,'IN_SCOPE');
insert into academic_teachers(teacher_key,full_name,email,faculty_code,source_line)
values ('QA-CLASS','Giảng viên Tổng hợp','qa.advisor@example.invalid','QA-F',2),
       ('QA-FREE','Giảng viên Chưa phân công','qa.unassigned@example.invalid','QA-F',3),
       ('QA-OTHER','Giảng viên Lớp khác','qa.other@example.invalid','QA-F',4);
insert into academic_class_advisors(class_code,academic_year,teacher_key,source_line)
values ('K71-QA1','2026-2027','QA-CLASS',2),('K71-QA2','2026-2027','QA-OTHER',3);
insert into academic_students(student_code,full_name,cohort,major_code,class_code,source_line,directory_scope)
values ('00000123','Sinh viên Tổng hợp','K71','QA-M','K71-QA1',2,'IN_SCOPE'),
       ('00000456','Sinh viên Kiểm thử','K71','QA-M','K71-QA2',3,'IN_SCOPE');
