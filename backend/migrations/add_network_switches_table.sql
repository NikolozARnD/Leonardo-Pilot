-- Migration: Add network_switches table for SoT-DB
-- Description: Create table to track network switch designations for the Network Configurator Tool
-- Date: 2026-01-26

-- Create network_switches table for storing device designations as network switches
CREATE TABLE IF NOT EXISTS network_switches (
    id SERIAL PRIMARY KEY,
    device_id VARCHAR(255) NOT NULL,
    project_id VARCHAR(255) NOT NULL DEFAULT 'default',

    -- Network configuration
    management_ip VARCHAR(45),
    gateway VARCHAR(45),
    subnet VARCHAR(45),
    hostname VARCHAR(255),
    loopback_ip VARCHAR(45),

    -- Status tracking
    status VARCHAR(50) DEFAULT 'pending',  -- pending, configured, error
    vlan_count INTEGER DEFAULT 0,
    ports_configured INTEGER DEFAULT 0,
    total_ports INTEGER DEFAULT 0,

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

    -- Ensure unique device per project
    UNIQUE(device_id, project_id)
);

-- Create indexes for common queries
CREATE INDEX IF NOT EXISTS idx_network_switches_project ON network_switches(project_id);
CREATE INDEX IF NOT EXISTS idx_network_switches_device ON network_switches(device_id);
CREATE INDEX IF NOT EXISTS idx_network_switches_status ON network_switches(status);

-- Add comment to table
COMMENT ON TABLE network_switches IS 'Stores device designations as network switches for the Network Configurator Tool';
COMMENT ON COLUMN network_switches.device_id IS 'Reference to the device being designated as a network switch';
COMMENT ON COLUMN network_switches.project_id IS 'Project identifier for multi-project support';
COMMENT ON COLUMN network_switches.management_ip IS 'Management IP address of the switch';
COMMENT ON COLUMN network_switches.status IS 'Configuration status: pending, configured, or error';
