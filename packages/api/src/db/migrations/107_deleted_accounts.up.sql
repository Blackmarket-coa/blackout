-- Accounts that were deleted, kept until every access token issued to them
-- has expired, so the API can refuse those tokens
-- (docs/security/deleted-account-tokens-2026-11-29.md).
--
-- An access token is a signed JWT, valid until it expires whatever happens to
-- the account. The rows that revoke tokens (revoked_sessions) reference the
-- account and are deleted with it, so after an account deletion, and for good
-- after the next restart, nothing refused the tokens its other devices held.
--
-- A row holds the account's id and two times, nothing else, and is pruned
-- after `expires_at` (the longest an access token can live). No foreign key:
-- the account is gone by the time the row matters. TEXT id to match the
-- string-keyed write-through store.
CREATE TABLE deleted_accounts (
  user_id TEXT PRIMARY KEY,
  deleted_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_deleted_accounts_expiry ON deleted_accounts (expires_at);
