-- One chat, many connections. Codex may connect again between two prompts of
-- the same chat, but names the chat in each tool call. The chat's session is
-- found by that id, so it keeps its claims, log and summary.
--
-- Same Data API rules as 0001: CAST(x AS t), no colon before a word.
ALTER TABLE sessions ADD COLUMN conversation uuid;
CREATE INDEX sessions_conversation ON sessions (workspace_id, member_id, conversation) WHERE conversation IS NOT NULL;
