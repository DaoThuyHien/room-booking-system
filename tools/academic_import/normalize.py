"""Normalize the local CSV and workbook. No network, SQL or synthetic assignments."""
import csv
import hashlib
import re
import unicodedata
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

from openpyxl import load_workbook

HEADERS = ('Lớp', 'Mã HP', 'Môn', 'TC', 'LT', 'BT/TH', 'Th', 'PCGD', 'SS lớp',
           'Mã LHP', 'Nhóm', 'LT/BT/TH', 'Thứ', 'Ca', 'Giảng đường', 'Giảng viên', 'Ghi chú học')
SHIFTS = {'1': ('07:00', '09:35'), '2': ('10:00', '12:35'), '3': ('13:20', '15:55'),
          '4': ('16:20', '18:55'), '1-2': ('07:00', '12:35'), '3-4': ('13:20', '18:55')}
ADMIN_NOTES = {'pđt đã hỗ trợ đăng ký', 'bổ sung', 'bổ sung vào đợt 2',
               'học cùng với k69 thường', 'học cùng với k69'}


def clean(value):
    if value is None:
        return None
    return ' '.join(unicodedata.normalize('NFC', str(value)).split()) or None


def integer(value):
    return int(value) if value and value.isdecimal() else None


def fingerprint(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_rooms(path):
    rooms = {}
    with open(path, encoding='utf-8-sig', newline='') as f:
        rows = csv.DictReader(f)
        required = {'room_code', 'building', 'floor_no', 'capacity', 'category', 'notes'}
        if not required.issubset(rows.fieldnames or ()):
            raise ValueError('Thiếu cột CSV: ' + str(required - set(rows.fieldnames or ())))
        for line, record in enumerate(rows, 2):
            r = {k: clean(record[k]) for k in required}
            name = r['room_code']
            floor = integer(r['floor_no'])
            capacity = integer(r['capacity'])
            if not name or name in rooms or not capacity or (r['floor_no'] and floor is None):
                raise ValueError(f'CSV dòng {line}: mã trùng/rỗng hoặc số liệu không hợp lệ.')
            rooms[name] = dict(name=name, building=r['building'], floor_no=floor, capacity=capacity,
                               category=r['category'], note=r['notes'], composite='+' in name)
    if not rooms:
        raise ValueError('Danh mục phòng rỗng.')
    return rooms


def week_rule(note):
    text = (note or '').casefold().replace('–', '-').replace('—', '-')
    if not text or text in ADMIN_NOTES:
        return 'ALL', None, None
    match = re.fullmatch(r'học (?:từ )?tuần (\d+(?:\s*[-,]\s*\d+)*)', text)
    if not match:
        return 'UNKNOWN', None, None
    spec = match[1]
    if text.startswith('học từ') and spec.isdecimal():
        return ('FROM', None, int(spec)) if int(spec) > 0 else ('UNKNOWN', None, None)
    weeks = set()
    for part in spec.split(','):
        ends = [int(n.strip()) for n in part.split('-')]
        if len(ends) > 2 or not 1 <= ends[0] <= ends[-1] <= 520:
            return 'UNKNOWN', None, None
        weeks.update(range(ends[0], ends[-1]+1))
    return 'WEEKS', sorted(weeks), None


def config_dates(config, rooms):
    fields = {'term', 'week_one_monday', 'total_weeks', 'holidays', 'teaching_day_overrides',
              'bookable_rooms', 'verified_timetable_rooms', 'verified_workbook_sha256'}
    if set(config) - {"weeks_provisional", "coverage_weeks"} != fields or not config['term']:
        raise ValueError('Kiểm tra các trường trong term.json.')
    start = date.fromisoformat(config['week_one_monday'])
    total = config['total_weeks']
    if start.weekday() != 0 or (total is not None and (type(total) is not int or not 1 <= total <= 520)):
        raise ValueError('Tuần 1 phải bắt đầu thứ Hai; total_weeks là số tuần đã xác nhận hoặc null.')
    coverage = config.get('coverage_weeks')
    if coverage is not None and (type(coverage) is not int or not total or not 1 <= coverage <= total):
        raise ValueError('coverage_weeks phải nằm trong phạm vi total_weeks.')
    for field in ['bookable_rooms', 'verified_timetable_rooms']:
        if not isinstance(config[field], list) or set(config[field]) - rooms.keys():
            raise ValueError(f'{field}: mã ngoài danh mục CSV.')
    holidays = {date.fromisoformat(d) for d in config['holidays']}
    overrides = {date.fromisoformat(actual): date.fromisoformat(source)
                 for actual, source in config['teaching_day_overrides'].items()}
    if holidays & overrides.keys():
        raise ValueError('Một ngày không thể vừa nghỉ vừa học bù.')
    return start, total, holidays, overrides


def read_rows(path, rooms, config):
    start, total, holidays, overrides = config_dates(config, rooms)
    wb = load_workbook(path, data_only=False)
    rows, meetings, sheets, exact = [], defaultdict(list), {}, {}
    for ws in wb:
        values = list(ws.values)
        if not any(any(cell is not None for cell in row) for row in values):
            continue
        if tuple(map(clean, values[0])) != HEADERS:
            raise ValueError(f'{ws.title}: tiêu đề A:Q khác cấu trúc dự kiến.')
        vertical = {}
        merges = sorted(str(area) for area in ws.merged_cells.ranges)
        for area in ws.merged_cells.ranges:
            if area.min_row == area.max_row:  # horizontal labels never imply a section or room
                continue
            if area.min_col != area.max_col:
                raise ValueError(f'{ws.title}!{area}: cần xác minh ô gộp nhiều chiều.')
            for n in range(area.min_row+1, area.max_row+1):
                vertical[n, area.min_col-1] = values[area.min_row-1][area.min_col-1]
        sheets[ws.title] = {'data_rows': len(values)-1, 'merged': merges}
        for n, raw in enumerate(values[1:], 2):
            v = tuple(clean(vertical.get((n, i), cell)) for i, cell in enumerate(raw))
            cohort, code, subject = v[:3]
            size, section, group, kind, weekday, shift, room_name, teacher, note = v[8:]
            day = 8 if (weekday or '').casefold() in ('cn','chủ nhật') else integer(weekday)
            day = day if day in range(2,9) else None
            shift = re.sub(r'\s+', '', (shift or '').replace('–','-').replace('—','-')) or None
            rule, weeks, first = week_rule(note)
            room = rooms.get(room_name)
            issues = []
            is_course = section or kind or room_name or weekday or shift or (code and subject)
            if not is_course:
                state = 'UNPLACED_NOTE' if note else 'STRUCTURE'
            elif not room_name:
                state = 'ONLINE' if kind == 'ONL' else 'NO_ROOM'
            elif room is None:
                state = 'UNMAPPED_ROOM'
            elif room['composite']:
                state = 'COMPOSITE'
            elif day is None or shift not in SHIFTS or rule == 'UNKNOWN' or not subject or not section:
                state = 'REVIEW'
            elif rule != 'WEEKS' and total is None:
                state = 'DEFERRED_TERM'
            else:
                state = 'DATED'
            if state not in ('STRUCTURE','ONLINE','DATED','DEFERRED_TERM'):
                issues.append(state)
            if is_course and not cohort:
                issues.append('MISSING_COHORT')
            if weekday and day is None:
                issues.append('UNKNOWN_WEEKDAY')
            if shift and shift not in SHIFTS:
                issues.append('UNKNOWN_SHIFT')
            if rule == 'UNKNOWN':
                issues.append('UNKNOWN_NOTE')
            if (is_course and (not code or not section)) or state == 'UNPLACED_NOTE':
                issues.append('INCOMPLETE_SECTION')
            if room and integer(size) and int(size) > room['capacity']:
                issues.append('CLASS_EXCEEDS_CAPACITY')
            if size and not integer(size):
                issues.append('INVALID_CLASS_SIZE')
            if total and (max(weeks or [first or 1]) > total):
                raise ValueError(f'{ws.title}!{n}: ghi chú tuần vượt phạm vi cấu hình.')
            # The key includes all 17 normalized values; never deduplicate merely by section.
            key = (ws.title, v)
            duplicate = exact.get(key)
            exact.setdefault(key, n)
            r = dict(sheet=ws.title, row_no=n, classification=state, room_text=room_name, cohort=cohort,
                     course_code=code, subject=subject, class_size=integer(size), section=section,
                     group_name=group, lesson_type=kind, weekday=day, shift=shift, lecturer=teacher,
                     note=note, week_rule=rule, weeks=weeks, first_week=first, issue=', '.join(issues) or None,
                     duplicate_of=duplicate, raw_cells=[str(c) if c is not None else None for c in raw])
            rows.append(r)
            if state != 'DATED':
                continue
            for week in weeks if weeks is not None else range(first or 1,total+1):
                regular = start + timedelta(days=(week-1)*7+day-2)
                dates = [regular] if regular not in holidays and regular not in overrides else []
                dates.extend(actual for actual, source in overrides.items() if source == regular)
                for d in dates:
                    begin, end = SHIFTS[shift]
                    meetings[room_name, d.isoformat(), begin, end].append(r)
    wb.close()
    if not any(r['room_text'] in rooms for r in rows):
        raise ValueError('Không tìm được dòng học nào ánh xạ với danh mục.')
    return rows, meetings, sheets


def possible_collisions(rows):
    """Compare source claims by weekday, interval and week restrictions, before expansion."""
    by_day = defaultdict(list)
    claims = []
    for r in rows:
        if r['classification'] not in ('DATED', 'DEFERRED_TERM') or r['duplicate_of']:
            continue
        begin, end = SHIFTS[r['shift']]
        for other in by_day[r['room_text'], r['weekday']]:
            prev_begin, prev_end = SHIFTS[other['shift']]
            if prev_begin >= end or begin >= prev_end:
                continue
            if (r['section'], r['group_name']) == (other['section'], other['group_name']):
                continue
            finite = r['weeks'] if r['weeks'] is not None else other['weeks']
            if finite and not any(
                    w >= max(r['first_week'] or 1, other['first_week'] or 1)
                    and (other['weeks'] is None or w in other['weeks'])
                    and (r['weeks'] is None or w in r['weeks']) for w in finite):
                continue
            claims.append({'room': r['room_text'], 'weekday': r['weekday'],
                           'sources': [[x['sheet'], x['row_no']] for x in (other, r)]})
        by_day[r['room_text'], r['weekday']].append(r)
    return claims


def loan_authorized(room, additional_rooms):
    name = room['name']
    if name in {'104-A', '106-B'} or room['composite']:
        return False
    if room['building'] in {'A', 'B'}:
        suffix = '0[1-7]-A' if room['building'] == 'A' else '(?:0[1-9]|10)-B'
        return bool(re.fullmatch(r'[1-5]' + suffix, name))
    return name in additional_rooms


def build(csv_path, workbook_path, config):
    rooms = read_rooms(csv_path)
    if config['verified_timetable_rooms'] and config['verified_workbook_sha256'] != fingerprint(workbook_path):
        raise ValueError('Danh sách lịch đã xác minh phải gắn với SHA-256 của đúng bản Excel.')
    rows, meetings, sheets = read_rows(workbook_path, rooms, config)
    # Coverage is a room-level attestation for this exact workbook. It also covers
    # investigation of unplaced rows and potential composite-room claims.
    blocked_rooms = {r['room_text'] for r in rows if r['classification']=='REVIEW'}
    for room in rooms.values():
        name = room['name']
        room['loan_authorized'] = loan_authorized(room, config['bookable_rooms'])
        room['timetable_verified'] = (name in config['verified_timetable_rooms'] and
                                      not room['composite'] and name not in blocked_rooms)
    events = []
    multi_sections = []
    for (room, day, begin, end), sources in sorted(meetings.items()):
        title = ' / '.join(sorted({r['subject'] for r in sources}))
        events.append(dict(room=room, day=day, begin=begin, finish=end, title=title,
                           sources=[{'sheet':r['sheet'], 'row_no':r['row_no']} for r in sources]))
        if len({r['section'] for r in sources}) > 1:
            multi_sections.append({'room':room, 'day':day, 'start':begin, 'end':end, 'sources':events[-1]['sources']})
    report = {
        'sheets': sheets, 'rooms': len(rooms), 'by_building': dict(Counter(r['building'] or '(trống)' for r in rooms.values())),
        'by_capacity': dict(Counter(r['capacity'] for r in rooms.values())), 'source_rows': len(rows),
        'classifications': dict(Counter(r['classification'] for r in rows)),
        'week_rules_with_rooms': dict(Counter(r['week_rule'] for r in rows if r['room_text'])),
        'notes': dict(Counter(r['note'] or '(trống)' for r in rows)),
        'exact_duplicate_rows': sum(r['duplicate_of'] is not None for r in rows),
        'duplicate_rows_with_rooms': sum(bool(r['room_text'] and r['duplicate_of']) for r in rows),
        'mapped_room_rows': sum(r['room_text'] in rooms for r in rows),
        'dated_source_uses': sum(len(e['sources']) for e in events), 'dated_intervals': len(events),
        'deferred_weekly_room_slots': len({(r['room_text'],r['weekday'],r['shift'],r['week_rule'],r['first_week'])
                                           for r in rows if r['classification']=='DEFERRED_TERM'}),
        'multi_section_dated_slots':multi_sections,
        'possible_weekly_collisions': possible_collisions(rows),
        'missing_fields_with_rooms': {key:sum(1 for r in rows if r['room_text'] and r[key] is None)
                                     for key in ('cohort','section','class_size','lecturer','weekday','shift')},
        'room_rows_by_shift': dict(Counter(r['shift'] for r in rows if r['room_text'])),
        'room_rows_by_weekday': dict(Counter(r['weekday'] for r in rows if r['room_text'])),
        'deferred_sources': [[r['sheet'], r['row_no']] for r in rows if r['classification']=='DEFERRED_TERM'],
        'review': [{k:r[k] for k in ('sheet','row_no','room_text','section','classification','issue','duplicate_of')}
                   for r in rows if r['issue'] or r['duplicate_of']],
    }
    return list(rooms.values()), rows, events, report
