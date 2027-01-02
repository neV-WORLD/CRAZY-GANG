CREATE TABLE calls(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE,
  call_room_name text NOT NULL UNIQUE,
  kind text NOT NULL CHECK(kind IN ('audio','video')),
  created_by uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'ringing' CHECK(status IN ('ringing','active','ended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ended_at timestamptz
);
CREATE INDEX calls_room_active ON calls(room_id,created_at DESC) WHERE status IN ('ringing','active');
ALTER TABLE calls ENABLE ROW LEVEL SECURITY;
