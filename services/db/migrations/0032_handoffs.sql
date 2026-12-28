-- Only saved relationships belong on Today. A shared run alone is a hint.
CREATE FUNCTION task_handoffs(task_id uuid, project uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
  WITH links AS (
    SELECT l.to_id AS other, 'next' AS kind FROM issue_links l
      WHERE l.kind = 'fast_follow' AND l.from_id = task_id
    UNION ALL
    SELECT l.from_id, 'after' FROM issue_links l
      WHERE l.kind = 'fast_follow' AND l.to_id = task_id
    UNION
    SELECT b.issue_id, 'sharedPr' FROM issue_refs a JOIN issue_refs b ON pr_ref(a.url) = pr_ref(b.url)
      WHERE a.issue_id = task_id AND b.issue_id <> task_id AND a.kind = 'pr' AND b.kind = 'pr'
        AND a.fixes IS NOT FALSE AND b.fixes IS NOT FALSE
  )
  SELECT COALESCE(jsonb_agg(x.v ORDER BY x.kind, x.key), '[]') FROM (
    SELECT l.kind, i.key, jsonb_build_object('kind', l.kind, 'id', i.id, 'key', i.key,
      'summary', i.summary, 'status', i.status) AS v
    FROM links l JOIN issues i ON i.id = l.other
    WHERE i.project_id = project AND i.status <> 'dropped'
    ORDER BY l.kind, i.key LIMIT 3
  ) x
$$;
