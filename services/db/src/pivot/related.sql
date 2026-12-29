WITH seeds AS (
  SELECT id, key, project_id FROM issues
  WHERE key IN (SELECT jsonb_array_elements_text(CAST(:keys AS jsonb)))
), runs AS (
  SELECT issue_id, repo, CASE WHEN kind = 'run' THEN target ELSE CAST(run_id AS text) END AS run
  FROM builds WHERE kind = 'run' OR run_id IS NOT NULL
), evidence AS (
  SELECT s.id, b.issue_id AS other, 'pr' AS reason, a.url AS evidence
  FROM seeds s JOIN issue_refs a ON a.issue_id = s.id
    JOIN issue_refs b ON pr_ref(a.url) = pr_ref(b.url)
  WHERE a.kind = 'pr' AND b.kind = 'pr'
  UNION ALL
  SELECT s.id, b.issue_id, 'run', 'https://github.com/' || a.repo || '/actions/runs/' || a.run
  FROM seeds s JOIN runs a ON a.issue_id = s.id JOIN runs b USING (repo, run)
  UNION ALL
  SELECT s.id, l.to_id, 'blocks', NULL FROM seeds s JOIN issue_links l ON l.from_id = s.id WHERE l.kind = 'blocks'
  UNION ALL
  SELECT s.id, l.from_id, 'blockedBy', NULL FROM seeds s JOIN issue_links l ON l.to_id = s.id WHERE l.kind = 'blocks'
  UNION ALL
  SELECT s.id, l.to_id, 'next', NULL FROM seeds s JOIN issue_links l ON l.from_id = s.id WHERE l.kind = 'fast_follow'
  UNION ALL
  SELECT s.id, l.from_id, 'after', NULL FROM seeds s JOIN issue_links l ON l.to_id = s.id WHERE l.kind = 'fast_follow'
), pairs AS (
  SELECT s.key AS src, i.id, i.key, jsonb_agg(DISTINCT jsonb_build_object('reason', e.reason, 'link', e.evidence)) AS evidence
  FROM seeds s JOIN evidence e ON e.id = s.id
    JOIN issues i ON i.id = e.other AND i.project_id = s.project_id
  WHERE i.id <> s.id AND i.status NOT IN ('done','dropped')
  GROUP BY s.key, i.id
), ranked AS (
  SELECT *, row_number() OVER (PARTITION BY src ORDER BY jsonb_array_length(evidence) DESC, key) AS pos FROM pairs
), matches AS (
  SELECT r.src, jsonb_agg(jsonb_build_object(
    'key', i.key, 'summary', i.summary, 'status', i.status, 'evidence', r.evidence,
    'claim', (SELECT jsonb_build_object('agent', h.agent, 'branch', h.branch, 'device', h.device)
      FROM sessions h WHERE h.id = i.claimed_by AND h.ended_at IS NULL AND i.status = 'doing'
      AND GREATEST(i.claimed_at, (SELECT max(c.at) FROM changes c WHERE c.workspace_id = i.workspace_id
          AND c.issue_id = i.id AND c.session_id = h.id)) > now() - CAST(:quiet AS interval))
  ) ORDER BY r.pos) AS items
  FROM ranked r JOIN issues i ON i.id = r.id WHERE r.pos <= 3 GROUP BY r.src
)
SELECT CAST(COALESCE(jsonb_object_agg(src, items), '{}') AS text) FROM matches
