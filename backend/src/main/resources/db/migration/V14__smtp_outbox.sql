ALTER TABLE email_outbox DROP CONSTRAINT email_outbox_status_check,
    ADD CHECK (status IN ('DEMO_READY','PENDING','SENDING','SENT','FAILED','BLOCKED','UNCERTAIN')),
    ADD COLUMN smtp_requested boolean NOT NULL DEFAULT false,
    ADD COLUMN smtp_next_attempt_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN smtp_claimed_at timestamptz,
    ADD COLUMN smtp_sent_at timestamptz;

-- Existing rows keep smtp_requested=false. Enabling transport alone never queues old rows.
CREATE INDEX email_outbox_smtp_queue ON email_outbox(smtp_next_attempt_at,id)
    WHERE smtp_requested AND status='PENDING';
CREATE INDEX email_outbox_smtp_inflight ON email_outbox(smtp_claimed_at)
    WHERE smtp_requested AND status='SENDING';
