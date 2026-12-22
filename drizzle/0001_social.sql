CREATE TABLE IF NOT EXISTS dojo_profiles (
  code TEXT PRIMARY KEY NOT NULL,
  secret_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT 'name',
  stats TEXT NOT NULL DEFAULT '{}',
  updated INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dojo_friends (
  a TEXT NOT NULL,
  b TEXT NOT NULL,
  sender TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY(a,b)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS dojo_friends_b ON dojo_friends(b);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS dojo_emotes (
  id TEXT PRIMARY KEY NOT NULL,
  room TEXT NOT NULL,
  seat INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS dojo_emotes_room_at ON dojo_emotes(room,at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS dojo_emotes_at ON dojo_emotes(at);
