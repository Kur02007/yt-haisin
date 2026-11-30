import { DEFAULT_LANGUAGE, t } from "./i18n";
import {
  BroadcastClassification,
  Env,
  LanguageCode,
  Platform,
  VideoData,
} from "./types";

const DISCORD_API_BASE = "https://discord.com/api/v10";
const DISCORD_UNKNOWN_CHANNEL = 10003;

export type SendResult = "ok" | "channel_missing" | "failed";

const EMBED_STYLES: Record<Platform, { footer: string; color: number }> = {
  youtube: { footer: "YouTube Notification Bot", color: 16711680 },
  twitch: { footer: "Twitch Notification Bot", color: 0x9146ff },
};

function buildDefaultContentText(
  data: VideoData,
  classification: BroadcastClassification,
  language: LanguageCode
): string {
  const author = data.author_name;
  const state = classification.broadcast_state || "live";
  let scheduledTime = classification.scheduled_time_jst;
  const membersOnly = classification.is_members_only;

  if (scheduledTime && language !== "ja") {
    scheduledTime = classification.scheduled_start_unix
      ? `<t:${classification.scheduled_start_unix}:f>`
      : `${scheduledTime} (JST)`;
  }

  const lock = membersOnly ? "🔒" : "";
  const suffix = membersOnly ? "_members" : "";

  const formatMsg = (key: string, kindKey: string) =>
    t(language, key, {
      lock,
      name: author,
      time: scheduledTime ?? "",
      kind: t(language, kindKey + suffix),
    });

  if (state === "premiere_upcoming" && scheduledTime) {
    return formatMsg("notify_premiere_upcoming", "kind_premiere");
  }
  if (state === "premiere_live" || (state === "premiere_upcoming" && !scheduledTime)) {
    return formatMsg("notify_premiere_live", "kind_premiere");
  }
  if (state === "upcoming" && scheduledTime) {
    return formatMsg("notify_upcoming", "kind_live");
  }
  if (state === "video") {
    return formatMsg("notify_video", "kind_video");
  }
  return formatMsg("notify_live", "kind_live");
}

export function buildStreamPayload(
  data: VideoData,
  classification: BroadcastClassification,
  customMessage: string | null,
  platform: Platform,
  language: LanguageCode
): Record<string, unknown> {
  const style = EMBED_STYLES[platform];
  let contentText: string;
  if (customMessage) {
    contentText = customMessage
      .replaceAll("{name}", data.author_name)
      .replaceAll("{title}", data.title)
      .replaceAll("{link}", data.link);
    if (!contentText.includes("@everyone") && !contentText.includes("@here")) {
      contentText += " @everyone";
    }
  } else {
    contentText = buildDefaultContentText(data, classification, language) + " @everyone";
  }

  return {
    content: contentText,
    embeds: [
      {
        title: data.title,
        url: data.link,
        color: style.color,
        image: { url: data.thumbnail_url },
        author: { name: data.author_name },
        footer: { text: style.footer },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export async function sendStreamNotification(
  env: Env,
  channelId: string,
  data: VideoData,
  classification: BroadcastClassification,
  customMessage: string | null,
  platform: Platform,
  language: LanguageCode = DEFAULT_LANGUAGE
): Promise<{ result: SendResult; messageId: string | null }> {
  const payload = buildStreamPayload(data, classification, customMessage, platform, language);
  try {
    const resp = await fetch(`${DISCORD_API_BASE}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (resp.status === 200 || resp.status === 204) {
      const json = (await resp.json().catch(() => null)) as { id?: string } | null;
      return { result: "ok", messageId: json?.id ?? null };
    }
    if (resp.status === 404) {
      console.log(`[discord] 404 channel_missing channel=${channelId}`);
      return { result: "channel_missing", messageId: null };
    }
    const errText = await resp.text().catch(() => "");
    console.log(`[discord] send failed status=${resp.status} channel=${channelId} body=${errText.slice(0, 200)}`);
    let body: { code?: number } | null = null;
    try { body = JSON.parse(errText); } catch {}
    if (body?.code === DISCORD_UNKNOWN_CHANNEL) {
      return { result: "channel_missing", messageId: null };
    }
    return { result: "failed", messageId: null };
  } catch {
    return { result: "failed", messageId: null };
  }
}

export async function sendFollowupMembersOnlyMessage(
  env: Env,
  channelId: string,
  data: { author_name: string; link: string },
  language: LanguageCode = DEFAULT_LANGUAGE
): Promise<boolean> {
  try {
    const resp = await fetch(`${DISCORD_API_BASE}/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content: t(language, "members_only_followup", {
          name: data.author_name,
          link: data.link,
        }),
      }),
    });
    return resp.status === 200 || resp.status === 204;
  } catch {
    return false;
  }
}

export function buildArchiveEmbed(
  video: Record<string, string>,
  title: string | null,
  authorName: string,
  language: LanguageCode
): Record<string, unknown> {
  const thumbnail = (video.thumbnail_url ?? "")
    .replace("%{width}", "1280")
    .replace("%{height}", "720");
  const resolvedTitle = !title || title === "配信" ? t(language, "kind_live") : title;
  return {
    title: t(language, "archive_title_prefix") + resolvedTitle,
    url: video.url || "https://www.twitch.tv/",
    color: EMBED_STYLES.twitch.color,
    ...(thumbnail ? { image: { url: thumbnail } } : {}),
    author: { name: authorName },
    fields: [
      {
        name: t(language, "archive_duration"),
        value: video.duration || "-",
        inline: true,
      },
    ],
    footer: { text: EMBED_STYLES.twitch.footer + t(language, "archive_ended") },
    timestamp: video.created_at,
  };
}

export async function editMessageEmbed(
  env: Env,
  channelId: string,
  messageId: string,
  embed: Record<string, unknown>
): Promise<SendResult> {
  try {
    const resp = await fetch(
      `${DISCORD_API_BASE}/channels/${channelId}/messages/${messageId}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ embeds: [embed] }),
      }
    );
    if (resp.status === 200 || resp.status === 204) return "ok";
    if (resp.status === 404) return "channel_missing";
    const body = (await resp.json().catch(() => null)) as { code?: number } | null;
    if (body?.code === DISCORD_UNKNOWN_CHANNEL) return "channel_missing";
    return "failed";
  } catch {
    return "failed";
  }
}

export async function notifyErrorWebhook(env: Env, message: string): Promise<void> {
  if (!env.ERROR_WEBHOOK_URL) return;
  try {
    await fetch(env.ERROR_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: `🚨 **エラー通知**\n\`\`\`\n${message.slice(0, 1800)}\n\`\`\``,
      }),
    });
  } catch {
    // ignore
  }
}
