-- Trash (Pengaturan > Trash): salinan utuh baris yang dihapus, supaya bisa dipulihkan selama 30 hari.
-- data = to_jsonb(baris asli); extra = tautan yang ikut berubah saat dihapus (mis. id riwayat peminjaman yang namanya
-- disalin). batch = id kelompok untuk hapus massal / batal impor, supaya bisa dipulihkan sekaligus.
CREATE TABLE trash (
  id bigserial PRIMARY KEY,
  kind text NOT NULL,
  category text NOT NULL DEFAULT '',
  record_id integer NOT NULL,
  label text NOT NULL,
  data jsonb NOT NULL,
  extra jsonb NOT NULL DEFAULT '{}',
  batch text,
  batch_label text NOT NULL DEFAULT '',
  deleted_at timestamptz NOT NULL DEFAULT now(),
  deleted_by text NOT NULL DEFAULT '',
  restored_at timestamptz,
  restored_by text NOT NULL DEFAULT ''
);
CREATE INDEX trash_deleted_at_idx ON trash (deleted_at DESC);
CREATE INDEX trash_batch_idx ON trash (batch) WHERE batch IS NOT NULL;
