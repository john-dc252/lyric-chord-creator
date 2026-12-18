CREATE TABLE contributors (
  id uuid PRIMARY KEY,
  user_id uuid UNIQUE NOT NULL REFERENCES users ON DELETE CASCADE,
  username text UNIQUE NOT NULL CHECK (username ~ '^[a-z0-9_]{3,30}$')
);
CREATE TABLE username_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contributor_id uuid NOT NULL REFERENCES contributors ON DELETE CASCADE,
  previous text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX username_history ON username_changes(contributor_id,changed_at);
CREATE INDEX username_reservations ON username_changes(previous,changed_at);
CREATE TABLE public_templates (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE REFERENCES contributors(user_id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  content text NOT NULL,
  songs jsonb NOT NULL,
  search jsonb NOT NULL,
  revision int NOT NULL DEFAULT 1,
  parent_template_id uuid REFERENCES public_templates ON DELETE SET NULL,
  source jsonb,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_id,request_id)
);
CREATE INDEX template_parent ON public_templates(parent_template_id);
CREATE INDEX template_catalog ON public_templates(created_at DESC,id DESC) WHERE NOT hidden;
CREATE TABLE public_reports (
  id uuid PRIMARY KEY,
  template_id uuid NOT NULL REFERENCES public_templates ON DELETE CASCADE,
  reporter_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  reason text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX open_report ON public_reports(template_id,reporter_id) WHERE status='open';
