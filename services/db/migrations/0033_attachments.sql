-- Files on a task: on a note, or as evidence for a Done-when check (docs/design/attachments.md). The bytes are in S3,
-- under the workspace's id and the file's. This table says whose they are and counts them against the plan.
--
-- A file is in use while its note or a check (the check's "files" list) points at it. Taking it off only unlinks it, so
-- undo works, and the nightly sweep removes what nothing uses. There is no foreign key to the task on purpose: a deleted
-- task comes back from the trash with its files, and they count until the sweep has freed the space.
--
-- Same Data API rules as 0001: CAST(x AS t), no colon before a word.

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL DEFAULT app_ws() REFERENCES workspaces ON DELETE CASCADE,
  issue_id uuid NOT NULL,
  -- The note it is on; NULL for evidence, and for one not used yet or any more.
  comment_id uuid,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  type text NOT NULL CHECK (length(type) BETWEEN 1 AND 100),
  size integer NOT NULL CHECK (size > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX attachments_issue ON attachments (workspace_id, issue_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON attachments TO pivot_app;
ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY ws ON attachments USING (workspace_id = app_ws()) WITH CHECK (workspace_id = app_ws());

CREATE FUNCTION attachment_json(a attachments) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', a.id, 'issueId', a.issue_id, 'commentId', a.comment_id, 'name', a.name,
    'type', a.type, 'size', a.size, 'createdAt', iso(a.created_at))
$$;

-- Whether a note or a check of the task points at the file.
CREATE FUNCTION attachment_used(a attachments) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM comments c WHERE c.id = a.comment_id AND c.workspace_id = a.workspace_id)
    OR EXISTS (SELECT 1 FROM issues i, jsonb_array_elements(i.done_when) d
      WHERE i.id = a.issue_id AND i.workspace_id = a.workspace_id AND d->'files' @> to_jsonb(a.id))
$$;

-- The function of 0020_limits, with files.
CREATE OR REPLACE FUNCTION plan_limit(plan text, what text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN plan = 'free' THEN CASE what
    WHEN 'projects' THEN 3
    WHEN 'tasks' THEN 300
    WHEN 'entries per task' THEN 200
    WHEN 'links per task' THEN 50
    WHEN 'places' THEN 20
    WHEN 'artifacts' THEN 200
    WHEN 'tracks and milestones' THEN 100
    WHEN 'agent connections' THEN 3
    WHEN 'files' THEN 500
    WHEN 'MB of files' THEN 100
    WHEN 'MB a file' THEN 10
  END
  -- Any plan: a mistake shouldn't fill the bucket.
  WHEN what = 'MB a file' THEN 100 END
$$;

-- Counts every file with a row, used or not, so that adding and removing in turn can't store more than the plan allows.
CREATE FUNCTION enforce_file_quota() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  plan text;
  n bigint;
  bytes bigint;
BEGIN
  SELECT w.plan INTO plan FROM workspaces w WHERE w.id = NEW.workspace_id;
  IF NEW.size > plan_limit(plan, 'MB a file') * 1048576 THEN
    RAISE EXCEPTION 'A file can be up to % MB.', plan_limit(plan, 'MB a file') USING ERRCODE = '53400';
  END IF;
  IF plan_limit(plan, 'MB of files') IS NULL THEN
    RETURN NEW;
  END IF;
  -- One at a time, or uploads that start together would each see the room the others take.
  PERFORM pg_advisory_xact_lock(hashtextextended('files ' || NEW.workspace_id, 0));
  SELECT count(*), COALESCE(sum(a.size), 0) INTO n, bytes FROM attachments a WHERE a.workspace_id = NEW.workspace_id;
  IF n >= plan_limit(plan, 'files') OR bytes + NEW.size > plan_limit(plan, 'MB of files') * 1048576 THEN
    RAISE EXCEPTION 'Free Stephen holds % files and % MB, and this one doesn''t fit. Remove some (that makes room within a day), or move to your own Stephen stack.',
      plan_limit(plan, 'files'), plan_limit(plan, 'MB of files') USING ERRCODE = '53400';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER enforce_quota BEFORE INSERT ON attachments FOR EACH ROW EXECUTE FUNCTION enforce_file_quota();

-- History has an entry when a file is taken off a note or put back. A new note's files belong to the note's own entry,
-- and evidence is recorded with its check.
CREATE FUNCTION record_file() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent issues;
  sid uuid;
BEGIN
  SELECT * INTO parent FROM issues WHERE id = NEW.issue_id AND workspace_id = NEW.workspace_id;
  IF parent.id IS NULL OR app_setting('history') = 'off'
    OR EXISTS (SELECT 1 FROM comments c WHERE c.id = NEW.comment_id AND c.created_at = now()) THEN
    RETURN NULL;
  END IF;
  sid := (SELECT id FROM sessions WHERE id = CAST(app_setting('session') AS uuid) AND workspace_id = NEW.workspace_id);
  INSERT INTO changes (workspace_id, member_id, via, session_id, agent, kind, action, project_id, issue_id, item_id, label, title)
    VALUES (NEW.workspace_id, CAST(app_setting('me') AS uuid), COALESCE(app_setting('via'), 'system'), sid,
      COALESCE((SELECT NULLIF(agent, '') FROM sessions WHERE id = sid),
        (SELECT name FROM api_tokens WHERE id = CAST(app_setting('token') AS uuid) AND workspace_id = NEW.workspace_id), ''),
      'file', CASE WHEN NEW.comment_id IS NULL THEN 'deleted' ELSE 'created' END,
      parent.project_id, parent.id, NEW.id, parent.key, NEW.name);
  RETURN NULL;
END
$$;
CREATE TRIGGER record_change AFTER UPDATE OF comment_id ON attachments FOR EACH ROW
  WHEN (OLD.comment_id IS DISTINCT FROM NEW.comment_id) EXECUTE FUNCTION record_file();
