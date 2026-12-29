create table equipment_types (
    code text primary key,
    name text not null unique,
    unit text not null,
    sort_order integer not null unique
);

insert into equipment_types(code, name, unit, sort_order) values
    ('LIGHT', 'Đèn chiếu sáng', 'cái', 1),
    ('FAN', 'Quạt', 'cái', 2),
    ('AC', 'Điều hòa', 'cái', 3),
    ('FURNITURE', 'Bàn ghế', 'bộ', 4),
    ('BOARD', 'Bảng', 'cái', 5),
    ('PROJECTOR', 'Máy chiếu', 'cái', 6),
    ('SPEAKER', 'Loa', 'cái', 7),
    ('MIC', 'Micro', 'cái', 8);

create table room_equipment (
    room_id bigint not null references rooms,
    type_code text not null references equipment_types,
    standard_count integer not null check (standard_count between 0 and 999),
    actual_count integer check (actual_count between 0 and 999),
    good_count integer check (good_count between 0 and 999),
    damaged_count integer check (damaged_count between 0 and 999),
    maintenance_count integer check (maintenance_count between 0 and 999),
    note varchar(1000),
    inspected_at timestamptz,
    inspected_by bigint references users,
    revision bigint not null default 1,
    primary key (room_id, type_code),
    check (
        (actual_count is null and good_count is null and damaged_count is null and
            maintenance_count is null and inspected_at is null and inspected_by is null)
        or
        (actual_count is not null and good_count is not null and damaged_count is not null and
            maintenance_count is not null and inspected_at is not null and inspected_by is not null and
            actual_count = good_count + damaged_count + maintenance_count)
    )
);

create table room_equipment_history (
    id bigint generated always as identity primary key,
    room_id bigint not null,
    type_code text not null,
    event_kind text not null check (event_kind in ('CATALOG', 'INVENTORY')),
    actor_id bigint not null references users,
    recorded_at timestamptz not null,
    snapshot jsonb not null,
    incident_id bigint references room_use_incidents,
    return_session_id bigint references room_use_returns,
    check (num_nonnulls(incident_id, return_session_id) <= 1),
    foreign key (room_id, type_code) references room_equipment(room_id, type_code)
);
create index room_equipment_history_recent on room_equipment_history(room_id, id desc);
