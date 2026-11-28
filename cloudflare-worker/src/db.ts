import { DEFAULT_LANGUAGE, normalizeLanguage } from "./i18n";
import {
  BroadcasterRow,
  LanguageCode,
  Platform,
  SubscriptionRow,
  TwitchNotificationRow,
} from "./types";

export const UNKNOWN_NAME = "Unknown";

export function utcIsoNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export async function getBroadcaster(
  db: D1Database,
  platform: Platform,
  channelId: string
): Promise<BroadcasterRow | null> {
  return db
    .prepare("SELECT * FROM broadcasters WHERE platform = ? AND channel_id = ?")
    .bind(platform, channelId)
    .first<BroadcasterRow>();
}

export async function getBroadcasterById(
  db: D1Database,
  id: number
): Promise<BroadcasterRow | null> {
  return db.prepare("SELECT * FROM broadcasters WHERE id = ?").bind(id).first<BroadcasterRow>();
}

export async function updateBroadcasterName(
  db: D1Database,
  platform: Platform,
  channelId: string,
  name: string | null | undefined
): Promise<void> {
  const trimmed = (name ?? "").trim();
  if (!trimmed || trimmed === UNKNOWN_NAME) return;
  await db
    .prepare(
      "UPDATE broadcasters SET name = ? WHERE platform = ? AND channel_id = ? AND (name IS NULL OR name != ?)"
    )
    .bind(trimmed, platform, channelId, trimmed)
    .run();
}

export async function isLiveStreamKnown(db: D1Database, videoId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM live_streams WHERE video_id = ?")
    .bind(videoId)
    .first();
  return row !== null;
}

export async function recordLiveStream(
  db: D1Database,
  videoId: string,
  title: string
): Promise<boolean> {
  const now = utcIsoNow();
  const res = await db
    .prepare(
      "INSERT OR IGNORE INTO live_streams (video_id, title, published_at, created_at) VALUES (?, ?, ?, ?)"
    )
    .bind(videoId, title, now, now)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function getSubscriptionsForChannel(
  db: D1Database,
  platform: Platform,
  channelId: string
): Promise<SubscriptionRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM subscriptions WHERE platform = ? AND youtube_channel_id = ?")
    .bind(platform, channelId)
    .all<SubscriptionRow>();
  return results;
}

export async function resetSubscriptionFailCount(
  db: D1Database,
  subId: number
): Promise<void> {
  await db
    .prepare("UPDATE subscriptions SET fail_count = 0 WHERE id = ? AND fail_count != 0")
    .bind(subId)
    .run();
}

export async function incrementOrRemoveSubscription(
  db: D1Database,
  sub: SubscriptionRow,
  maxFailures = 2
): Promise<boolean> {
  const nextCount = (sub.fail_count ?? 0) + 1;
  if (nextCount < maxFailures) {
    await db
      .prepare("UPDATE subscriptions SET fail_count = ? WHERE id = ?")
      .bind(nextCount, sub.id)
      .run();
    return false;
  }
  await db.prepare("DELETE FROM subscriptions WHERE id = ?").bind(sub.id).run();
  return true;
}

export async function getGuildLanguage(
  db: D1Database,
  guildId: string | null | undefined
): Promise<LanguageCode> {
  if (!guildId) return DEFAULT_LANGUAGE;
  const row = await db
    .prepare("SELECT language FROM guild_settings WHERE discord_guild_id = ?")
    .bind(guildId)
    .first<{ language: string }>();
  return normalizeLanguage(row?.language);
}

export async function getGuildLanguages(
  db: D1Database,
  guildIds: string[]
): Promise<Record<string, LanguageCode>> {
  const unique = Array.from(new Set(guildIds.filter(Boolean)));
  if (unique.length === 0) return {};
  const placeholders = unique.map(() => "?").join(",");
  const { results } = await db
    .prepare(
      `SELECT discord_guild_id, language FROM guild_settings WHERE discord_guild_id IN (${placeholders})`
    )
    .bind(...unique)
    .all<{ discord_guild_id: string; language: string }>();
  const map: Record<string, LanguageCode> = {};
  for (const row of results) {
    map[row.discord_guild_id] = normalizeLanguage(row.language);
  }
  return map;
}

export async function setGuildLanguage(
  db: D1Database,
  guildId: string,
  language: string
): Promise<LanguageCode> {
  const normalized = normalizeLanguage(language);
  const now = utcIsoNow();
  await db
    .prepare(
      `INSERT INTO guild_settings (discord_guild_id, language, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(discord_guild_id) DO UPDATE SET language = excluded.language, updated_at = excluded.updated_at`
    )
    .bind(guildId, normalized, now)
    .run();
  return normalized;
}

export async function countGuildChannels(db: D1Database, guildId: string): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS cnt FROM subscriptions WHERE discord_guild_id = ?")
    .bind(guildId)
    .first<{ cnt: number }>();
  return row?.cnt ?? 0;
}

export async function getGuildSubscription(
  db: D1Database,
  platform: Platform,
  channelId: string,
  guildId: string
): Promise<SubscriptionRow | null> {
  return db
    .prepare(
      "SELECT * FROM subscriptions WHERE platform = ? AND youtube_channel_id = ? AND discord_guild_id = ?"
    )
    .bind(platform, channelId, guildId)
    .first<SubscriptionRow>();
}

export async function listGuildRegistrations(
  db: D1Database,
  guildId: string,
  platform: Platform
): Promise<Array<{ channelId: string; label: string }>> {
  const { results } = await db
    .prepare(
      `SELECT s.youtube_channel_id AS channel_id, b.name AS name, b.twitch_login AS twitch_login
       FROM subscriptions s
       LEFT JOIN broadcasters b ON b.platform = s.platform AND b.channel_id = s.youtube_channel_id
       WHERE s.discord_guild_id = ? AND s.platform = ?
       ORDER BY s.id`
    )
    .bind(guildId, platform)
    .all<{ channel_id: string; name: string | null; twitch_login: string | null }>();

  const rows = results.map((r) => {
    const displayName =
      r.name && r.name !== UNKNOWN_NAME
        ? r.name
        : platform === "twitch" && r.twitch_login
          ? r.twitch_login
          : r.channel_id;
    return { channelId: r.channel_id, name: displayName };
  });

  const counts = new Map<string, number>();
  for (const r of rows) {
    counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
  }
  return rows.map((r) => ({
    channelId: r.channelId,
    label:
      (counts.get(r.name) ?? 0) > 1 && r.name !== r.channelId
        ? `${r.name} (${r.channelId})`
        : r.name,
  }));
}

export async function claimTwitchMessage(
  db: D1Database,
  messageId: string
): Promise<boolean> {
  const res = await db
    .prepare(
      "INSERT OR IGNORE INTO twitch_eventsub_messages (message_id, received_at) VALUES (?, ?)"
    )
    .bind(messageId.slice(0, 128), utcIsoNow())
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function releaseTwitchMessage(
  db: D1Database,
  messageId: string
): Promise<void> {
  await db
    .prepare("DELETE FROM twitch_eventsub_messages WHERE message_id = ?")
    .bind(messageId.slice(0, 128))
    .run();
}

export async function saveTwitchNotification(
  db: D1Database,
  streamId: string,
  broadcasterUserId: string,
  discordChannelId: string,
  discordMessageId: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO twitch_stream_notifications
       (stream_id, broadcaster_user_id, discord_channel_id, discord_message_id, archived, created_at)
       VALUES (?, ?, ?, ?, 0, ?)`
    )
    .bind(streamId, broadcasterUserId, discordChannelId, discordMessageId, utcIsoNow())
    .run();
}

export async function getPendingTwitchNotifications(
  db: D1Database,
  broadcasterUserId: string
): Promise<TwitchNotificationRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM twitch_stream_notifications
       WHERE broadcaster_user_id = ? AND archived = 0
       ORDER BY id DESC`
    )
    .bind(broadcasterUserId)
    .all<TwitchNotificationRow>();
  return results;
}

export async function markTwitchNotificationsArchived(
  db: D1Database,
  ids: number[]
): Promise<void> {
  if (ids.length === 0) return;
  const placeholders = ids.map(() => "?").join(",");
  await db
    .prepare(`UPDATE twitch_stream_notifications SET archived = 1 WHERE id IN (${placeholders})`)
    .bind(...ids)
    .run();
}

export async function cleanupOldRecords(db: D1Database): Promise<void> {
  const cutoff30d = new Date(Date.now() - 30 * 86400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const cutoff1d = new Date(Date.now() - 86400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  await db.batch([
    db.prepare("DELETE FROM live_streams WHERE created_at < ?").bind(cutoff30d),
    db.prepare("DELETE FROM twitch_stream_notifications WHERE created_at < ?").bind(cutoff30d),
    db.prepare("DELETE FROM twitch_eventsub_messages WHERE received_at < ?").bind(cutoff1d),
  ]);
}
