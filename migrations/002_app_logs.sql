-- Log aplikasi (Pengaturan > Log): error, peringatan, dan kejadian penting (backup, restore, impor, login, update).
CREATE TABLE app_logs (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  level text NOT NULL CHECK (level IN ('info', 'warning', 'error')),
  source text NOT NULL,
  message text NOT NULL,
  detail text NOT NULL DEFAULT '',
  actor text NOT NULL DEFAULT '',
  ip text NOT NULL DEFAULT ''
);
CREATE INDEX app_logs_at_idx ON app_logs (at DESC);
CREATE INDEX app_logs_level_at_idx ON app_logs (level, at DESC);
