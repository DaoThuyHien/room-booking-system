LOCK TABLE academic_clubs IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE target ON COMMIT DROP AS
SELECT r.*, CASE WHEN c.organization_id IS NULL THEN 'insert'
                 WHEN c.organization_name<>r.organization_name THEN 'update' ELSE 'unchanged' END action
FROM payload, jsonb_to_recordset(convert_from(decode(data,'base64'),'UTF8')::jsonb)
    AS r(organization_id integer,organization_name text)
LEFT JOIN academic_clubs c USING(organization_id);
CREATE UNIQUE INDEX ON target(organization_id);

CREATE TEMP VIEW snapshot_report AS
SELECT jsonb_build_object('inserted',count(*) FILTER (WHERE action='insert'),
    'updated',count(*) FILTER (WHERE action='update'),'unchanged',count(*) FILTER (WHERE action='unchanged'),
    'expected',23,'read',count(*),'valid',count(*)=23 AND min(organization_id)=1 AND max(organization_id)=23
        AND NOT EXISTS (SELECT FROM academic_clubs WHERE NOT is_demo AND organization_id NOT BETWEEN 1 AND 23)
        AND NOT EXISTS (SELECT FROM target t JOIN academic_clubs c USING (organization_id) WHERE c.is_demo),
    'expected_delta',true) report, ''::text state_hash FROM target;

-- APPLY SNAPSHOT
INSERT INTO academic_clubs AS c (organization_id,organization_name)
SELECT organization_id,organization_name FROM target WHERE action<>'unchanged'
ON CONFLICT (organization_id) DO UPDATE SET organization_name=excluded.organization_name WHERE NOT c.is_demo;
