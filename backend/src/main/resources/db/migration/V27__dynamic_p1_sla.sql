ALTER TABLE booking_requests
 ADD COLUMN confirmation_safe_at TIMESTAMPTZ,
 ADD COLUMN confirmation_first_delivered_at TIMESTAMPTZ,
 ADD COLUMN confirmation_expires_at TIMESTAMPTZ,
 ADD COLUMN pdt_remind_six_at TIMESTAMPTZ,
 ADD COLUMN pdt_remind_nine_at TIMESTAMPTZ,
 ADD COLUMN pdt_reminded_six_at TIMESTAMPTZ,
 ADD COLUMN pdt_reminded_nine_at TIMESTAMPTZ,
 ADD COLUMN pdt_urgent_at TIMESTAMPTZ,
 ADD COLUMN pdt_urgent_notified_at TIMESTAMPTZ;
