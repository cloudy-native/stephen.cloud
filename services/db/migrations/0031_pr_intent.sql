-- NULL preserves existing behavior, including restored links from older snapshots.
ALTER TABLE issue_refs ADD COLUMN fixes boolean;

CREATE OR REPLACE FUNCTION ref_json(r issue_refs) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', r.id, 'issueId', r.issue_id, 'kind', r.kind, 'url', r.url,
    'title', r.title, 'fixes', r.fixes IS NOT FALSE, 'sessionId', r.session_id, 'createdAt', iso(r.created_at))
    || COALESCE((SELECT jsonb_build_object('pr', x) FROM pr_json(r.workspace_id, r.url) x WHERE x IS NOT NULL), '{}')
$$;

-- prs keeps its shape, addresses alone; prStatus says how the known ones stand.
CREATE OR REPLACE FUNCTION doing_json(i issues) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('key', i.key, 'summary', i.summary, 'lastActivity', iso(i.updated_at),
    'quietDays', CAST(floor(extract(epoch FROM now() - i.updated_at) / 86400) AS integer),
    'next', (SELECT left(split_part(c.body, '**Next** ', 2), 500) FROM comments c
      WHERE c.issue_id = i.id AND c.kind = 'log' AND c.body LIKE '%**Next** %'
      ORDER BY c.created_at DESC LIMIT 1),
    'prs', (SELECT COALESCE(jsonb_agg(r.url ORDER BY r.created_at), '[]') FROM issue_refs r
      WHERE r.issue_id = i.id AND r.fixes IS NOT FALSE AND r.kind = 'pr'))
    || COALESCE((SELECT jsonb_build_object('prStatus', jsonb_agg(jsonb_build_object('url', r.url)
        || pr_json(r.workspace_id, r.url) ORDER BY r.created_at))
      FROM issue_refs r WHERE r.issue_id = i.id AND r.fixes IS NOT FALSE AND pr_json(r.workspace_id, r.url) IS NOT NULL
      HAVING count(*) > 0), '{}')
$$;
