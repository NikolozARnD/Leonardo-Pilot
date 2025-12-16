-- Add the missing netbox_object_type column to the ports table while keeping existing data.
ALTER TABLE IF EXISTS ports ADD COLUMN IF NOT EXISTS netbox_object_type VARCHAR;
