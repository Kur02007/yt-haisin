import { XMLParser } from "fast-xml-parser";
import { utcIsoNow } from "./db";
import {
  BroadcastClassification,
  BroadcasterRow,
  Env,
  VideoData,
} from "./types";

const YOUTUBE_VIDEOS_API_URL = "https://www.googleapis.com/youtube/v3/videos";
const YOUTUBE_CHANNELS_API_URL = "https://www.googleapis.com/youtube/v3/channels";
const HUB_SUBSCRIBE_URL = "https://pubsubhubbub.appspot.com/subscribe";
const HUB_DETAILS_URL = "https://pubsubhubbub.appspot.com/subscription-details";
const LEASE_SECONDS = 864000;

const MEMBERS_ONLY_KEYWORDS = [
  "メンバー限定",
  "メン限",
  "members only",
  "members-only",
  "member only",
];
const PREMIERE_KEYWORDS = ["プレミア公開", "プレミア配信", "premiere"];

const CHANNEL_ID_RE = /(UC[\w-]{22})/;
const HANDLE_URL_RE =
  /^(?:https?:\/\/)?(?:[\w-]+\.)*youtube\.com\/@([^/?#\s]{1,120})(?:[/?#].*)?$/i;
const BARE_HANDLE_RE = /^@([^/?#\s]{1,120})$/;
const HANDLE_BODY_RE = /^[\p{L}\p{N}_.-]{3,30}$/u;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: false,
});

export class YouTubeResolveError extends Error {
  constructor(
    public readonly code: string,
    public readonly transient = false
  ) {
    super(code);
  }
}

export function topicUrl(channelId: string): string {
  return `https://www.youtube.com/xml/feeds/videos.xml?channel_id=${channelId}`;
}

export function parseYoutubeChannelId(value: string): string | null {
  const match = CHANNEL_ID_RE.exec(value || "");
  return match ? match[1] : null;
}

export function parseYoutubeHandle(value: string): string | null {
  const text = (value || "").trim();
  if (!text || CHANNEL_ID_RE.test(text)) return null;
  const match = HANDLE_URL_RE.exec(text) ?? BARE_HANDLE_RE.exec(text);
  if (!match) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    return HANDLE_BODY_RE.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function parseAtomFeed(xmlData: string): VideoData | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = xmlParser.parse(xmlData);
  } catch {
    throw new Error("Invalid XML");
  }
  const feed = parsed?.feed as Record<string, unknown> | undefined;
  if (!feed || !feed.entry) return null;

  const entry = Array.isArray(feed.entry)
    ? (feed.entry[0] as Record<string, unknown>)
    : (feed.entry as Record<string, unknown>);
  if (!entry) return null;

  const videoId = entry["yt:videoId"];
  const channelId = entry["yt:channelId"];
  const title = entry.title;
  const linkObj = entry.link as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
  const link = Array.isArray(linkObj)
    ? (linkObj[0]?.["@_href"] as string | undefined)
    : (linkObj?.["@_href"] as string | undefined);
  const published = entry.published;
  const author = entry.author as Record<string, unknown> | undefined;

  if (typeof videoId !== "string" || typeof channelId !== "string" || typeof title !== "string") {
    throw new Error("Missing required YouTube Atom tags");
  }

  return {
    channel_id: channelId,
    video_id: videoId,
    title,
    link: typeof link === "string" ? link : `https://www.youtube.com/watch?v=${videoId}`,
    published: typeof published === "string" ? published : utcIsoNow(),
    thumbnail_url: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
    author_name: typeof author?.name === "string" ? author.name : "Unknown",
  };
}

export async function getBestThumbnail(videoId: string): Promise<string> {
  const maxres = `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`;
  try {
    const resp = await fetch(maxres, { method: "HEAD" });
    if (resp.status === 200) return maxres;
  } catch {
    // fallback to hqdefault
  }
  return `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
}

export interface YouTubeVideoDetails {
  snippet?: {
    title?: string;
    channelId?: string;
    channelTitle?: string;
    publishedAt?: string;
    liveBroadcastContent?: string;
  };
  contentDetails?: { duration?: string };
  liveStreamingDetails?: { scheduledStartTime?: string };
  statistics?: { viewCount?: string };
}

export async function fetchVideoDetails(
  env: Env,
  videoId: string
): Promise<YouTubeVideoDetails | null> {
  if (!env.YOUTUBE_API_KEY) return null;
  const url = new URL(YOUTUBE_VIDEOS_API_URL);
  url.searchParams.set("part", "snippet,contentDetails,liveStreamingDetails,statistics");
  url.searchParams.set("id", videoId);
  url.searchParams.set("key", env.YOUTUBE_API_KEY);

  try {
    const resp = await fetch(url.toString());
    if (!resp.ok) return null;
    const data = (await resp.json()) as { items?: YouTubeVideoDetails[] };
    return data.items?.[0] ?? null;
  } catch {
    return null;
  }
}

function formatJst(isoUtc: string | undefined): string | null {
  if (!isoUtc) return null;
  const ms = Date.parse(isoUtc);
  if (Number.isNaN(ms)) return null;
  const jst = new Date(ms + 9 * 3600_000);
  const month = jst.getUTCMonth() + 1;
  const day = jst.getUTCDate();
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const mm = String(jst.getUTCMinutes()).padStart(2, "0");
  return `${month}月${day}日 ${hh}:${mm}`;
}

function toUnixTimestamp(isoUtc: string | undefined): number | null {
  if (!isoUtc) return null;
  const ms = Date.parse(isoUtc);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
}

export async function classifyBroadcast(
  env: Env,
  videoId: string,
  title: string
): Promise<BroadcastClassification> {
  const lowered = title.toLowerCase();
  const titleMembers = MEMBERS_ONLY_KEYWORDS.some((kw) => lowered.includes(kw.toLowerCase()));
  const result: BroadcastClassification = {
    broadcast_state: "live",
    scheduled_time_jst: null,
    scheduled_start_unix: null,
    is_members_only: titleMembers,
  };

  const details = await fetchVideoDetails(env, videoId);
  if (!details) return result;

  const liveContent = details.snippet?.liveBroadcastContent ?? "none";
  const duration = details.contentDetails?.duration;
  const scheduledStart = details.liveStreamingDetails?.scheduledStartTime;
  const isScheduledOrLive = liveContent === "upcoming" || liveContent === "live";
  const hasKnownDuration = duration != null && duration !== "P0D";
  const titlePremiere = PREMIERE_KEYWORDS.some((kw) => lowered.includes(kw.toLowerCase()));
  const isPremiere = titlePremiere || (isScheduledOrLive && hasKnownDuration);

  let state: BroadcastClassification["broadcast_state"];
  if (isScheduledOrLive) {
    state = isPremiere
      ? liveContent === "live"
        ? "premiere_live"
        : "premiere_upcoming"
      : liveContent === "live"
        ? "live"
        : "upcoming";
  } else {
    state = "video";
  }

  if (state === "video" && details.statistics && details.statistics.viewCount === undefined) {
    result.is_members_only = true;
  }

  result.broadcast_state = state;
  result.scheduled_time_jst = formatJst(scheduledStart);
  result.scheduled_start_unix = toUnixTimestamp(scheduledStart);
  return result;
}

export async function resolveYoutubeChannel(
  env: Env,
  value: string
): Promise<{ channelId: string; name: string | null }> {
  const directId = parseYoutubeChannelId(value);
  if (directId) return { channelId: directId, name: null };

  const handle = parseYoutubeHandle(value);
  if (!handle) throw new YouTubeResolveError("invalid_input");

  const cacheKey = `yt_handle:${handle.toLowerCase()}`;
  const cached = await env.CACHE.get<{ channelId: string; name: string | null } | "NOT_FOUND">(
    cacheKey,
    "json"
  );
  if (cached === "NOT_FOUND") throw new YouTubeResolveError("not_found");
  if (cached && cached.channelId) return cached;

  if (!env.YOUTUBE_API_KEY) throw new YouTubeResolveError("not_configured");

  const url = new URL(YOUTUBE_CHANNELS_API_URL);
  url.searchParams.set("part", "id,snippet");
  url.searchParams.set("forHandle", `@${handle}`);
  url.searchParams.set("key", env.YOUTUBE_API_KEY);

  let resp: Response;
  try {
    resp = await fetch(url.toString());
  } catch {
    throw new YouTubeResolveError("network_request", true);
  }

  if (resp.status === 404) {
    await env.CACHE.put(cacheKey, JSON.stringify("NOT_FOUND"), { expirationTtl: 600 });
    throw new YouTubeResolveError("not_found");
  }
  if (!resp.ok) {
    const transient = resp.status === 403 || resp.status === 429 || resp.status >= 500;
    const code = resp.status === 403 ? "quota_exceeded" : `api_http_${resp.status}`;
    throw new YouTubeResolveError(code, transient);
  }

  const body = (await resp.json()) as {
    items?: Array<{ id?: string; snippet?: { title?: string } }>;
  };
  const item = body.items?.[0];
  const resolvedId = item?.id ? parseYoutubeChannelId(item.id) : null;
  if (!resolvedId) {
    await env.CACHE.put(cacheKey, JSON.stringify("NOT_FOUND"), { expirationTtl: 600 });
    throw new YouTubeResolveError("not_found");
  }
  const resolved = {
    channelId: resolvedId,
    name: item?.snippet?.title?.trim() || null,
  };
  await env.CACHE.put(cacheKey, JSON.stringify(resolved), { expirationTtl: 86400 });
  return resolved;
}

const IS_LIVE_RE = /"isLive"\s*:\s*true/;
const CANONICAL_WATCH_RE =
  /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/;

export async function getCurrentLiveVideoId(channelId: string): Promise<string | null> {
  try {
    const resp = await fetch(`https://www.youtube.com/channel/${channelId}/live`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "ja,en;q=0.8",
      },
      redirect: "follow",
    });
    if (resp.status !== 200) {
      console.log(`[live_poller] ${channelId} HTTP ${resp.status}`);
      return null;
    }
    const html = await resp.text();
    if (!IS_LIVE_RE.test(html)) return null;
    const match = CANONICAL_WATCH_RE.exec(html);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function denialReason(reason: string | null | undefined): string {
  const value = (reason ?? "").toLowerCase();
  if (value.includes("verif")) return "denied_verification";
  if (value.includes("topic")) return "denied_topic";
  if (value.includes("callback")) return "denied_callback";
  return "denied_unspecified";
}

function parseHubDetailsHtml(html: string): { state: string; expiresAt: string | null } | null {
  const lines = html
    .replace(/<[^>]+>/g, "\n")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  let state: string | null = null;
  let expiresAt: string | null = null;
  for (let i = 0; i < lines.length - 1; i++) {
    const label = lines[i].replace(/:$/, "").trim().toLowerCase();
    if (label === "state") {
      state = lines[i + 1].toLowerCase();
    } else if (label.startsWith("expiration")) {
      const ms = Date.parse(lines[i + 1]);
      if (!Number.isNaN(ms)) {
        expiresAt = new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
      }
    }
  }
  if (!state) return null;
  return { state: state === "unverified" ? "pending" : state, expiresAt };
}

export async function renewYoutubeSubscription(
  env: Env,
  broadcaster: BroadcasterRow
): Promise<void> {
  const detailsUrl = new URL(HUB_DETAILS_URL);
  detailsUrl.searchParams.set("hub.callback", env.CALLBACK_URL);
  detailsUrl.searchParams.set("hub.topic", topicUrl(broadcaster.channel_id));
  if (env.YOUTUBE_WEBHOOK_SECRET) {
    detailsUrl.searchParams.set("hub.secret", env.YOUTUBE_WEBHOOK_SECRET);
  }

  let state = "unknown";
  let expiresAt: string | null = null;

  try {
    const statusResp = await fetch(detailsUrl.toString(), { redirect: "manual" });
    if (statusResp.ok) {
      const parsed = parseHubDetailsHtml(await statusResp.text());
      if (parsed) {
        state = parsed.state;
        expiresAt = parsed.expiresAt;
      }
    }
  } catch {
    // ignore transient status check failure
  }

  const renewBeforeDays = Number(env.SUBSCRIPTION_RENEW_BEFORE_DAYS || "5");
  const renewThresholdMs = Date.now() + renewBeforeDays * 86400_000;
  const expiresMs = expiresAt ? Date.parse(expiresAt) : 0;

  if (state === "verified" && expiresMs > renewThresholdMs) {
    await env.DB.prepare(
      "UPDATE broadcasters SET subscription_state = ?, subscription_expires_at = ?, subscription_checked_at = ?, subscription_renewal_state = 'idle' WHERE id = ?"
    )
      .bind(state, expiresAt, utcIsoNow(), broadcaster.id)
      .run();
    return;
  }

  const form = new URLSearchParams();
  form.set("hub.mode", "subscribe");
  form.set("hub.topic", topicUrl(broadcaster.channel_id));
  form.set("hub.callback", env.CALLBACK_URL);
  form.set("hub.lease_seconds", String(LEASE_SECONDS));
  if (env.YOUTUBE_WEBHOOK_SECRET) {
    form.set("hub.secret", env.YOUTUBE_WEBHOOK_SECRET);
  }

  const subResp = await fetch(HUB_SUBSCRIBE_URL, {
    method: "POST",
    body: form,
    redirect: "manual",
  });

  console.log(`[websub] subscribe ${broadcaster.channel_id} -> HTTP ${subResp.status}`);
  const now = utcIsoNow();
  if (subResp.status === 202 || subResp.status === 204) {
    await env.DB.prepare(
      `UPDATE broadcasters
       SET last_subscribed_at = ?, subscription_state = ?, subscription_expires_at = ?,
           subscription_checked_at = ?, subscription_renewal_state = 'pending',
           subscription_last_attempt_at = ?, subscription_last_error = NULL
       WHERE id = ?`
    )
      .bind(now, state, expiresAt, now, now, broadcaster.id)
      .run();
  } else {
    await env.DB.prepare(
      `UPDATE broadcasters
       SET subscription_checked_at = ?, subscription_last_attempt_at = ?,
           subscription_last_error = ?, subscription_failure_count = subscription_failure_count + 1
       WHERE id = ?`
    )
      .bind(now, now, `request_http_${subResp.status}`, broadcaster.id)
      .run();
  }
}
