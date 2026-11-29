import {
  getBroadcaster,
  getBroadcasterById,
  getGuildLanguages,
  getPendingTwitchNotifications,
  getSubscriptionsForChannel,
  incrementOrRemoveSubscription,
  isLiveStreamKnown,
  markTwitchNotificationsArchived,
  recordLiveStream,
  resetSubscriptionFailCount,
  saveTwitchNotification,
  updateBroadcasterName,
} from "./db";
import {
  buildArchiveEmbed,
  editMessageEmbed,
  notifyErrorWebhook,
  sendFollowupMembersOnlyMessage,
  sendStreamNotification,
} from "./discord";
import { DEFAULT_LANGUAGE, t } from "./i18n";
import {
  ensureTwitchSubscriptions,
  getArchiveVideo,
  getChannelInfo,
} from "./twitch";
import {
  BroadcastClassification,
  Env,
  QueueMessage,
  TwitchStreamOfflineEvent,
  TwitchStreamOnlineEvent,
  VideoData,
} from "./types";
import {
  classifyBroadcast,
  fetchVideoDetails,
  getBestThumbnail,
  getCurrentLiveVideoId,
  renewYoutubeSubscription,
} from "./youtube";

const ARCHIVE_RETRY_DELAYS = [120, 600, 1800];
const LIVE_CLASSIFICATION: BroadcastClassification = {
  broadcast_state: "live",
  scheduled_time_jst: null,
  scheduled_start_unix: null,
  is_members_only: false,
};

async function processYoutubeLivestream(env: Env, video: VideoData): Promise<void> {
  const broadcaster = await getBroadcaster(env.DB, "youtube", video.channel_id);
  if (broadcaster && broadcaster.is_active === 0) return;

  await updateBroadcasterName(env.DB, "youtube", video.channel_id, video.author_name);

  const inserted = await recordLiveStream(env.DB, video.video_id, video.title);
  if (!inserted) {
    console.log(`[youtube] duplicate skipped video=${video.video_id}`);
    return;
  }

  const subs = await getSubscriptionsForChannel(env.DB, "youtube", video.channel_id);
  if (subs.length === 0) return;

  video.thumbnail_url = await getBestThumbnail(video.video_id);
  const classification = await classifyBroadcast(env, video.video_id, video.title);
  const guildLanguages = await getGuildLanguages(
    env.DB,
    subs.map((s) => s.discord_guild_id)
  );

  for (const sub of subs) {
    const lang = guildLanguages[sub.discord_guild_id] ?? DEFAULT_LANGUAGE;
    const { result } = await sendStreamNotification(
      env,
      sub.discord_channel_id,
      video,
      classification,
      sub.custom_message,
      "youtube",
      lang
    );
    console.log(`[youtube] discord send channel=${sub.discord_channel_id} video=${video.video_id} result=${result}`);
    if (result === "ok") {
      await resetSubscriptionFailCount(env.DB, sub.id);
    } else if (result === "channel_missing") {
      await incrementOrRemoveSubscription(env.DB, sub);
    }
  }

  if (classification.broadcast_state === "live") {
    await env.TASK_QUEUE.send(
      {
        type: "youtube_members_recheck",
        videoId: video.video_id,
        channelId: video.channel_id,
        title: video.title,
        link: video.link,
        authorName: video.author_name,
        alreadyFlagged: classification.is_members_only,
      },
      { delaySeconds: 300 }
    );
  }
}

async function processMembersRecheck(
  env: Env,
  msg: Extract<QueueMessage, { type: "youtube_members_recheck" }>
): Promise<void> {
  if (msg.alreadyFlagged) return;
  const details = await fetchVideoDetails(env, msg.videoId);
  if (!details?.statistics || details.statistics.viewCount !== undefined) return;

  const subs = await getSubscriptionsForChannel(env.DB, "youtube", msg.channelId);
  if (subs.length === 0) return;

  const guildLanguages = await getGuildLanguages(
    env.DB,
    subs.map((s) => s.discord_guild_id)
  );
  for (const sub of subs) {
    const lang = guildLanguages[sub.discord_guild_id] ?? DEFAULT_LANGUAGE;
    await sendFollowupMembersOnlyMessage(
      env,
      sub.discord_channel_id,
      { author_name: msg.authorName, link: msg.link },
      lang
    );
  }
}

async function processPollChannel(env: Env, channelId: string): Promise<void> {
  const videoId = await getCurrentLiveVideoId(channelId);
  if (!videoId) return;
  console.log(`[poll] live detected channel=${channelId} video=${videoId}`);
  if (await isLiveStreamKnown(env.DB, videoId)) return;

  const details = await fetchVideoDetails(env, videoId);
  const snippet = details?.snippet;
  if (snippet) {
    if (snippet.channelId !== channelId) return;
    if (snippet.liveBroadcastContent !== "live") return;
  }

  const video: VideoData = {
    channel_id: channelId,
    video_id: videoId,
    title: snippet?.title || "配信",
    link: `https://www.youtube.com/watch?v=${videoId}`,
    published: snippet?.publishedAt || new Date().toISOString(),
    thumbnail_url: await getBestThumbnail(videoId),
    author_name: snippet?.channelTitle || "Unknown",
  };
  await processYoutubeLivestream(env, video);
}

async function processTwitchOnline(
  env: Env,
  event: TwitchStreamOnlineEvent
): Promise<void> {
  const userId = String(event.broadcaster_user_id);
  const broadcaster = await getBroadcaster(env.DB, "twitch", userId);
  if (!broadcaster || broadcaster.is_active === 0) return;

  const streamKey = `twitch:${event.id}`;
  if (await isLiveStreamKnown(env.DB, streamKey)) return;

  let title = "配信";
  try {
    const info = await getChannelInfo(env, userId);
    if (info?.title) title = info.title;
  } catch {
    // use fallback title
  }

  const inserted = await recordLiveStream(env.DB, streamKey, title);
  if (!inserted) return;

  const login = event.broadcaster_user_login || broadcaster.twitch_login || "";
  const displayName = event.broadcaster_user_name || broadcaster.name || login || "Unknown";
  await env.DB.prepare(
    "UPDATE broadcasters SET twitch_login = COALESCE(?, twitch_login), name = ? WHERE id = ?"
  )
    .bind(login || null, displayName, broadcaster.id)
    .run();

  const subs = await getSubscriptionsForChannel(env.DB, "twitch", userId);
  if (subs.length === 0) return;

  const guildLanguages = await getGuildLanguages(
    env.DB,
    subs.map((s) => s.discord_guild_id)
  );
  const ts = Math.floor(Date.now() / 1000);
  const baseData: VideoData = {
    channel_id: userId,
    video_id: streamKey,
    title,
    link: `https://www.twitch.tv/${login}`,
    published: event.started_at || new Date().toISOString(),
    thumbnail_url: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-1280x720.jpg?t=${ts}`,
    author_name: displayName,
  };

  for (const sub of subs) {
    const lang = guildLanguages[sub.discord_guild_id] ?? DEFAULT_LANGUAGE;
    const subData =
      title === "配信" && lang !== DEFAULT_LANGUAGE
        ? { ...baseData, title: t(lang, "kind_live") }
        : baseData;
    const { result, messageId } = await sendStreamNotification(
      env,
      sub.discord_channel_id,
      subData,
      LIVE_CLASSIFICATION,
      sub.custom_message,
      "twitch",
      lang
    );
    console.log(`[twitch] discord send channel=${sub.discord_channel_id} stream=${event.id} result=${result}`);
    if (result === "ok") {
      await resetSubscriptionFailCount(env.DB, sub.id);
      if (messageId) {
        await saveTwitchNotification(
          env.DB,
          String(event.id),
          userId,
          sub.discord_channel_id,
          messageId
        );
      }
    } else if (result === "channel_missing") {
      await incrementOrRemoveSubscription(env.DB, sub);
    }
  }
}

async function processTwitchOffline(
  env: Env,
  event: TwitchStreamOfflineEvent,
  attempt: number
): Promise<void> {
  const userId = String(event.broadcaster_user_id);
  const rows = await getPendingTwitchNotifications(env.DB, userId);
  if (rows.length === 0) return;

  const latestStreamId = rows[0].stream_id;
  const targets = rows.filter((r) => r.stream_id === latestStreamId);

  let video: Record<string, string> | null = null;
  try {
    video = await getArchiveVideo(env, userId, latestStreamId);
  } catch {
    video = null;
  }

  if (!video) {
    if (attempt < ARCHIVE_RETRY_DELAYS.length) {
      await env.TASK_QUEUE.send(
        { type: "twitch_stream_offline", event, attempt: attempt + 1 },
        { delaySeconds: ARCHIVE_RETRY_DELAYS[attempt] }
      );
      return;
    }
    await markTwitchNotificationsArchived(
      env.DB,
      targets.map((tRow) => tRow.id)
    );
    return;
  }

  const streamRow = await env.DB.prepare("SELECT title FROM live_streams WHERE video_id = ?")
    .bind(`twitch:${latestStreamId}`)
    .first<{ title: string | null }>();
  const broadcaster = await getBroadcaster(env.DB, "twitch", userId);
  const authorName = event.broadcaster_user_name || broadcaster?.name || "Unknown";

  const subs = await getSubscriptionsForChannel(env.DB, "twitch", userId);
  const channelToGuild = new Map<string, string>();
  for (const s of subs) {
    channelToGuild.set(s.discord_channel_id, s.discord_guild_id);
  }
  const guildLanguages = await getGuildLanguages(
    env.DB,
    Array.from(channelToGuild.values())
  );

  const doneIds: number[] = [];
  for (const row of targets) {
    const guildId = channelToGuild.get(row.discord_channel_id);
    const lang = (guildId ? guildLanguages[guildId] : undefined) ?? DEFAULT_LANGUAGE;
    const embed = buildArchiveEmbed(video, streamRow?.title ?? null, authorName, lang);
    const res = await editMessageEmbed(
      env,
      row.discord_channel_id,
      row.discord_message_id,
      embed
    );
    if (res === "ok" || res === "channel_missing") {
      doneIds.push(row.id);
    }
  }
  await markTwitchNotificationsArchived(env.DB, doneIds);
}

export async function handleQueueBatch(
  batch: MessageBatch<QueueMessage>,
  env: Env
): Promise<void> {
  for (const message of batch.messages) {
    const body = message.body;
    try {
      switch (body.type) {
        case "youtube_livestream":
          await processYoutubeLivestream(env, body.video);
          break;
        case "youtube_members_recheck":
          await processMembersRecheck(env, body);
          break;
        case "youtube_poll_channel":
          await processPollChannel(env, body.channelId);
          break;
        case "youtube_websub_initial": {
          const b = await getBroadcasterById(env.DB, body.broadcasterId);
          if (b && b.is_active !== 0) await renewYoutubeSubscription(env, b);
          break;
        }
        case "youtube_websub_denial":
          await env.DB.prepare(
            `UPDATE broadcasters
             SET subscription_state = 'denied', subscription_renewal_state = 'blocked',
                 subscription_blocked = 1, subscription_last_error = ?,
                 subscription_failure_count = subscription_failure_count + 1
             WHERE id = ?`
          )
            .bind(body.reasonCode, body.broadcasterId)
            .run();
          break;
        case "twitch_stream_online":
          await processTwitchOnline(env, body.event);
          break;
        case "twitch_stream_offline":
          await processTwitchOffline(env, body.event, body.attempt);
          break;
        case "twitch_resubscribe": {
          const b = await getBroadcasterById(env.DB, body.broadcasterId);
          if (b && b.is_active !== 0) await ensureTwitchSubscriptions(env, b, false);
          break;
        }
      }
      message.ack();
    } catch (err) {
      await notifyErrorWebhook(
        env,
        `Queue task failed (${body.type}): ${err instanceof Error ? err.message : String(err)}`
      );
      message.retry();
    }
  }
}
