-- Every table is owned by the migration role. The running service uses the
-- role consent_app, which cannot change or delete ledger rows or published notices.
CREATE TABLE IF NOT EXISTS orgs (
  id uuid PRIMARY KEY, name text NOT NULL, created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS orgs_name ON orgs (lower(name));

CREATE TABLE IF NOT EXISTS members (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs, email text NOT NULL UNIQUE,
  password_hash text NOT NULL, role text NOT NULL CHECK (role IN ('admin','auditor')),
  failed_attempts int NOT NULL DEFAULT 0, locked_until timestamptz, created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS people (
  id uuid PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL, password_hash text NOT NULL,
  failed_attempts int NOT NULL DEFAULT 0, locked_until timestamptz, created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY, token_hash text NOT NULL UNIQUE,
  person_id uuid REFERENCES people ON DELETE CASCADE, member_id uuid REFERENCES members ON DELETE CASCADE,
  device text NOT NULL, created_at timestamptz NOT NULL, last_seen timestamptz NOT NULL,
  expires_at timestamptz NOT NULL, reauth_at timestamptz,
  CHECK ((person_id IS NULL) <> (member_id IS NULL))
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY, person_id uuid NOT NULL REFERENCES people ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, used_at timestamptz
);

CREATE TABLE IF NOT EXISTS apps (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs, name text NOT NULL,
  return_url text NOT NULL, webhook_url text, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS apps_name ON apps (org_id, lower(name));
CREATE TABLE IF NOT EXISTS credentials (
  id text PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps, secret_hash text NOT NULL,
  created_at timestamptz NOT NULL, expires_at timestamptz, revoked_at timestamptz
);
CREATE TABLE IF NOT EXISTS purposes (
  id uuid PRIMARY KEY, org_id uuid NOT NULL REFERENCES orgs, code text NOT NULL, name text NOT NULL,
  data_types text[] NOT NULL CHECK (cardinality(data_types) > 0), recipients text[] NOT NULL,
  retention_days int NOT NULL CHECK (retention_days > 0), consent_days int NOT NULL CHECK (consent_days > 0),
  retired_at timestamptz, created_at timestamptz NOT NULL, UNIQUE (org_id, code)
);
CREATE TABLE IF NOT EXISTS notice_drafts (
  app_id uuid PRIMARY KEY REFERENCES apps, content jsonb NOT NULL, checklist jsonb NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS notice_versions (
  id uuid PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps, version int NOT NULL,
  content jsonb NOT NULL, content_hash text NOT NULL, widened jsonb NOT NULL,
  published_at timestamptz NOT NULL, UNIQUE (app_id, version)
);

-- A subject is one person inside one application. Its id is random, so two
-- applications cannot match people. Erasing an account clears person_id.
CREATE TABLE IF NOT EXISTS subjects (
  id text PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps,
  person_id uuid REFERENCES people ON DELETE SET NULL, UNIQUE (app_id, person_id)
);
CREATE TABLE IF NOT EXISTS consent_requests (
  id text PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps, person_id uuid REFERENCES people ON DELETE CASCADE,
  purpose_codes text[] NOT NULL, state text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','no_choice')),
  subject_id text REFERENCES subjects, code_hash text, code_used_at timestamptz,
  created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, finished_at timestamptz
);
CREATE TABLE IF NOT EXISTS consents (
  id uuid PRIMARY KEY, subject_id text NOT NULL REFERENCES subjects, purpose_id uuid NOT NULL REFERENCES purposes,
  notice_version_id uuid NOT NULL REFERENCES notice_versions, language text NOT NULL,
  state text NOT NULL CHECK (state IN ('granted','declined','withdrawn','expired')),
  decided_at timestamptz NOT NULL, expires_at timestamptz, UNIQUE (subject_id, purpose_id)
);

CREATE TABLE IF NOT EXISTS ledger (
  org_id uuid NOT NULL REFERENCES orgs, seq int NOT NULL, at text NOT NULL, type text NOT NULL,
  actor text NOT NULL, subject text, payload jsonb NOT NULL,
  prev_hash text NOT NULL, hash text NOT NULL, PRIMARY KEY (org_id, seq)
);
CREATE INDEX IF NOT EXISTS ledger_subject ON ledger (subject);

CREATE TABLE IF NOT EXISTS alerts (
  id uuid PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps, body jsonb NOT NULL,
  attempts int NOT NULL DEFAULT 0, next_at timestamptz NOT NULL, delivered_at timestamptz
);

CREATE OR REPLACE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
CREATE OR REPLACE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON ledger
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE OR REPLACE TRIGGER notices_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON notice_versions
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();

-- Roles belong to the whole server, so another database may create this one at the same moment.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'consent_app') THEN CREATE ROLE consent_app NOLOGIN; END IF;
EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
END $$;
GRANT USAGE ON SCHEMA public TO consent_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO consent_app;
REVOKE UPDATE, DELETE, TRUNCATE ON ledger, notice_versions FROM consent_app;
