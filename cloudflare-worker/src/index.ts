import { Hono } from "hono";
import { handleScheduled } from "./cron";
import { claimTwitchMessage, getBroadcaster, releaseTwitchMessage } from "./db";
import { handleDiscordInteraction } from "./interactions";
import { handleQueueBatch } from "./queue";
import {
  isTwitchTimestampFresh,
  verifyDiscordSignature,
  verifyTwitchSignature,
  verifyYoutubeSignature,
} from "./security";
import { isTwitchEnabled } from "./twitch";
import { Env, QueueMessage } from "./types";
import {
  denialReason,
  parseAtomFeed,
  parseYoutubeChannelId,
  topicUrl,
} from "./youtube";

const app = new Hono<{ Bindings: Env }>();

app.get("/", (c) => {
  return c.json({ status: "ok", message: "YouTube & Twitch Notifier on Cloudflare Workers" });
});

// --- YouTube WebSub (PubSubHubbub) -------------------------------------------

app.get("/webhook/youtube", async (c) => {
  const mode = c.req.query("hub.mode");
  const topic = c.req.query("hub.topic");
  const challenge = c.req.query("hub.challenge");
  const reason = c.req.query("hub.reason");

  c.header("X-Content-Type-Options", "nosniff");
  if (!mode || !["subscribe", "unsubscribe", "denied"].includes(mode) || !topic) {
    return c.body(null, 404);
  }
  const channelId = parseYoutubeChannelId(topic);
  if (!channelId || topic !== topicUrl(channelId)) {
    return c.body(null, 404);
  }
  if (mode !== "denied" && challenge === undefined) {
    return c.body(null, 404);
  }

  const b = await getBroadcaster(c.env.DB, "youtube", channelId);
  if (!b || (mode === "subscribe" && b.is_active === 0)) {
    return c.body(null, 404);
  }

  if (mode === "denied") {
    await c.env.TASK_QUEUE.send({
      type: "youtube_websub_denial",
      broadcasterId: b.id,
      reasonCode: denialReason(reason),
    });
    return c.body(null, 204);
  }

  return c.text(challenge!, 200);
});

app.post("/webhook/youtube", async (c) => {
  const body = await c.req.arrayBuffer();
  const signature = c.req.header("x-hub-signature");

  const valid = await verifyYoutubeSignature(body, signature, c.env.YOUTUBE_WEBHOOK_SECRET);
  if (!valid) {
    console.log(`[webhook/youtube] signature failed header=${signature ?? "none"}`);
    return c.body(null, 403);
  }

  const xmlText = new TextDecoder().decode(body);
  let videoData;
  try {
    videoData = parseAtomFeed(xmlText);
  } catch (e) {
    console.log(`[webhook/youtube] xml parse error: ${String(e)}`);
    return c.text("OK", 200);
  }

  if (!videoData) {
    return c.text("No entries", 200);
  }

  console.log(`[webhook/youtube] received video=${videoData.video_id} channel=${videoData.channel_id}`);
  await c.env.TASK_QUEUE.send({ type: "youtube_livestream", video: videoData });
  return c.text("OK", 200);
});

// --- Twitch EventSub ---------------------------------------------------------

app.post("/webhook/twitch", async (c) => {
  c.header("X-Content-Type-Options", "nosniff");
  if (!isTwitchEnabled(c.env)) {
    return c.body(null, 404);
  }

  const body = await c.req.arrayBuffer();
  const messageId = c.req.header("Twitch-Eventsub-Message-Id");
  const timestamp = c.req.header("Twitch-Eventsub-Message-Timestamp");
  const signature = c.req.header("Twitch-Eventsub-Message-Signature");
  const messageType = c.req.header("Twitch-Eventsub-Message-Type");

  const valid = await verifyTwitchSignature(
    messageId,
    timestamp,
    body,
    signature,
    c.env.TWITCH_WEBHOOK_SECRET
  );
  if (!valid) {
    return c.body(null, 403);
  }
  if (!isTwitchTimestampFresh(timestamp)) {
    return c.body(null, 204);
  }

  let payload: {
    challenge?: unknown;
    subscription?: {
      id?: string;
      type?: string;
      status?: string;
      condition?: { broadcaster_user_id?: string };
      transport?: { callback?: string };
    };
    event?: {
      id?: string;
      broadcaster_user_id?: string;
      broadcaster_user_login?: string;
      broadcaster_user_name?: string;
      type?: string;
      started_at?: string;
    };
  };
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return c.body(null, 400);
  }

  const subscription = payload.subscription ?? {};

  if (messageType === "webhook_callback_verification") {
    if (typeof payload.challenge !== "string") return c.body(null, 400);
    const userId = String(subscription.condition?.broadcaster_user_id ?? "");
    const ours = subscription.transport?.callback === c.env.TWITCH_CALLBACK_URL;
    const validType =
      subscription.type === "stream.online" || subscription.type === "stream.offline";
    if (!ours || !validType) return c.body(null, 404);

    const b = await getBroadcaster(c.env.DB, "twitch", userId);
    if (!b) return c.body(null, 404);

    const colPrefix =
      subscription.type === "stream.online"
        ? "twitch_subscription"
        : "twitch_offline_subscription";
    c.executionCtx.waitUntil(
      c.env.DB.prepare(
        `UPDATE broadcasters SET ${colPrefix}_id = ?, ${colPrefix}_status = 'enabled' WHERE id = ?`
      )
        .bind(subscription.id ?? null, b.id)
        .run()
    );
    return c.text(payload.challenge, 200);
  }

  if (messageType !== "notification" && messageType !== "revocation") {
    return c.body(null, 204);
  }
  if (!messageId) return c.body(null, 400);

  const claimed = await claimTwitchMessage(c.env.DB, messageId);
  if (!claimed) return c.body(null, 204);

  try {
    if (messageType === "revocation") {
      const userId = String(subscription.condition?.broadcaster_user_id ?? "");
      const b = await getBroadcaster(c.env.DB, "twitch", userId);
      if (b && b.is_active !== 0 && subscription.status !== "user_removed") {
        await c.env.TASK_QUEUE.send(
          { type: "twitch_resubscribe", broadcasterId: b.id },
          { delaySeconds: 300 }
        );
      }
    } else if (subscription.type === "stream.online" && payload.event?.id && payload.event?.broadcaster_user_id) {
      await c.env.TASK_QUEUE.send({
        type: "twitch_stream_online",
        event: {
          id: String(payload.event.id),
          broadcaster_user_id: String(payload.event.broadcaster_user_id),
          broadcaster_user_login: payload.event.broadcaster_user_login,
          broadcaster_user_name: payload.event.broadcaster_user_name,
          type: payload.event.type,
          started_at: payload.event.started_at,
        },
      });
    } else if (subscription.type === "stream.offline" && payload.event?.broadcaster_user_id) {
      await c.env.TASK_QUEUE.send({
        type: "twitch_stream_offline",
        event: {
          broadcaster_user_id: String(payload.event.broadcaster_user_id),
          broadcaster_user_name: payload.event.broadcaster_user_name,
        },
        attempt: 0,
      });
    }
  } catch {
    await releaseTwitchMessage(c.env.DB, messageId);
    return c.body(null, 503);
  }

  return c.body(null, 204);
});

// --- Discord HTTP Interactions -----------------------------------------------

app.post("/interactions", async (c) => {
  const signature = c.req.header("X-Signature-Ed25519");
  const timestamp = c.req.header("X-Signature-Timestamp");
  const rawBody = await c.req.text();

  const valid = await verifyDiscordSignature(
    rawBody,
    signature,
    timestamp,
    c.env.DISCORD_PUBLIC_KEY
  );
  if (!valid) {
    return c.text("Invalid request signature", 401);
  }

  const interaction = JSON.parse(rawBody);
  return handleDiscordInteraction(c.env, interaction);
});

export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<QueueMessage>, env: Env): Promise<void> {
    await handleQueueBatch(batch, env);
  },
  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    await handleScheduled(controller, env);
  },
};
