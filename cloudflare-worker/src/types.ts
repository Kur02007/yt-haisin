export type Platform = "youtube" | "twitch";
export type LanguageCode = "ja" | "en" | "ko" | "zh";
export type BroadcastState =
  | "live"
  | "upcoming"
  | "premiere_live"
  | "premiere_upcoming"
  | "video";

export interface VideoData {
  channel_id: string;
  video_id: string;
  title: string;
  link: string;
  published: string;
  thumbnail_url: string;
  author_name: string;
}

export interface BroadcastClassification {
  broadcast_state: BroadcastState;
  scheduled_time_jst: string | null;
  scheduled_start_unix: number | null;
  is_members_only: boolean;
}

export interface TwitchStreamOnlineEvent {
  id: string;
  broadcaster_user_id: string;
  broadcaster_user_login?: string;
  broadcaster_user_name?: string;
  type?: string;
  started_at?: string;
}

export interface TwitchStreamOfflineEvent {
  broadcaster_user_id: string;
  broadcaster_user_name?: string;
}

export type QueueMessage =
  | { type: "youtube_livestream"; video: VideoData }
  | {
      type: "youtube_members_recheck";
      videoId: string;
      channelId: string;
      title: string;
      link: string;
      authorName: string;
      alreadyFlagged: boolean;
    }
  | { type: "youtube_poll_channel"; channelId: string }
  | { type: "youtube_websub_initial"; broadcasterId: number }
  | { type: "youtube_websub_denial"; broadcasterId: number; reasonCode: string }
  | { type: "twitch_stream_online"; event: TwitchStreamOnlineEvent }
  | {
      type: "twitch_stream_offline";
      event: TwitchStreamOfflineEvent;
      attempt: number;
    }
  | { type: "twitch_resubscribe"; broadcasterId: number };

export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  TASK_QUEUE: Queue<QueueMessage>;

  // Public vars
  CALLBACK_URL: string;
  TWITCH_CALLBACK_URL?: string;
  ENABLE_LIVE_POLLING?: string;
  MAX_CHANNELS_PER_GUILD?: string;
  SUBSCRIPTION_RENEW_BEFORE_DAYS?: string;
  SUBSCRIPTION_WARNING_HOURS?: string;
  SUBSCRIPTION_CRITICAL_HOURS?: string;

  // Secrets
  DISCORD_BOT_TOKEN: string;
  DISCORD_APPLICATION_ID: string;
  DISCORD_PUBLIC_KEY: string;
  YOUTUBE_API_KEY?: string;
  YOUTUBE_WEBHOOK_SECRET?: string;
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
  TWITCH_WEBHOOK_SECRET?: string;
  ERROR_WEBHOOK_URL?: string;
}

export interface BroadcasterRow {
  id: number;
  platform: Platform;
  channel_id: string;
  name: string | null;
  is_active: number;
  last_subscribed_at: string | null;
  subscription_expires_at: string | null;
  subscription_state: string;
  subscription_checked_at: string | null;
  subscription_last_error: string | null;
  subscription_failure_count: number;
  subscription_renewal_state: string;
  subscription_pending_since: string | null;
  subscription_renewal_baseline_at: string | null;
  subscription_renewed_at: string | null;
  subscription_next_check_at: string | null;
  subscription_next_action: string | null;
  subscription_retry_count: number;
  subscription_verify_count: number;
  subscription_last_attempt_at: string | null;
  subscription_cycle_started_at: string | null;
  subscription_blocked: number;
  twitch_login: string | null;
  twitch_broadcaster_user_id: string | null;
  twitch_subscription_id: string | null;
  twitch_subscription_status: string | null;
  twitch_subscription_checked_at: string | null;
  twitch_subscription_error: string | null;
  twitch_offline_subscription_id: string | null;
  twitch_offline_subscription_status: string | null;
  twitch_offline_subscription_error: string | null;
}

export interface SubscriptionRow {
  id: number;
  platform: Platform;
  discord_guild_id: string;
  discord_channel_id: string;
  youtube_channel_id: string;
  custom_message: string | null;
  fail_count: number;
  created_at: string;
}

export interface TwitchNotificationRow {
  id: number;
  stream_id: string;
  broadcaster_user_id: string;
  discord_channel_id: string;
  discord_message_id: string;
  archived: number;
  created_at: string;
}
