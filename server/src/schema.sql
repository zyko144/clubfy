-- Clubly : schéma complet (toutes les phases). Idempotent.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  first_name    TEXT NOT NULL,
  last_name     TEXT NOT NULL,
  phone         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS clubs (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  sport       TEXT NOT NULL,
  city        TEXT,
  color       TEXT NOT NULL DEFAULT '#16a34a',
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rôle d'un compte dans un club : admin = bureau, coach = entraîneur, member = membre/parent
CREATE TABLE IF NOT EXISTS club_roles (
  club_id  INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id  INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role     TEXT NOT NULL CHECK (role IN ('admin', 'coach', 'member')),
  title    TEXT,                      -- ex: Président, Trésorier
  PRIMARY KEY (club_id, user_id)
);

CREATE TABLE IF NOT EXISTS seasons (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,          -- ex: 2026-2027
  starts_on   DATE NOT NULL,
  ends_on     DATE NOT NULL,
  is_current  BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS seasons_one_current ON seasons (club_id) WHERE is_current;

CREATE TABLE IF NOT EXISTS teams (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  season_id   INT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,          -- ex: U13 A
  category    TEXT,                   -- ex: U13, Seniors, Loisirs
  color       TEXT NOT NULL DEFAULT '#16a34a',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Licencié (peut être un enfant sans compte)
CREATE TABLE IF NOT EXISTS members (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id     INT REFERENCES users(id) ON DELETE SET NULL,   -- si le membre a son propre compte
  first_name  TEXT NOT NULL,
  last_name   TEXT NOT NULL,
  birth_date  DATE,
  email       TEXT,
  phone       TEXT,
  license_no  TEXT,
  archived    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS members_club_idx ON members (club_id);

-- Parents / responsables légaux
CREATE TABLE IF NOT EXISTS guardians (
  member_id  INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  relation   TEXT NOT NULL DEFAULT 'parent',
  PRIMARY KEY (member_id, user_id)
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id    INT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  member_id  INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  role       TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'coach')),
  PRIMARY KEY (team_id, member_id)
);

CREATE TABLE IF NOT EXISTS invitations (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  token       TEXT NOT NULL UNIQUE,
  member_id   INT REFERENCES members(id) ON DELETE CASCADE,   -- invitation liée à une fiche
  role        TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'coach', 'member')),
  relation    TEXT NOT NULL DEFAULT 'self' CHECK (relation IN ('self', 'parent')),
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  used_by     INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  team_id     INT REFERENCES teams(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('training', 'match', 'event')),
  title       TEXT NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ,
  meet_at     TIMESTAMPTZ,
  location    TEXT,
  opponent    TEXT,
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_club_time_idx ON events (club_id, starts_at);

CREATE TABLE IF NOT EXISTS attendances (
  event_id      INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id     INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'present', 'absent', 'maybe')),
  responded_by  INT REFERENCES users(id) ON DELETE SET NULL,
  responded_at  TIMESTAMPTZ,
  PRIMARY KEY (event_id, member_id)
);

CREATE TABLE IF NOT EXISTS memberships (
  id            SERIAL PRIMARY KEY,
  club_id       INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  season_id     INT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  member_id     INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  amount_cents  INT NOT NULL CHECK (amount_cents >= 0),
  status        TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'waived')),
  due_on        DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (season_id, member_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id             SERIAL PRIMARY KEY,
  membership_id  INT NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  amount_cents   INT NOT NULL CHECK (amount_cents > 0),
  method         TEXT NOT NULL CHECK (method IN ('cash', 'check', 'transfer', 'card', 'helloasso', 'passsport', 'other')),
  reference      TEXT,
  paid_on        DATE NOT NULL DEFAULT current_date,
  recorded_by    INT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS documents (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  member_id   INT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('medical_certificate', 'health_questionnaire', 'license', 'parental_authorization', 'id_photo', 'other')),
  file_path   TEXT,
  expires_on  DATE,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'valid', 'rejected')),
  uploaded_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS announcements (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  team_id     INT REFERENCES teams(id) ON DELETE CASCADE,   -- null = tout le club
  author_id   INT REFERENCES users(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  pinned      BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  keys        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== Phase 5 : vérification des clubs + documents =====
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_platform_admin BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE clubs ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS rna TEXT;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS siret TEXT;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS president_name TEXT;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS verified_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE clubs ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
DO $$ BEGIN
  ALTER TABLE clubs ADD CONSTRAINT clubs_verification_status_check CHECK (verification_status IN ('draft', 'submitted', 'approved', 'rejected'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS club_verification_docs (
  id             SERIAL PRIMARY KEY,
  club_id        INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('rna_receipt', 'jo_publication', 'statutes', 'board_minutes', 'president_id', 'other')),
  file_path      TEXT NOT NULL,
  original_name  TEXT NOT NULL,
  mime           TEXT NOT NULL,
  size_bytes     INT NOT NULL,
  uploaded_by    INT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE documents ADD COLUMN IF NOT EXISTS original_name TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS mime TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS size_bytes INT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS reviewed_by INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
CREATE INDEX IF NOT EXISTS documents_member_idx ON documents (member_id, type);

-- ===== Phase 6 : annonces, notifications =====
CREATE TABLE IF NOT EXISTS notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  club_id     INT REFERENCES clubs(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT,
  url         TEXT,
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);
ALTER TABLE events ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS user_agent TEXT;

-- ===== Stockage des fichiers en base (Vercel) =====
CREATE TABLE IF NOT EXISTS stored_files (
  path        TEXT PRIMARY KEY,
  mime        TEXT NOT NULL,
  data        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== Profils, code club, demandes d'adhésion =====
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'player';
DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_account_type_check CHECK (account_type IN ('player', 'coach', 'manager'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE clubs ADD COLUMN IF NOT EXISTS join_code TEXT;
UPDATE clubs SET join_code = upper(substr(md5(random()::text || id::text), 1, 6)) WHERE join_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS clubs_join_code_idx ON clubs (join_code);

CREATE TABLE IF NOT EXISTS join_requests (
  id               SERIAL PRIMARY KEY,
  club_id          INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id          INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_role   TEXT NOT NULL DEFAULT 'member' CHECK (requested_role IN ('member', 'coach')),
  relation         TEXT NOT NULL DEFAULT 'self' CHECK (relation IN ('self', 'parent')),
  child_first_name TEXT,
  child_last_name  TEXT,
  child_birth_date DATE,
  message          TEXT,
  id_type          TEXT NOT NULL CHECK (id_type IN ('id_card', 'passport', 'residence_permit')),
  id_front_path    TEXT,
  id_back_path     TEXT,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  member_id        INT REFERENCES members(id) ON DELETE SET NULL,
  reviewed_by      INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at      TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS join_requests_club_idx ON join_requests (club_id, status);
CREATE INDEX IF NOT EXISTS join_requests_user_idx ON join_requests (user_id);

-- ===== V4 : messagerie, motif d'adhésion, tutoriel =====
ALTER TABLE join_requests ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_done BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS chat_rooms (
  id          SERIAL PRIMARY KEY,
  club_id     INT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('club', 'staff', 'team', 'group')),
  team_id     INT REFERENCES teams(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  emoji       TEXT,
  staff_write_only BOOLEAN NOT NULL DEFAULT false,
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_default_idx ON chat_rooms (club_id, kind) WHERE kind IN ('club', 'staff');
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_team_idx ON chat_rooms (team_id) WHERE kind = 'team';

CREATE TABLE IF NOT EXISTS chat_room_members (
  room_id INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id          BIGSERIAL PRIMARY KEY,
  room_id     INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  user_id     INT REFERENCES users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'image', 'file', 'audio', 'system')),
  body        TEXT,
  file_path   TEXT,
  file_mime   TEXT,
  file_name   TEXT,
  file_size   INT,
  reply_to    BIGINT REFERENCES chat_messages(id) ON DELETE SET NULL,
  pinned      BOOLEAN NOT NULL DEFAULT false,
  deleted_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_room_idx ON chat_messages (room_id, id DESC);

CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id BIGINT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS chat_reads (
  room_id      INT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  user_id      INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_id BIGINT NOT NULL DEFAULT 0,
  muted        BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (room_id, user_id)
);
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS chat_messages_updated_idx ON chat_messages (room_id, updated_at);
