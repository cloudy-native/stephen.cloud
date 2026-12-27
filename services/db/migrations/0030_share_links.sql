-- Share links: whoever has one can read one project, without an account
-- (docs/design/sharing.md). Only the token's hash is kept, and removing the
-- row is what ends the link.
--
-- Same Data API rules as 0001: CAST(x AS t), no colon before a word.

CREATE TABLE share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL DEFAULT app_ws(),
  project_id uuid NOT NULL,
  -- Who it is for, in the owner's words.
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- NULL: until it is removed.
  expires_at timestamptz,
  FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX share_links_project ON share_links (workspace_id, project_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON share_links TO pivot_app;
ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY ws ON share_links USING (workspace_id = app_ws()) WITH CHECK (workspace_id = app_ws());

CREATE TRIGGER record_change AFTER INSERT OR DELETE ON share_links FOR EACH ROW EXECUTE FUNCTION record_change('share');

CREATE FUNCTION share_json(s share_links) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', s.id, 'projectId', s.project_id, 'name', s.name,
    'createdAt', iso(s.created_at), 'expiresAt', iso(s.expires_at))
$$;
