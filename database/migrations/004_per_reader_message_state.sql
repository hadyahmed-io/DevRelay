-- Per-reader message state (Migration 004)
-- messages.is_read was one flag shared by everyone, so one person opening a message hid it from all.

CREATE TABLE IF NOT EXISTS message_reads (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  reader_id TEXT NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (message_id, reader_id)
);

-- Carry over what recipients had already read.
INSERT OR IGNORE INTO message_reads (message_id, reader_id, read_at)
SELECT id, recipient_agent_id, COALESCE(read_at, created_at)
FROM messages WHERE is_read = 1 AND recipient_agent_id IS NOT NULL;

INSERT OR IGNORE INTO message_reads (message_id, reader_id, read_at)
SELECT m.id, wm.user_id, COALESCE(m.read_at, m.created_at)
FROM messages m INNER JOIN workspace_members wm ON wm.workspace_id = m.workspace_id
WHERE m.is_read = 1;

CREATE INDEX IF NOT EXISTS idx_message_reads_reader ON message_reads(reader_id);
