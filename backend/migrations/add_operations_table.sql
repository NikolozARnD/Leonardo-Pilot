-- Migration: Add operations table for Phase 2 OT Collaboration
-- Description: Create table to store discrete operations for Operational Transform
-- Date: 2026-01-30

-- Create operations table for storing discrete editing operations
CREATE TABLE IF NOT EXISTS operations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id VARCHAR(255) NOT NULL,

    -- Operation metadata
    op_type VARCHAR(50) NOT NULL,      -- "device.move", "device.add", "connection.add", etc.
    target_id VARCHAR(255) NOT NULL,   -- deviceId, connectionId, etc.
    canvas VARCHAR(50),                -- "master", "video", "audio", etc. (NULL = master)

    -- Operation payload (flexible JSON)
    payload JSONB NOT NULL,

    -- Ordering and deduplication
    client_seq INTEGER NOT NULL,       -- Client-side sequence number for deduplication
    server_seq SERIAL,                 -- Global ordering via auto-increment
    base_version INTEGER NOT NULL,     -- Project version when operation was created
    timestamp TIMESTAMPTZ DEFAULT NOW(),

    -- Unique constraint to prevent duplicate operations from same client
    CONSTRAINT uq_operations_client_seq UNIQUE(project_id, user_id, client_seq)
);

-- Create indexes for efficient querying
-- Primary query pattern: get operations for a project since a version
CREATE INDEX IF NOT EXISTS idx_operations_project_seq ON operations(project_id, server_seq);

-- Secondary pattern: get operations by timestamp for debugging/auditing
CREATE INDEX IF NOT EXISTS idx_operations_project_time ON operations(project_id, timestamp);

-- Index for querying by base_version (used in OT transformation)
CREATE INDEX IF NOT EXISTS idx_operations_project_version ON operations(project_id, base_version);

-- Add comments for documentation
COMMENT ON TABLE operations IS 'Stores discrete editing operations for Operational Transform (OT) collaboration';
COMMENT ON COLUMN operations.op_type IS 'Operation type: device.move, device.add, device.delete, connection.add, etc.';
COMMENT ON COLUMN operations.target_id IS 'ID of the entity being operated on (deviceId, connectionId, etc.)';
COMMENT ON COLUMN operations.canvas IS 'Canvas context for multi-canvas state (master, video, audio, etc.)';
COMMENT ON COLUMN operations.payload IS 'Operation-specific data (positions, properties, etc.)';
COMMENT ON COLUMN operations.client_seq IS 'Client-side sequence number for deduplication and ordering';
COMMENT ON COLUMN operations.server_seq IS 'Server-assigned global sequence number for total ordering';
COMMENT ON COLUMN operations.base_version IS 'Project version when the client generated this operation';
