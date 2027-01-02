-- CRAZY GANG community experience: nested rooms, appearance, access requests, events and news.
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS parent_room_id uuid REFERENCES rooms(id) ON DELETE CASCADE;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS rooms_parent_order ON rooms(parent_room_id, sort_order, created_at);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='rooms_parent_theme_only') THEN
    ALTER TABLE rooms ADD CONSTRAINT rooms_parent_theme_only CHECK (parent_room_id IS NULL OR kind='theme');
  END IF;
END $$;

ALTER TABLE users ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS target_nickname_key text;
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS target_nickname text;

ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_purpose_check;
ALTER TABLE attachments ADD CONSTRAINT attachments_purpose_check
  CHECK (purpose IN ('message','avatar','sticker','background'));

CREATE TABLE IF NOT EXISTS app_appearance(
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  global_background_attachment_id uuid REFERENCES attachments(id) ON DELETE SET NULL,
  background_position text NOT NULL DEFAULT 'center' CHECK(background_position IN ('center','top','bottom','left','right','top left','top right','bottom left','bottom right')),
  background_size text NOT NULL DEFAULT 'cover' CHECK(background_size IN ('cover','contain')),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO app_appearance(singleton) VALUES(true) ON CONFLICT(singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS room_appearance(
  room_id uuid PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
  background_attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  background_position text NOT NULL DEFAULT 'center' CHECK(background_position IN ('center','top','bottom','left','right','top left','top right','bottom left','bottom right')),
  background_size text NOT NULL DEFAULT 'cover' CHECK(background_size IN ('cover','contain')),
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS access_requests(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname text NOT NULL,
  contact text NOT NULL DEFAULT '',
  reason text NOT NULL,
  ip_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES users(id),
  CHECK (length(nickname) BETWEEN 2 AND 24),
  CHECK (length(reason) BETWEEN 10 AND 500),
  CHECK (length(contact) <= 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS access_requests_one_pending_name
  ON access_requests(lower(nickname)) WHERE status='pending';
CREATE INDEX IF NOT EXISTS access_requests_recent ON access_requests(status, created_at DESC);

CREATE TABLE IF NOT EXISTS community_posts(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('event','announcement')),
  approval_status text NOT NULL DEFAULT 'approved' CHECK(approval_status IN ('pending','approved','rejected')),
  title text NOT NULL CHECK(length(title) BETWEEN 3 AND 100),
  body text NOT NULL CHECK(length(body) BETWEEN 1 AND 3000),
  room_id uuid REFERENCES rooms(id) ON DELETE SET NULL,
  image_attachment_id uuid REFERENCES attachments(id) ON DELETE SET NULL,
  starts_at timestamptz,
  location text NOT NULL DEFAULT '',
  publish_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  pinned_at timestamptz,
  reminder_sent_at timestamptz,
  CHECK(kind <> 'event' OR starts_at IS NOT NULL),
  CHECK(length(location) <= 160)
);
CREATE INDEX IF NOT EXISTS community_posts_publish ON community_posts(publish_at) WHERE published_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX IF NOT EXISTS community_posts_visible ON community_posts(published_at DESC, starts_at);

CREATE TABLE IF NOT EXISTS event_rsvps(
  post_id uuid NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL CHECK(status IN ('going','interested')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,user_id)
);
CREATE INDEX IF NOT EXISTS event_rsvps_status ON event_rsvps(post_id,status);

CREATE TABLE IF NOT EXISTS news_sources(
  id text PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL,
  feed_url text NOT NULL,
  allowed_host text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  last_synced_at timestamptz,
  last_error_at timestamptz
);
INSERT INTO news_sources(id,name,category,feed_url,allowed_host) VALUES
 ('ign','IGN','Gaming','https://www.ign.com/rss/v2/articles/feed','ign.com'),
 ('pcgamer','PC Gamer','Gaming','https://www.pcgamer.com/feeds.xml','pcgamer.com'),
 ('ann','Anime News Network','Manga & anime','https://www.animenewsnetwork.com/newsfeed/rss.xml','animenewsnetwork.com'),
 ('bbcsport','BBC Sport','Sport','https://feeds.bbci.co.uk/sport/rss.xml','bbci.co.uk'),
 ('theverge','The Verge','Technologie','https://www.theverge.com/rss/index.xml','theverge.com'),
 ('variety','Variety','Cinéma & séries','https://variety.com/feed/','variety.com'),
 ('france24','France 24','Actualités générales','https://www.france24.com/fr/rss','france24.com')
ON CONFLICT(id) DO NOTHING;

CREATE TABLE IF NOT EXISTS news_items(
  id bigserial PRIMARY KEY,
  source_id text NOT NULL REFERENCES news_sources(id) ON DELETE CASCADE,
  url text NOT NULL UNIQUE,
  title text NOT NULL,
  summary text NOT NULL DEFAULT '',
  category text NOT NULL,
  published_at timestamptz,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS news_items_recent ON news_items(published_at DESC NULLS LAST, fetched_at DESC);

-- New accounts inherit in-app notification defaults; push remains opt-in and requires browser permission.
ALTER TABLE users ALTER COLUMN prefs SET DEFAULT '{"notify":true,"sound":true,"presence":true,"readReceipts":true,"push":false}'::jsonb;
UPDATE users
   SET prefs =
     prefs || CASE WHEN prefs ? 'notify' THEN '{}'::jsonb ELSE '{"notify":true}'::jsonb END
           || CASE WHEN prefs ? 'sound' THEN '{}'::jsonb ELSE '{"sound":true}'::jsonb END
           || CASE WHEN prefs ? 'presence' THEN '{}'::jsonb ELSE '{"presence":true}'::jsonb END
           || CASE WHEN prefs ? 'readReceipts' THEN '{}'::jsonb ELSE '{"readReceipts":true}'::jsonb END
 WHERE true;

-- These new tables are not part of the original migration's RLS sweep.
-- Keep direct database API access closed; the application server uses the table owner role.
ALTER TABLE app_appearance ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_appearance ENABLE ROW LEVEL SECURITY;
ALTER TABLE access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE news_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE news_items ENABLE ROW LEVEL SECURITY;
