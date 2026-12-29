"""Run from the repository root. With no --apply only a private preview is written."""
import argparse
import base64
import json
from pathlib import Path
import subprocess

from normalize import build, fingerprint, loan_authorized, read_rooms

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def import_transaction(snapshot):
    # COPY receives only base64. Workbook text never enters SQL or psql commands.
    encoded = base64.b64encode(json.dumps(snapshot, ensure_ascii=False).encode()).decode('ascii')
    script = ('BEGIN;\nCREATE TEMP TABLE stage(data text) ON COMMIT DROP;\n'
              'COPY stage FROM STDIN;\n' + encoded + '\n\\.\n' +
              (HERE / 'apply.sql').read_text(encoding='utf-8') + '\nCOMMIT;\n')
    return script.encode('utf-8')


def apply(snapshot):
    p = subprocess.run(['docker','compose','exec','-T','-e','PGCLIENTENCODING=UTF8','postgres',
                        'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','studenthub','-d','studenthub'],
                       cwd=ROOT,input=import_transaction(snapshot),stdout=subprocess.PIPE,check=True)
    return json.loads(p.stdout.decode().strip())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rooms',type=Path,required=True)
    parser.add_argument('--timetable',type=Path,required=True)
    parser.add_argument('--config',type=Path,default=HERE / 'term.json')
    parser.add_argument('--apply',action='store_true')
    parser.add_argument('--catalog-only',action='store_true',
                        help='Update an existing catalogue while keeping its imported timetable and verification settings.')
    args = parser.parse_args()
    metadata = dict(csv_sha256=fingerprint(args.rooms), workbook_sha256=fingerprint(args.timetable))
    if args.catalog_only:
        rooms = list(read_rooms(args.rooms).values())
        for room in rooms:
            room['loan_authorized'] = loan_authorized(room, ())
            room['timetable_verified'] = False
        snapshot = dict(rooms=rooms, catalog_only=True)
        report = {'rooms': len(rooms), 'catalog_only': True}
    else:
        config = json.loads(args.config.read_text(encoding='utf-8-sig'))
        rooms, rows, events, report = build(args.rooms,args.timetable,config)
        metadata['config'] = config
        snapshot = dict(rooms=rooms, rows=rows, events=events)
    if fingerprint(args.rooms) != metadata['csv_sha256'] or fingerprint(args.timetable) != metadata['workbook_sha256']:
        raise ValueError('Tệp nguồn đã thay đổi trong lúc đọc. Hãy chạy lại với bản đã lưu.')
    report.update(metadata)
    if args.apply:
        report['database'] = apply(dict(**metadata, **snapshot))
    output = ROOT / '.data' / ('import-result.json' if args.apply else 'import-preview.json')
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:report[k] for k in ('rooms','source_rows','classifications','dated_intervals','database') if k in report},indent=2))
    print(output)


if __name__ == '__main__':
    main()
