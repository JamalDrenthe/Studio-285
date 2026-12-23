-- Apply only to the existing STUDIO_MIX_BUDGET D1 binding after explicit
-- deployment approval. This table is unrelated to the existing mix usage ledger.
CREATE TABLE IF NOT EXISTS studio_member_backup_objects (
  owner_key TEXT NOT NULL CHECK(length(owner_key)=64),
  object_id TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=16777216),
  PRIMARY KEY(owner_key,object_id)
);
