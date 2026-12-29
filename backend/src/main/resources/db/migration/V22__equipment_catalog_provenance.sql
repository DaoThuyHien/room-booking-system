-- The optional demonstration tool sets this marker on estimated catalog counts.
-- Real counts, inspector and inspection time remain independent of this marker.
alter table room_equipment
    add column demo_catalog boolean not null default false,
    add constraint room_equipment_demo_positive check (not demo_catalog or standard_count > 0);
