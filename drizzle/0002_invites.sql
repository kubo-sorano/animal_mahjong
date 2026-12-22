CREATE TABLE IF NOT EXISTS dojo_invites (
  id TEXT PRIMARY KEY NOT NULL,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL,
  room TEXT NOT NULL,
  sender_hash TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  UNIQUE(sender,recipient,room)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS dojo_invites_recipient ON dojo_invites(recipient,expires);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS dojo_invites_expires ON dojo_invites(expires);
