CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE users(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname text NOT NULL, nickname_key text NOT NULL UNIQUE,
  secret_hash text NOT NULL,
  status_text text NOT NULL DEFAULT '', avatar_color text NOT NULL DEFAULT '#e11d2e',
  avatar_attachment_id uuid,
  prefs jsonb NOT NULL DEFAULT '{}',
  failed_logins int NOT NULL DEFAULT 0, locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE roles(name text PRIMARY KEY, rank int NOT NULL);
INSERT INTO roles VALUES ('owner',3),('admin',2),('member',1);
CREATE TABLE group_memberships(
  user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  role text NOT NULL REFERENCES roles DEFAULT 'member',
  status text NOT NULL DEFAULT 'active' CHECK(status IN('active','suspended','removed')),
  joined_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX one_owner ON group_memberships(role) WHERE role='owner';
CREATE TABLE invitations(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE,
  label text NOT NULL DEFAULT '', created_by uuid REFERENCES users,
  target_user_id uuid REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  used_at timestamptz, used_by uuid REFERENCES users, revoked_at timestamptz);
CREATE TABLE sessions(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), token_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, csrf text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), rotated_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE member_permissions(
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, permission text NOT NULL,
  allowed boolean NOT NULL, PRIMARY KEY(user_id,permission));
CREATE TABLE rooms(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN('general','theme','dm')),
  name text NOT NULL, emoji text NOT NULL DEFAULT '💬', dm_key text UNIQUE,
  enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX one_general ON rooms(kind) WHERE kind='general';
INSERT INTO rooms(kind,name,emoji,enabled) VALUES
 ('general','Salon général','👑',true),('theme','Otaku Zone','🍥',false),('theme','Gaming Zone','🎮',false),
 ('theme','Basket Zone','🏀',false),('theme','Ciné Zone','🎬',false),('theme','Délire Zone','🤪',false);
CREATE TABLE room_members(
  room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY(room_id,user_id));
CREATE TABLE messages(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seq bigserial NOT NULL UNIQUE,
  room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users, client_id text NOT NULL,
  body text NOT NULL DEFAULT '', sticker text, expression text,
  reply_to uuid REFERENCES messages ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), edited_at timestamptz, deleted_at timestamptz,
  pinned_at timestamptz,
  UNIQUE(user_id,client_id));
CREATE INDEX messages_room_seq ON messages(room_id,seq DESC);
CREATE TABLE attachments(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users, room_id uuid REFERENCES rooms ON DELETE CASCADE,
  message_id uuid REFERENCES messages ON DELETE SET NULL,
  purpose text NOT NULL CHECK(purpose IN('message','avatar','sticker')),
  category text NOT NULL, object_key text NOT NULL UNIQUE, upload_id text,
  filename text NOT NULL, mime text NOT NULL, size bigint NOT NULL CHECK(size>0),
  status text NOT NULL DEFAULT 'uploading' CHECK(status IN('uploading','ready','deleted')),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX attachments_msg ON attachments(message_id);
CREATE TABLE reactions(
  id bigserial PRIMARY KEY, message_id uuid NOT NULL REFERENCES messages ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, emoji text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX reactions_msg ON reactions(message_id);
CREATE TABLE message_reads(
  room_id uuid NOT NULL REFERENCES rooms ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  last_seq bigint NOT NULL DEFAULT 0, PRIMARY KEY(room_id,user_id));
CREATE TABLE push_subscriptions(
  endpoint text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions ON DELETE CASCADE, data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE blocked_users(
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN('block','mute')), PRIMARY KEY(user_id,blocked_id));
CREATE TABLE reports(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES messages ON DELETE CASCADE, reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz);
CREATE TABLE admin_audit_logs(
  id bigserial PRIMARY KEY, actor_id uuid REFERENCES users, action text NOT NULL,
  target text NOT NULL DEFAULT '', details jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE app_settings(key text PRIMARY KEY, value jsonb NOT NULL);
-- Supabase expose le schéma public via son API : RLS sans aucune policy ferme cet accès.
-- Le serveur se connecte avec le rôle propriétaire des tables, qui n'est pas soumis à RLS.
DO $$ DECLARE t text; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP; END $$;
