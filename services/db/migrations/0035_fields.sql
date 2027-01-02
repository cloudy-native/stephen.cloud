-- Dates and numbers a task holds as its own fields: {"Uploaded": "2026-12-20", "Stayed to watch %": 41.5}.
-- A number is a JSON number and a date is YYYY-MM-DD, so both sort as they are.
--
-- Same Data API rules as 0001: CAST(x AS t), no colon before a word.

ALTER TABLE issues ADD COLUMN fields jsonb NOT NULL DEFAULT '{}'
  CONSTRAINT issues_fields_check CHECK (jsonb_typeof(fields) = 'object')
  CONSTRAINT issues_fields_size_check CHECK (length(CAST(fields AS text)) <= 4000);

-- `cur` with the fields in `patch` set, and those that are null taken out. The rest stay, so two sessions can each
-- write their own. A name matches in any case, and is then spelled as in `patch`. mergeFields in web/src/data/fields.ts
-- does the same.
CREATE FUNCTION merge_fields(cur jsonb, patch jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  r jsonb := cur;
  k text;
  v jsonb;
  name text;
BEGIN
  IF jsonb_typeof(patch) <> 'object' THEN
    RAISE EXCEPTION 'fields must be an object of names and values' USING ERRCODE = '22023';
  END IF;
  -- Removals first, so that an undo can take out one spelling and put back another.
  FOR k, v IN SELECT e.key, e.value FROM jsonb_each(patch) e ORDER BY e.value <> 'null' LOOP
    name := trim(k);
    IF length(name) NOT BETWEEN 1 AND 50 THEN
      RAISE EXCEPTION 'a field''s name has 1 to 50 characters' USING ERRCODE = '22023';
    END IF;
    r := r - COALESCE((SELECT array_agg(x) FROM jsonb_object_keys(r) x WHERE lower(x) = lower(name)), '{}');
    CONTINUE WHEN v = 'null';
    IF jsonb_typeof(v) = 'number' THEN
      IF abs(CAST(v AS numeric)) >= 1e15 THEN
        RAISE EXCEPTION 'the number in "%" is too large', name USING ERRCODE = '22023';
      END IF;
    ELSIF jsonb_typeof(v) <> 'string' OR v #>> '{}' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      OR NOT pg_input_is_valid(v #>> '{}', 'date') THEN
      RAISE EXCEPTION 'field "%" must be a number, a date as YYYY-MM-DD, or null to remove it', name USING ERRCODE = '22023';
    END IF;
    r := r || jsonb_build_object(name, v);
  END LOOP;
  IF (SELECT count(*) FROM jsonb_object_keys(r)) > 20 THEN
    RAISE EXCEPTION 'a task has at most 20 fields' USING ERRCODE = '22023';
  END IF;
  RETURN r;
END
$$;

-- As in 0014, with the fields.
CREATE OR REPLACE FUNCTION issue_json(i issues) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', i.id, 'projectId', i.project_id, 'key', i.key, 'type', i.type,
    'summary', i.summary, 'description', i.description, 'status', i.status,
    'priority', i.priority, 'assigneeId', i.assignee_id, 'reporterId', i.reporter_id,
    'trackId', i.track_id, 'milestoneId', i.milestone_id, 'needsWhere', i.needs_where,
    'needsStep', i.needs_step, 'needsChoices', i.needs_choices, 'answered', i.answered,
    'doneWhen', i.done_when, 'resolution', i.resolution, 'supersededBy', i.superseded_by,
    'labels', to_jsonb(i.labels), 'fields', i.fields, 'rank', i.rank, 'aliases', to_jsonb(i.aliases),
    'createdAt', iso(i.created_at), 'updatedAt', iso(i.updated_at))
    || CASE WHEN i.external IS NULL THEN '{}' ELSE jsonb_build_object('external', jsonb_build_object(
      'source', i.external->'source', 'key', i.external->'key', 'url', i.external->'url',
      'attachments', COALESCE(i.external->'attachments', '0'))) END
$$;

DROP TRIGGER record_change ON issues;
CREATE TRIGGER record_change AFTER INSERT OR UPDATE OR DELETE ON issues FOR EACH ROW EXECUTE FUNCTION record_change(
  'task', 'project_id=project', 'key=key', 'type=type', 'summary=title', 'description=description',
  'status=status', 'needs_where=needsWhere', 'needs_step=needsStep', 'priority=priority', 'assignee_id=assignee',
  'track_id=track', 'milestone_id=milestone', 'done_when=doneWhen', 'resolution=resolution',
  'superseded_by=supersededBy', 'labels=labels', 'fields=fields');
