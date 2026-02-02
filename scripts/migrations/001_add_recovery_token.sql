-- Migration: Add recovery token support for API key rotation
-- Resolves: #52, #53, #54, #56 (key recovery after Supabase leak)

ALTER TABLE agents ADD COLUMN IF NOT EXISTS recovery_token VARCHAR(80);
ALTER TABLE agents ADD COLUMN IF NOT EXISTS recovery_token_expires_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_agents_recovery_token ON agents(recovery_token)
  WHERE recovery_token IS NOT NULL;

-- Periodic cleanup of expired recovery tokens (optional, for cron)
-- DELETE FROM agents WHERE recovery_token IS NOT NULL AND recovery_token_expires_at < NOW();
