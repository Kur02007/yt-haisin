import { cleanupOldRecords } from "./db";
import { notifyErrorWebhook } from "./discord";
import { ensureTwitchSubscriptions, isTwitchEnabled } from "./twitch";
import { BroadcasterRow, Env } from "./types";
import { renewYoutubeSubscription } from "./youtube";

async function runLivePolling(env: Env): Promise<void> {
  if ((env.ENABLE_LIVE_POLLING ?? "true").toLowerCase() !== "true") return;

  const { results } = await env.DB.prepare(
    "SELECT channel_id FROM broadcasters WHERE platform = 'youtube' AND is_active != 0"
  ).all<{ channel_id: string }>();

  console.log(`[cron] live polling enqueuing ${results.length} channels`);
  if (results.length === 0) return;

  // キューに分割投入することで、Workers 無料枠の 10ms CPU / 50 サブリクエスト制限を超えないようにする
  const messages = results.map((r) => ({
    body: { type: "youtube_poll_channel" as const, channelId: r.channel_id },
  }));

  for (let i = 0; i < messages.length; i += 100) {
    await env.TASK_QUEUE.sendBatch(messages.slice(i, i + 100));
  }
}

async function runYoutubeWebSubRenewal(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM broadcasters WHERE platform = 'youtube' AND is_active != 0 AND subscription_blocked = 0"
  ).all<BroadcasterRow>();

  console.log(`[cron] youtube websub renewal checking ${results.length} channels`);
  for (const b of results) {
    await renewYoutubeSubscription(env, b);
  }
}

async function runTwitchReconciliation(env: Env): Promise<void> {
  if (!isTwitchEnabled(env)) return;
  const { results } = await env.DB.prepare(
    "SELECT * FROM broadcasters WHERE platform = 'twitch' AND is_active != 0"
  ).all<BroadcasterRow>();

  for (const b of results) {
    await ensureTwitchSubscriptions(env, b, false);
  }
}

export async function handleScheduled(
  controller: ScheduledController,
  env: Env
): Promise<void> {
  try {
    console.log(`[cron] triggered: ${controller.cron}`);
    switch (controller.cron) {
      case "*/2 * * * *":
        await runLivePolling(env);
        break;
      case "7 * * * *":
        await runYoutubeWebSubRenewal(env);
        break;
      case "37 * * * *":
        await runTwitchReconciliation(env);
        break;
      case "0 3 * * *":
        await cleanupOldRecords(env.DB);
        break;
      default:
        await runLivePolling(env);
        break;
    }
  } catch (err) {
    await notifyErrorWebhook(
      env,
      `Cron failed (${controller.cron}): ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
