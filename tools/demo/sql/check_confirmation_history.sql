-- Diagnostic 02A. Only metadata for the two requested business codes.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'Asia/Ho_Chi_Minh';

SELECT b.code, prior.code AS revision_of, b.status, b.created_at, b.confirmed_at,
       a.approved AS level1_approved, a.created_at AS level1_decided_at,
       (SELECT count(*) FROM booking_audit h
        WHERE h.request_id=b.id AND h.action='CONFIRMATION_REMINDER') AS reminders_created
FROM booking_requests b
LEFT JOIN booking_requests prior ON prior.id=b.revision_of_id
LEFT JOIN booking_approvals a ON a.request_id=b.id AND a.level=1
WHERE b.code IN ('P1-000001','P1-000002')
ORDER BY b.code;

SELECT b.code, w.command_type, w.approved, w.created_at, w.processed_at,
       w.attempts, w.last_error IS NOT NULL AS has_dispatch_error
FROM workflow_commands w JOIN booking_requests b ON b.id=w.request_id
WHERE b.code IN ('P1-000001','P1-000002') ORDER BY b.code,w.id;

SELECT b.code, u.role AS recipient_role, e.recipient_user_id, e.subject,
       e.created_at, e.status, e.attempts, e.smtp_requested, e.smtp_sent_at
FROM email_outbox e JOIN booking_requests b ON b.id=e.request_id
JOIN users u ON u.id=e.recipient_user_id
WHERE b.code IN ('P1-000001','P1-000002') ORDER BY b.code,e.created_at,e.id;
COMMIT;
