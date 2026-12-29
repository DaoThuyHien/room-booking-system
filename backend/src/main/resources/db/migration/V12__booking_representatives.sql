ALTER TABLE organizations DROP CONSTRAINT organizations_type_check,
    ADD CHECK (type IN ('CLASS','CLUB','OTHER')),
    ADD COLUMN class_code varchar(64) UNIQUE REFERENCES academic_classes(code),
    ADD COLUMN club_id integer UNIQUE REFERENCES academic_clubs(organization_id),
    ADD COLUMN confirmer_role text,
    ADD CHECK (class_code IS NULL OR type='CLASS'),
    ADD CHECK (club_id IS NULL OR type='CLUB'),
    ADD CHECK (type<>'OTHER' OR nullif(trim(confirmer_role),'') IS NOT NULL);
CREATE UNIQUE INDEX organizations_other_name ON organizations(lower(trim(name))) WHERE type='OTHER' AND active;

-- One write at submission. Pre-V12 requests continue to use the original P1 relationships.
CREATE TABLE booking_representatives (
    request_id bigint PRIMARY KEY REFERENCES booking_requests(id),
    kind text NOT NULL CHECK (kind IN ('CLASS','CLUB','OTHER')),
    unit_name text NOT NULL, club_id integer, academic_year text,
    signer_name text NOT NULL, signer_email text NOT NULL, signer_role text NOT NULL,
    CHECK ((kind='CLUB') = (club_id IS NOT NULL)),
    CHECK ((kind='CLASS') = (academic_year IS NOT NULL))
);
