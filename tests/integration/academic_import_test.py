"""Synthetic fixtures only. ACADEMIC_DB_TESTS=1 also checks a private, tmpfs PostgreSQL 17."""
from copy import deepcopy
import csv
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from uuid import uuid4

from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/academic_import'))
from import_data import import_transaction
from normalize import HEADERS, SHIFTS, build, fingerprint, week_rule


class AcademicImportTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.csv = Path(tmp.name) / 'rooms.csv'
        self.xlsx = Path(tmp.name) / 'synthetic.xlsx'
        with self.csv.open('w',encoding='utf-8-sig',newline='') as f:
            writer = csv.writer(f)
            writer.writerow('room_code building floor_no capacity category notes'.split())
            writer.writerows([('303-G2','G2',3,35,'G2',''),('303-GĐ2','GĐ2',3,45,'GĐ2',''),
                              ('404 + 406-E5','E5',4,35,'E5',''),('404-E5','E5',4,35,'E5','')])
        wb = Workbook()
        ws = wb.active
        ws.append(HEADERS)
        def lesson(room, note, *, group='1', section='TEST 1', kind='LT', shift=1, teacher='GV mẫu'):
            return ['Lớp mẫu','TEST','Môn thử',None,None,None,None,None,55,section,group,kind,3,shift,room,teacher,note]
        original = lesson('303-G2','Học tuần 12-14')
        ws.append(original)
        ws.append(original)
        ws.append(lesson('303-G2','Học tuần 12-14',teacher='GV thứ hai'))
        ws.append(lesson('303-G2','Học tuần 12-14',section='TEST 2',group='2'))
        ws.append(lesson('303-GĐ2','Học từ tuần 14',shift='1 - 2'))
        ws.append(lesson('404 + 406-E5',None))
        ws.append(lesson(None,None,kind='ONL'))
        ws.append(lesson(None,None))
        ws.append(lesson('Chưa có trong CSV',None))
        ws.append(lesson('404-E5','Ghi chú chưa xác minh',shift=5))
        ws.append(['Tiêu đề mẫu','Nhóm môn'])
        ws.merge_cells('B12:C12')
        wb.save(self.xlsx)
        self.config = json.loads((ROOT / 'tools/academic_import/term.json').read_text())
        self.config.update(total_weeks=None, coverage_weeks=None, verified_timetable_rooms=[], verified_workbook_sha256=None)

    def snapshot(self):
        rooms, rows, events, report = build(self.csv,self.xlsx,self.config)
        return dict(config=self.config,rooms=rooms,rows=rows,events=events,csv_sha256=fingerprint(self.csv),
                    workbook_sha256=fingerprint(self.xlsx)), report

    def test_private_input_and_provenance(self):
        snap, r = self.snapshot()
        self.assertEqual(r['classifications'],dict(DATED=4,DEFERRED_TERM=1,COMPOSITE=1,ONLINE=1,
                                                   NO_ROOM=1,UNMAPPED_ROOM=1,REVIEW=1,STRUCTURE=1))
        self.assertEqual(r['exact_duplicate_rows'],1)
        self.assertEqual(snap['rows'][1]['duplicate_of'],2)
        self.assertEqual([x['day'] for x in snap['events']],['2026-11-24','2026-12-01','2026-12-08'])
        self.assertEqual(len(snap['events'][0]['sources']),4)
        self.assertEqual(r['by_capacity'][35],3)
        self.assertEqual(snap['rooms'][0]['capacity'],35)
        self.assertEqual(snap['rows'][0]['class_size'],55)
        self.assertFalse(any(x['loan_authorized'] for x in snap['rooms']))
        self.assertEqual(r['sheets']['Sheet']['merged'],['B12:C12'])

    def test_ab_loan_scope_is_independent_of_teaching(self):
        with self.csv.open('a', encoding='utf-8', newline='') as f:
            writer = csv.writer(f)
            for building, count in [('A',7), ('B',10)]:
                for floor in range(1,6):
                    for number in range(1,count+1):
                        writer.writerow([f'{floor}{number:02}-{building}',building,floor,75,building,''])
        self.config['bookable_rooms'] = ['104-A','106-B']
        snap,_ = self.snapshot()
        allowed = {r['name'] for r in snap['rooms'] if r['loan_authorized']}
        self.assertEqual(len(allowed),83)
        self.assertFalse(allowed & {'104-A','106-B'})
        self.assertTrue({'107-A','310-B'} <= allowed)
        self.assertFalse(any(r['timetable_verified'] for r in snap['rooms']))
        self.assertFalse(allowed & {e['room'] for e in snap['events']})

    def test_week_grammar_and_shifts(self):
        for note, expected in [('Học tuần 11-15',list(range(11,16))),('Học từ tuần 1-9',list(range(1,10))),
                               ('Học tuần 4,7,10,14,15',[4,7,10,14,15]),('Học từ tuần 10-16',list(range(10,17)))]:
            self.assertEqual(week_rule(note),('WEEKS',expected,None))
        self.assertEqual(week_rule('Học từ tuần 14'),('FROM',None,14))
        self.assertEqual(week_rule('Học tuần 11-1')[0],'UNKNOWN')
        self.assertEqual(week_rule('Học tuần chẵn')[0],'UNKNOWN')
        self.assertEqual(SHIFTS,{'1':('07:00','09:35'),'2':('10:00','12:35'),'3':('13:20','15:55'),
                                 '4':('16:20','18:55'),'1-2':('07:00','12:35'),'3-4':('13:20','18:55')})

    def test_confirmed_end_holidays_makeup_and_composite(self):
        self.config.update(total_weeks=15,holidays=['2026-11-24'],teaching_day_overrides={'2026-11-28':'2026-11-24'},
                           bookable_rooms=['303-G2','404 + 406-E5'],verified_timetable_rooms=['303-G2','404-E5'],
                           verified_workbook_sha256=fingerprint(self.xlsx))
        snap,_ = self.snapshot()
        self.assertEqual([e['day'] for e in snap['events'] if e['room']=='303-G2'],
                         ['2026-11-28','2026-12-01','2026-12-08'])
        self.assertEqual([(e['day'],e['begin'],e['finish']) for e in snap['events'] if e['room']=='303-GĐ2'],
                         [('2026-12-08','07:00','12:35'),('2026-12-15','07:00','12:35')])
        self.assertFalse(snap['rooms'][2]['loan_authorized'])
        self.assertFalse(snap['rooms'][3]['timetable_verified'])
        self.config['verified_workbook_sha256'] = 'old'
        with self.assertRaises(ValueError):
            self.snapshot()

    @unittest.skipUnless(os.environ.get('ACADEMIC_DB_TESTS')=='1','Set ACADEMIC_DB_TESTS=1 for real PostgreSQL')
    def test_postgres_retry_rollback_and_buffer(self):
        name = 'p1-import-test-' + uuid4().hex[:12]
        subprocess.run(['docker','run','--rm','-d','--network','none','--name',name,
                        '--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust',
                        'postgres:17-alpine'],check=True,stdout=subprocess.DEVNULL)
        self.addCleanup(subprocess.run,['docker','stop',name],stdout=subprocess.DEVNULL,check=True)
        def sql(statement, check=True):
            return subprocess.run(['docker','exec','-i',name,'psql','-XqAt','-v','ON_ERROR_STOP=1','-U','postgres'],
                                  input=statement if isinstance(statement,bytes) else statement.encode(),
                                  capture_output=True,check=check)
        for _ in range(90):
            if sql('select 1',False).returncode==0 and subprocess.run(
                ['docker','exec',name,'pg_isready','-h','127.0.0.1'],capture_output=True).returncode==0:
                break
            time.sleep(0.5)
        migrations = sorted((ROOT/'backend/src/main/resources/db/migration').glob('V*__*.sql'),
                            key=lambda path: int(path.name[1:].split('__')[0]))
        # Seed a real V7 booking before upgrading, like an existing Windows installation.
        for migration in migrations[:7]:
            sql(migration.read_bytes())
        sql("""insert into rooms(id,name,building,capacity) values(10,'Phòng kiểm thử cũ','B',70);
               insert into room_calendar(room_id,kind,title,start_at,end_at,occupied_until)
               values(10,'ROOM_CHANGE','Lịch đã phát sinh','2026-11-24 07:00+07','2026-11-24 09:35+07','2026-11-24 09:50+07')""")
        # Existing real loan and the incoming workbook claim the same room and time.
        sql("""insert into rooms(id,name,building,capacity) values(11,'303-G2','G2',45);
               insert into users(id,email,full_name,user_code,role,password_hash) values
                   (1,'academic@example.invalid','SV thử','TEST-SV','STUDENT','fixture'),
                   (2,'advisor@example.invalid','CV thử','TEST-CV','ADVISOR','fixture');
               insert into organizations(id,name,type,approver_id) values(1,'Lớp thử','CLASS',2);
               insert into booking_requests(id,code,student_id,organization_id,approver_id,room_id,purpose,
                   start_at,end_at,attendees,status,idempotency_key,payload_hash) values
                   (1,'TEST-1',1,1,2,11,'Lịch mượn đã duyệt','2026-12-01 07:00+07','2026-12-01 08:30+07',
                    10,'APPROVED','fixture','fixture');
               insert into room_calendar(room_id,request_id,kind,title,start_at,end_at,occupied_until)
                   values(11,1,'BOOKING','Mượn phòng','2026-12-01 07:00+07','2026-12-01 08:30+07','2026-12-01 08:45+07')""")
        for migration in migrations[7:]:
            sql(migration.read_bytes())
        self.assertEqual(sql("""select b.booking_mode,b.room_id,s.start_at=b.start_at,s.end_at=b.end_at
            from booking_requests b join booking_sessions s on s.request_id=b.id where b.id=1""").stdout.strip(),
            b'SINGLE_DAY|11|t|t')
        self.config.update(total_weeks=16,coverage_weeks=15,bookable_rooms=['303-G2'],verified_timetable_rooms=['303-G2'],
                           verified_workbook_sha256=fingerprint(self.xlsx))
        snap,_ = self.snapshot()
        applied = json.loads(sql(import_transaction(snap)).stdout)
        self.assertEqual(len(applied['legacy_calendar_overlaps']),1)
        self.assertEqual(sql("select last_day = week_one + 104 from academic_timetable_coverage cross join academic_term").stdout.strip(), b't')
        self.assertEqual(applied['legacy_calendar_overlaps'][0][2],1)
        self.assertEqual(sql("select status from booking_requests where id=1 and room_id=11").stdout.strip(),b'APPROVED')
        self.assertEqual(sql("select count(*) from room_calendar where active and request_id=1 and room_id=11").stdout.strip(),b'1')
        ids = sql('select room_id,id from academic_occurrences order by id').stdout
        sql(import_transaction(snap))
        self.assertEqual(sql('select room_id,id from academic_occurrences order by id').stdout,ids)
        self.assertEqual(sql('select count(*) from academic_occurrence_sources').stdout.strip(),b'15')
        self.assertEqual(sql('select count(*) from room_calendar where active and room_id=10').stdout.strip(),b'1')
        self.assertEqual(sql('select count(*) from rooms where listed').stdout.strip(),b'4')
        def available(start,end,room='303-G2'):
            return sql(f"select p1_room_reason(r,'{start}+07','{end}+07',1,null,true) is null from rooms r where name='{room}'").stdout.strip()
        self.assertEqual(available('2026-11-24 09:49','2026-11-24 10:20'),b'f')
        self.assertEqual(available('2026-11-24 09:50','2026-11-24 10:20'),b't')
        self.assertEqual(available('2027-05-04 09:50','2027-05-04 10:20'),b't')
        self.assertEqual(available('2026-11-24 09:50','2026-11-24 10:20','303-GĐ2'),b'f')
        for day, reason in [('2026-11-24', 'Trùng lịch học'), ('2026-12-01', 'Trùng lịch mượn')]:
            message = sql(f"select p1_room_reason(r,'{day} 07:20+07','{day} 08:00+07',1,null,true) "
                          "from rooms r where id=11").stdout.decode()
            self.assertIn(reason, message)
        invalid = deepcopy(snap)
        invalid['rooms'][0]['capacity']=99
        invalid['events'][0]['sources'][0]['row_no']=999
        failure=sql(import_transaction(invalid),False)
        self.assertNotEqual(failure.returncode,0)
        self.assertIn(b'foreign key',failure.stderr)
        self.assertEqual(sql("select capacity from rooms where name='303-G2'").stdout.strip(),b'35')
        self.assertEqual(sql('select room_id,id from academic_occurrences order by id').stdout,ids)

        upgrade = dict(catalog_only=True, csv_sha256='new', workbook_sha256=snap['workbook_sha256'],
                       rooms=deepcopy(snap['rooms']))
        upgrade['rooms'][0].update(loan_authorized=False, timetable_verified=False)
        upgrade['rooms'].append(dict(name='107-A', building='A', floor_no=1, capacity=75,
                                     category='A', loan_authorized=True, timetable_verified=False))
        for _ in range(2):
            updated = json.loads(sql(import_transaction(upgrade)).stdout)
            self.assertEqual(updated['catalog_rooms'],5)
            self.assertEqual(updated['loan_authorized_rooms'],2)
            self.assertEqual(sql('select room_id,id from academic_occurrences order by id').stdout,ids)
            self.assertEqual(available('2026-11-24 09:50','2026-11-24 10:20'),b't')
            self.assertEqual(available('2026-11-24 09:50','2026-11-24 10:20','107-A'),b't')
        upgrade['workbook_sha256'] = 'different'
        self.assertNotEqual(sql(import_transaction(upgrade),False).returncode,0)


if __name__=='__main__':
    unittest.main()
