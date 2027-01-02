-- Migration additive : aucune table ni colonne existante n'est modifiée ou supprimée.
CREATE TABLE message_receipts(
  message_id uuid NOT NULL REFERENCES messages ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  delivered_at timestamptz, read_at timestamptz,
  PRIMARY KEY(message_id,user_id));
CREATE INDEX receipts_pending ON message_receipts(user_id) WHERE delivered_at IS NULL OR read_at IS NULL;
CREATE TABLE notifications(
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN('dm','mention','reply','reaction')),
  room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES messages ON DELETE CASCADE,
  emoji text,
  created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
  UNIQUE(user_id,message_id,actor_id,kind));
CREATE INDEX notifications_user ON notifications(user_id,id DESC);
CREATE TABLE room_prefs(
  room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  level text NOT NULL CHECK(level IN('all','mentions','none')),
  PRIMARY KEY(room_id,user_id));
ALTER TABLE message_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_prefs ENABLE ROW LEVEL SECURITY;
