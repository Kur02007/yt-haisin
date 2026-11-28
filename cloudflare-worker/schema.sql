-- Cloudflare D1 (SQLite) スキーマ
-- 注意: Discord の Snowflake ID は 64bit 整数のため、JavaScript での精度落ちを防ぐ目的で TEXT として保存します。

CREATE TABLE IF NOT EXISTS broadcasters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL DEFAULT 'youtube' CHECK (platform IN ('youtube', 'twitch')),
  channel_id TEXT NOT NULL,
  name TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_subscribed_at TEXT,
  subscription_expires_at TEXT,
  subscription_state TEXT NOT NULL DEFAULT 'unknown',
  subscription_checked_at TEXT,
  subscription_last_error TEXT,
  subscription_failure_count INTEGER NOT NULL DEFAULT 0,
  subscription_renewal_state TEXT NOT NULL DEFAULT 'idle',
  subscription_pending_since TEXT,
  subscription_renewal_baseline_at TEXT,
  subscription_renewed_at TEXT,
  subscription_next_check_at TEXT,
  subscription_next_action TEXT,
  subscription_retry_count INTEGER NOT NULL DEFAULT 0,
  subscription_verify_count INTEGER NOT NULL DEFAULT 0,
  subscription_last_attempt_at TEXT,
  subscription_cycle_started_at TEXT,
  subscription_blocked INTEGER NOT NULL DEFAULT 0,
  twitch_login TEXT,
  twitch_broadcaster_user_id TEXT,
  twitch_subscription_id TEXT,
  twitch_subscription_status TEXT,
  twitch_subscription_checked_at TEXT,
  twitch_subscription_error TEXT,
  twitch_offline_subscription_id TEXT,
  twitch_offline_subscription_status TEXT,
  twitch_offline_subscription_error TEXT,
  UNIQUE (platform, channel_id)
);

CREATE INDEX IF NOT EXISTS idx_broadcasters_platform_channel ON broadcasters (platform, channel_id);
CREATE INDEX IF NOT EXISTS idx_broadcasters_next_check ON broadcasters (platform, is_active, subscription_next_check_at);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL DEFAULT 'youtube' CHECK (platform IN ('youtube', 'twitch')),
  discord_guild_id TEXT NOT NULL,
  discord_channel_id TEXT NOT NULL,
  youtube_channel_id TEXT NOT NULL,
  custom_message TEXT,
  fail_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (platform, youtube_channel_id) REFERENCES broadcasters (platform, channel_id)
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_lookup ON subscriptions (platform, youtube_channel_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_guild ON subscriptions (discord_guild_id, platform);

CREATE TABLE IF NOT EXISTS live_streams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id TEXT NOT NULL UNIQUE,
  title TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_live_streams_created_at ON live_streams (created_at);

CREATE TABLE IF NOT EXISTS twitch_eventsub_messages (
  message_id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_twitch_msg_received_at ON twitch_eventsub_messages (received_at);

CREATE TABLE IF NOT EXISTS twitch_stream_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  stream_id TEXT NOT NULL,
  broadcaster_user_id TEXT NOT NULL,
  discord_channel_id TEXT NOT NULL,
  discord_message_id TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_twitch_notif_lookup ON twitch_stream_notifications (broadcaster_user_id, archived);

CREATE TABLE IF NOT EXISTS guild_settings (
  discord_guild_id TEXT PRIMARY KEY,
  language TEXT NOT NULL DEFAULT 'ja',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
