-- Ley 1581: deleting remembered data removes the registered contact,
-- so no new one-time code can be sent for that holder.
-- consents keeps the row with deleted_at for issued invoice snapshots.
GRANT DELETE ON remembered_buyers TO invoicing_app;
