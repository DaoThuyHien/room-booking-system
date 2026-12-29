CREATE TABLE room_use_return_photos (
    session_id bigint REFERENCES room_use_returns(session_id),
    position integer CHECK (position>=1),
    media_type text NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
    photo bytea NOT NULL,
    PRIMARY KEY (session_id,position)
);
INSERT INTO room_use_return_photos(session_id,position,media_type,photo)
SELECT session_id,1,photo_media_type,photo FROM room_use_returns WHERE photo IS NOT NULL;
ALTER TABLE room_use_returns DROP COLUMN photo, DROP COLUMN photo_media_type;
