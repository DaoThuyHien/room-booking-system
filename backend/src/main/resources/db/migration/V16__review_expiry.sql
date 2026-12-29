ALTER TABLE booking_requests DROP CONSTRAINT booking_requests_status_check,
    ADD CONSTRAINT booking_requests_status_check CHECK (status IN (
        'SUBMITTING', 'PENDING_CONFIRMATION', 'PENDING_REVIEW', 'APPROVED',
        'REJECTED', 'EXPIRED', 'REVIEW_EXPIRED', 'CONFLICT', 'CANCELLED'
    ));

CREATE INDEX pending_review_deadline ON booking_requests (pdt_overdue_at, id)
    WHERE status = 'PENDING_REVIEW';
