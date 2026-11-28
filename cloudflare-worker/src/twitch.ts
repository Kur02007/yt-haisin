import { utcIsoNow } from "./db";
import { BroadcasterRow, Env } from "./types";

const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const HELIX_URL = "https://api.twitch.tv/helix";
export const STREAM_ONLINE = "stream.online";
export const STREAM_OFFLINE = "stream.offline";
export const EVENT_TYPES = [STREAM_ONLINE, STREAM_OFFLINE] as const;

const ACTIVE_STATUSES = new Set(["enabled", "webhook_callback_verification_pending"]);
const TERMINAL_STATUSES = new Set(["user_removed"]);

const URL_RE = /^(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/([A-Za-z0-9_]+)\/?(?:[?#].*)?$/i;
const LOGIN_RE = /^[A-Za-z0-9_]{1,25}$/;
const NON_CHANNEL_PATHS = new Set([
  "directory",
  "videos",
  "settings",
  "search",
  "downloads",
  "subscriptions",
  "inventory",
  "wallet",
  "drops",
  "friends",
  "messages",
  "p",
  "jobs",
  "turbo",
]);

export class TwitchAPIError extends Error {
  constructor(
    public readonly code: string,
    public readonly transient = false,
    public readonly status?: number
  ) {
    super(code);
  }
}

export function twitchConfigError(env: Env): string | null {
  if (
    !env.TWITCH_CLIENT_ID ||
    !env.TWITCH_CLIENT_SECRET ||
    !env.TWITCH_WEBHOOK_SECRET ||
    !env.TWITCH_CALLBACK_URL
  ) {
    return "twitch_not_configured";
  }
  const secret = env.TWITCH_WEBHOOK_SECRET;
  if (secret.length < 10 || secret.length > 100 || !/^[\x20-\x7E]+$/.test(secret)) {
    return "twitch_webhook_secret_invalid";
  }
  if (!env.TWITCH_CALLBACK_URL.startsWith("https://")) {
    return "twitch_callback_url_invalid";
  }
  return null;
}

export function isTwitchEnabled(env: Env): boolean {
  return twitchConfigError(env) === null;
}

export function parseTwitchLogin(value: string): string | null {
  const text = (value || "").trim();
  const match = URL_RE.exec(text);
  let login: string;
  if (match) {
    login = match[1];
    if (NON_CHANNEL_PATHS.has(login.toLowerCase())) return null;
  } else if (text.includes("/") || text.includes(".")) {
    return null;
  } else {
    login = text.replace(/^@+/, "");
  }
  return LOGIN_RE.test(login) ? login.toLowerCase() : null;
}

async function getAppToken(env: Env, forceRefresh = false): Promise<string> {
  const cacheKey = "twitch_app_token";
  if (!forceRefresh) {
    const cached = await env.CACHE.get(cacheKey);
    if (cached) return cached;
  }

  const form = new URLSearchParams({
    client_id: env.TWITCH_CLIENT_ID!,
    client_secret: env.TWITCH_CLIENT_SECRET!,
    grant_type: "client_credentials",
  });
  const resp = await fetch(TOKEN_URL, { method: "POST", body: form });
  if (!resp.ok) {
    throw new TwitchAPIError(`token_http_${resp.status}`, resp.status === 429 || resp.status >= 500, resp.status);
  }
  const body = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new TwitchAPIError("token_invalid_response", true);
  const ttl = Math.max(60, Math.floor((body.expires_in ?? 3600) - 300));
  await env.CACHE.put(cacheKey, body.access_token, { expirationTtl: ttl });
  return body.access_token;
}

async function helix<T>(
  env: Env,
  method: string,
  path: string,
  operation: string,
  params?: Record<string, string>,
  jsonBody?: unknown
): Promise<T | null> {
  const err = twitchConfigError(env);
  if (err) throw new TwitchAPIError(err);

  const url = new URL(HELIX_URL + path);
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getAppToken(env, attempt > 0);
    const resp = await fetch(url.toString(), {
      method,
      headers: {
        "Client-Id": env.TWITCH_CLIENT_ID!,
        Authorization: `Bearer ${token}`,
        ...(jsonBody ? { "Content-Type": "application/json" } : {}),
      },
      body: jsonBody ? JSON.stringify(jsonBody) : undefined,
    });
    if (resp.status === 401 && attempt === 0) continue;
    if (resp.status >= 300) {
      throw new TwitchAPIError(
        `${operation}_http_${resp.status}`,
        resp.status === 429 || resp.status >= 500,
        resp.status
      );
    }
    if (resp.status === 204) return null;
    return (await resp.json()) as T;
  }
  throw new TwitchAPIError(`${operation}_http_401`, false, 401);
}

export async function getUserByLogin(
  env: Env,
  login: string
): Promise<{ id: string; login: string; display_name: string } | null> {
  const body = await helix<{
    data?: Array<{ id: string; login: string; display_name: string }>;
  }>(env, "GET", "/users", "users", { login: login.toLowerCase() });
  return body?.data?.[0] ?? null;
}

export async function getChannelInfo(
  env: Env,
  broadcasterId: string
): Promise<{ title?: string } | null> {
  const body = await helix<{ data?: Array<{ title?: string }> }>(
    env,
    "GET",
    "/channels",
    "channels",
    { broadcaster_id: broadcasterId }
  );
  return body?.data?.[0] ?? null;
}

export async function getArchiveVideo(
  env: Env,
  broadcasterId: string,
  streamId: string
): Promise<Record<string, string> | null> {
  const body = await helix<{ data?: Array<Record<string, string>> }>(
    env,
    "GET",
    "/videos",
    "videos",
    { user_id: broadcasterId, type: "archive", first: "20" }
  );
  for (const v of body?.data ?? []) {
    if (String(v.stream_id ?? "") === String(streamId)) return v;
  }
  return null;
}

interface EventSubSub {
  id: string;
  type: string;
  status: string;
  condition?: { broadcaster_user_id?: string };
  transport?: { callback?: string };
}

async function listSubscriptions(
  env: Env,
  broadcasterId: string,
  eventType: string
): Promise<EventSubSub[]> {
  const result: EventSubSub[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20; i++) {
    const params: Record<string, string> = { user_id: broadcasterId };
    if (cursor) params.after = cursor;
    const body = await helix<{ data?: EventSubSub[]; pagination?: { cursor?: string } }>(
      env,
      "GET",
      "/eventsub/subscriptions",
      "eventsub_list",
      params
    );
    for (const sub of body?.data ?? []) {
      if (sub.type === eventType && sub.condition?.broadcaster_user_id === broadcasterId) {
        result.push(sub);
      }
    }
    cursor = body?.pagination?.cursor;
    if (!cursor) break;
  }
  return result;
}

async function deleteSubscription(env: Env, subscriptionId: string): Promise<void> {
  try {
    await helix(env, "DELETE", "/eventsub/subscriptions", "eventsub_delete", {
      id: subscriptionId,
    });
  } catch (err) {
    if (err instanceof TwitchAPIError && err.status === 404) return;
    throw err;
  }
}

async function createSubscription(
  env: Env,
  broadcasterId: string,
  eventType: string
): Promise<EventSubSub> {
  const body = await helix<{ data?: EventSubSub[] }>(
    env,
    "POST",
    "/eventsub/subscriptions",
    "eventsub_create",
    undefined,
    {
      type: eventType,
      version: "1",
      condition: { broadcaster_user_id: broadcasterId },
      transport: {
        method: "webhook",
        callback: env.TWITCH_CALLBACK_URL,
        secret: env.TWITCH_WEBHOOK_SECRET,
      },
    }
  );
  if (!body?.data?.[0]) throw new TwitchAPIError("eventsub_create_invalid_response", true);
  return body.data[0];
}

export async function ensureTwitchSubscriptions(
  env: Env,
  broadcaster: BroadcasterRow,
  force = false
): Promise<{ status: string | null; error: string | null }> {
  if (
    !force &&
    (TERMINAL_STATUSES.has(broadcaster.twitch_subscription_status ?? "") ||
      TERMINAL_STATUSES.has(broadcaster.twitch_offline_subscription_status ?? ""))
  ) {
    return {
      status: broadcaster.twitch_subscription_status,
      error: broadcaster.twitch_subscription_error,
    };
  }

  let onlineStatus = broadcaster.twitch_subscription_status;
  let onlineId = broadcaster.twitch_subscription_id;
  let onlineErr = broadcaster.twitch_subscription_error;
  let offlineStatus = broadcaster.twitch_offline_subscription_status;
  let offlineId = broadcaster.twitch_offline_subscription_id;
  let offlineErr = broadcaster.twitch_offline_subscription_error;

  for (const eventType of EVENT_TYPES) {
    try {
      const subs = await listSubscriptions(env, broadcaster.channel_id, eventType);
      const ours = subs.filter((s) => s.transport?.callback === env.TWITCH_CALLBACK_URL);
      const active = ours.filter((s) => ACTIVE_STATUSES.has(s.status));

      let chosen: EventSubSub | null = null;
      if (active.length > 0) {
        active.sort((a, b) => (a.status === "enabled" ? -1 : b.status === "enabled" ? 1 : 0));
        chosen = active[0];
        for (const extra of active.slice(1)) {
          await deleteSubscription(env, extra.id);
        }
      } else {
        for (const inactive of ours) {
          if (TERMINAL_STATUSES.has(inactive.status) && !force) {
            chosen = { ...inactive, status: inactive.status };
            break;
          }
          await deleteSubscription(env, inactive.id);
        }
        if (!chosen) {
          chosen = await createSubscription(env, broadcaster.channel_id, eventType);
        }
      }

      if (eventType === STREAM_ONLINE) {
        onlineId = chosen.id;
        onlineStatus = chosen.status;
        onlineErr = TERMINAL_STATUSES.has(chosen.status) ? `revoked_${chosen.status}` : null;
      } else {
        offlineId = chosen.id;
        offlineStatus = chosen.status;
        offlineErr = TERMINAL_STATUSES.has(chosen.status) ? `revoked_${chosen.status}` : null;
      }
    } catch (err) {
      const code = err instanceof TwitchAPIError ? err.code : "twitch_api_error";
      if (eventType === STREAM_ONLINE) {
        onlineStatus = "error";
        onlineErr = code;
      } else {
        offlineStatus = "error";
        offlineErr = code;
      }
    }
  }

  await env.DB.prepare(
    `UPDATE broadcasters
     SET twitch_subscription_id = ?, twitch_subscription_status = ?, twitch_subscription_error = ?,
         twitch_offline_subscription_id = ?, twitch_offline_subscription_status = ?, twitch_offline_subscription_error = ?,
         twitch_subscription_checked_at = ?
     WHERE id = ?`
  )
    .bind(
      onlineId,
      onlineStatus,
      onlineErr,
      offlineId,
      offlineStatus,
      offlineErr,
      utcIsoNow(),
      broadcaster.id
    )
    .run();

  return { status: onlineStatus, error: onlineErr ?? offlineErr };
}

export async function recordTwitchRevocation(
  env: Env,
  subscription: { id?: string; type?: string; status?: string; condition?: { broadcaster_user_id?: string } }
): Promise<number | null> {
  const eventType = subscription.type;
  if (eventType !== STREAM_ONLINE && eventType !== STREAM_OFFLINE) return null;
  const userId = String(subscription.condition?.broadcaster_user_id ?? "");
  const status = String(subscription.status ?? "unknown").slice(0, 64);

  const b = await env.DB.prepare(
    "SELECT * FROM broadcasters WHERE platform = 'twitch' AND channel_id = ?"
  )
    .bind(userId)
    .first<BroadcasterRow>();
  if (!b) return null;

  const currentId =
    eventType === STREAM_ONLINE ? b.twitch_subscription_id : b.twitch_offline_subscription_id;
  if (currentId && currentId !== subscription.id) return null;

  const colPrefix =
    eventType === STREAM_ONLINE ? "twitch_subscription" : "twitch_offline_subscription";
  await env.DB.prepare(
    `UPDATE broadcasters
     SET ${colPrefix}_id = NULL, ${colPrefix}_status = ?, ${colPrefix}_error = ?,
         twitch_subscription_checked_at = ?
     WHERE id = ?`
  )
    .bind(status, `revoked_${status}`, utcIsoNow(), b.id)
    .run();

  if (TERMINAL_STATUSES.has(status) || b.is_active === 0) return null;
  return b.id;
}
