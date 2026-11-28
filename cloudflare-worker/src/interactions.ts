import { InteractionResponseType, InteractionType } from "discord-interactions";
import {
  countGuildChannels,
  getBroadcaster,
  getGuildLanguage,
  getGuildSubscription,
  listGuildRegistrations,
  setGuildLanguage,
  UNKNOWN_NAME,
  utcIsoNow,
} from "./db";
import { DEFAULT_LANGUAGE, t } from "./i18n";
import {
  ensureTwitchSubscriptions,
  getUserByLogin,
  parseTwitchLogin,
  twitchConfigError,
  TwitchAPIError,
} from "./twitch";
import { BroadcasterRow, Env, LanguageCode, Platform } from "./types";
import {
  parseYoutubeChannelId,
  parseYoutubeHandle,
  resolveYoutubeChannel,
  YouTubeResolveError,
} from "./youtube";

interface DiscordOption {
  name: string;
  value?: string;
}

interface DiscordInteraction {
  type: number;
  guild_id?: string;
  channel_id?: string;
  locale?: string;
  data?: {
    name?: string;
    options?: DiscordOption[];
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function replyText(content: string, ephemeral = false): Response {
  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      content,
      flags: ephemeral ? 64 : 0,
    },
  });
}

function getOption(options: DiscordOption[] | undefined, name: string): string | undefined {
  return options?.find((o) => o.name === name)?.value;
}

function maxChannels(env: Env): number {
  return Number(env.MAX_CHANNELS_PER_GUILD || "20");
}

function localeToLanguage(locale: string | undefined): LanguageCode {
  if (!locale) return DEFAULT_LANGUAGE;
  if (locale.startsWith("en")) return "en";
  if (locale === "ko") return "ko";
  if (locale.startsWith("zh")) return "zh";
  return DEFAULT_LANGUAGE;
}

async function handleLanguage(env: Env, interaction: DiscordInteraction): Promise<Response> {
  if (!interaction.guild_id) {
    return replyText(t(localeToLanguage(interaction.locale), "error_guild_only"), true);
  }
  const langValue = getOption(interaction.data?.options, "language") ?? "ja";
  const saved = await setGuildLanguage(env.DB, interaction.guild_id, langValue);
  return replyText(t(saved, "language_set"));
}

async function handleAddYoutube(env: Env, interaction: DiscordInteraction): Promise<Response> {
  if (!interaction.guild_id) {
    return replyText(t(localeToLanguage(interaction.locale), "error_guild_only"), true);
  }
  const guildId = interaction.guild_id;
  const lang = await getGuildLanguage(env.DB, guildId);
  const url = (getOption(interaction.data?.options, "url") ?? "").trim();
  const targetChannelId =
    getOption(interaction.data?.options, "channel") ?? interaction.channel_id ?? "";
  const message = getOption(interaction.data?.options, "message") ?? null;
  const channelMention = `<#${targetChannelId}>`;
  const limit = maxChannels(env);

  const currentCount = await countGuildChannels(env.DB, guildId);
  const directId = parseYoutubeChannelId(url);
  if (currentCount >= limit && directId) {
    const existing = await getGuildSubscription(env.DB, "youtube", directId, guildId);
    if (!existing) {
      return replyText(t(lang, "error_guild_limit_reached", { max: limit }), true);
    }
  } else if (currentCount >= limit && !directId) {
    return replyText(t(lang, "error_guild_limit_reached", { max: limit }), true);
  }

  let youtubeId: string;
  let resolvedName: string | null;
  try {
    const res = await resolveYoutubeChannel(env, url);
    youtubeId = res.channelId;
    resolvedName = res.name;
  } catch (err) {
    if (err instanceof YouTubeResolveError) {
      if (err.code === "not_found") {
        return replyText(
          t(lang, "error_not_found", { handle: parseYoutubeHandle(url) ?? url }),
          true
        );
      }
      if (err.code === "invalid_input" || err.code === "not_configured" || err.code === "quota_exceeded") {
        return replyText(t(lang, `error_${err.code}`), true);
      }
      return replyText(t(lang, "error_lookup_failed", { code: err.code }), true);
    }
    return replyText(t(lang, "system_error"), true);
  }

  let broadcaster = await getBroadcaster(env.DB, "youtube", youtubeId);
  if (!broadcaster) {
    const insertRes = await env.DB.prepare(
      "INSERT OR IGNORE INTO broadcasters (platform, channel_id, name, is_active) VALUES ('youtube', ?, ?, 1)"
    )
      .bind(youtubeId, resolvedName || UNKNOWN_NAME)
      .run();
    broadcaster = await getBroadcaster(env.DB, "youtube", youtubeId);
    if (broadcaster && (insertRes.meta?.changes ?? 0) > 0) {
      await env.TASK_QUEUE.send({ type: "youtube_websub_initial", broadcasterId: broadcaster.id });
    }
  } else if (resolvedName && (!broadcaster.name || broadcaster.name === UNKNOWN_NAME)) {
    await env.DB.prepare("UPDATE broadcasters SET name = ? WHERE id = ?")
      .bind(resolvedName, broadcaster.id)
      .run();
  }

  const existing = await getGuildSubscription(env.DB, "youtube", youtubeId, guildId);
  if (existing) {
    await env.DB.prepare(
      "UPDATE subscriptions SET discord_channel_id = ?, custom_message = COALESCE(?, custom_message) WHERE id = ?"
    )
      .bind(targetChannelId, message, existing.id)
      .run();
    const msgStatus = message
      ? t(lang, "message_set", { message })
      : t(lang, "message_unchanged");
    return replyText(
      t(lang, "youtube_updated", { channel: channelMention, message_status: msgStatus })
    );
  }

  if (currentCount >= limit) {
    return replyText(t(lang, "error_guild_limit_reached", { max: limit }), true);
  }

  await env.DB.prepare(
    `INSERT INTO subscriptions (platform, discord_guild_id, discord_channel_id, youtube_channel_id, custom_message, fail_count, created_at)
     VALUES ('youtube', ?, ?, ?, ?, 0, ?)`
  )
    .bind(guildId, targetChannelId, youtubeId, message, utcIsoNow())
    .run();

  return replyText(
    t(lang, "youtube_created", {
      youtube_id: youtubeId,
      channel: channelMention,
      message: message ?? t(lang, "default_message"),
    })
  );
}

async function handleAddTwitch(env: Env, interaction: DiscordInteraction): Promise<Response> {
  if (!interaction.guild_id) {
    return replyText(t(localeToLanguage(interaction.locale), "error_guild_only"), true);
  }
  const guildId = interaction.guild_id;
  const lang = await getGuildLanguage(env.DB, guildId);
  const url = (getOption(interaction.data?.options, "url") ?? "").trim();
  const targetChannelId =
    getOption(interaction.data?.options, "channel") ?? interaction.channel_id ?? "";
  const message = getOption(interaction.data?.options, "message") ?? null;
  const channelMention = `<#${targetChannelId}>`;
  const limit = maxChannels(env);

  const login = parseTwitchLogin(url);
  if (!login) return replyText(t(lang, "error_twitch_invalid_input"), true);

  const cfgErr = twitchConfigError(env);
  if (cfgErr) return replyText(t(lang, "error_twitch_not_configured", { code: cfgErr }), true);

  let user: { id: string; login: string; display_name: string } | null;
  try {
    user = await getUserByLogin(env, login);
  } catch (err) {
    const code = err instanceof TwitchAPIError ? err.code : "twitch_api_error";
    return replyText(t(lang, "error_twitch_api", { code }), true);
  }
  if (!user) return replyText(t(lang, "error_twitch_not_found", { login }), true);

  const existing = await getGuildSubscription(env.DB, "twitch", user.id, guildId);
  const currentCount = await countGuildChannels(env.DB, guildId);
  if (!existing && currentCount >= limit) {
    return replyText(t(lang, "error_guild_limit_reached", { max: limit }), true);
  }

  let broadcaster = await getBroadcaster(env.DB, "twitch", user.id);
  const displayName = user.display_name || user.login;
  if (!broadcaster) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO broadcasters
       (platform, channel_id, name, is_active, twitch_login, twitch_broadcaster_user_id)
       VALUES ('twitch', ?, ?, 1, ?, ?)`
    )
      .bind(user.id, displayName, user.login, user.id)
      .run();
    broadcaster = await getBroadcaster(env.DB, "twitch", user.id);
  } else {
    await env.DB.prepare(
      "UPDATE broadcasters SET name = ?, twitch_login = ? WHERE id = ?"
    )
      .bind(displayName, user.login, broadcaster.id)
      .run();
  }

  let destination: "created" | "updated" | "unchanged";
  if (!existing) {
    await env.DB.prepare(
      `INSERT INTO subscriptions (platform, discord_guild_id, discord_channel_id, youtube_channel_id, custom_message, fail_count, created_at)
       VALUES ('twitch', ?, ?, ?, ?, 0, ?)`
    )
      .bind(guildId, targetChannelId, user.id, message, utcIsoNow())
      .run();
    destination = "created";
  } else if (
    existing.discord_channel_id === targetChannelId &&
    (!message || existing.custom_message === message)
  ) {
    destination = "unchanged";
  } else {
    await env.DB.prepare(
      "UPDATE subscriptions SET discord_channel_id = ?, custom_message = COALESCE(?, custom_message) WHERE id = ?"
    )
      .bind(targetChannelId, message, existing.id)
      .run();
    destination = "updated";
  }

  const ensured = broadcaster
    ? await ensureTwitchSubscriptions(env, broadcaster, true)
    : { status: null, error: "broadcaster_not_found" };

  let subText = "";
  if (ensured.status === "enabled") {
    subText = "\n" + t(lang, "eventsub_enabled");
  } else if (ensured.status !== "webhook_callback_verification_pending") {
    subText =
      "\n" + t(lang, "eventsub_failed", { reason: ensured.error ?? ensured.status ?? "unknown" });
  }

  const channelText = `Twitch: **${displayName}** (\`${user.login}\`)`;
  if (destination === "unchanged") {
    return replyText(
      t(lang, "twitch_unchanged", {
        twitch: channelText,
        channel: channelMention,
        subscription: subText,
      })
    );
  }
  if (destination === "updated") {
    const msgStatus = message
      ? t(lang, "message_set", { message })
      : t(lang, "message_unchanged");
    return replyText(
      t(lang, "twitch_updated", {
        twitch: channelText,
        channel: channelMention,
        message_status: msgStatus,
        subscription: subText,
      })
    );
  }
  return replyText(
    t(lang, "twitch_created", {
      twitch: channelText,
      channel: channelMention,
      message: message ?? t(lang, "default_message"),
      subscription: subText,
    })
  );
}

async function handleRemove(
  env: Env,
  interaction: DiscordInteraction,
  platform: Platform
): Promise<Response> {
  if (!interaction.guild_id) {
    return replyText(t(localeToLanguage(interaction.locale), "error_guild_only"), true);
  }
  const guildId = interaction.guild_id;
  const lang = await getGuildLanguage(env.DB, guildId);
  const identifier = (getOption(interaction.data?.options, "channel") ?? "").trim();

  let targetChannelId: string | null = null;
  if (platform === "youtube") {
    targetChannelId = parseYoutubeChannelId(identifier);
  } else {
    if (/^\d+$/.test(identifier)) {
      const b = await getBroadcaster(env.DB, "twitch", identifier);
      if (b) targetChannelId = b.channel_id;
    }
    if (!targetChannelId) {
      const login = parseTwitchLogin(identifier);
      if (login) {
        const b = await env.DB.prepare(
          "SELECT channel_id FROM broadcasters WHERE platform = 'twitch' AND twitch_login = ?"
        )
          .bind(login)
          .first<{ channel_id: string }>();
        if (b) targetChannelId = b.channel_id;
      }
    }
  }

  if (!targetChannelId) {
    const regs = await listGuildRegistrations(env.DB, guildId, platform);
    const needle = identifier.toLowerCase();
    const matched = regs.filter(
      (r) => r.channelId === identifier || r.label.toLowerCase() === needle
    );
    if (matched.length > 1) {
      return replyText(t(lang, "error_ambiguous_name", { identifier }), true);
    }
    if (matched.length === 1) {
      targetChannelId = matched[0].channelId;
    }
  }

  if (!targetChannelId) {
    return replyText(t(lang, `error_remove_no_match_${platform}`, { identifier }), true);
  }

  const sub = await getGuildSubscription(env.DB, platform, targetChannelId, guildId);
  if (!sub) {
    return replyText(t(lang, "error_not_registered", { identifier: targetChannelId }), true);
  }

  const b = await getBroadcaster(env.DB, platform, targetChannelId);
  await env.DB.prepare("DELETE FROM subscriptions WHERE id = ?").bind(sub.id).run();
  const remaining = await countGuildChannels(env.DB, guildId);

  const displayName =
    b?.name && b.name !== UNKNOWN_NAME ? b.name : b?.twitch_login || targetChannelId;
  const suffix = b?.twitch_login ? ` (\`${b.twitch_login}\`)` : ` (\`${targetChannelId}\`)`;
  const label = `**${displayName}**${suffix}`;

  return replyText(
    t(lang, "removed", { label, remaining, max: maxChannels(env) })
  );
}

async function handleAutocomplete(
  env: Env,
  interaction: DiscordInteraction,
  platform: Platform
): Promise<Response> {
  if (!interaction.guild_id) {
    return jsonResponse({
      type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
      data: { choices: [] },
    });
  }
  const current = (getOption(interaction.data?.options, "channel") ?? "").toLowerCase();
  const rows = await listGuildRegistrations(env.DB, interaction.guild_id, platform);
  const choices = rows
    .filter((r) => !current || r.label.toLowerCase().includes(current))
    .slice(0, 25)
    .map((r) => ({ name: r.label.slice(0, 100), value: r.channelId }));

  return jsonResponse({
    type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
    data: { choices },
  });
}

export async function handleDiscordInteraction(
  env: Env,
  interaction: DiscordInteraction
): Promise<Response> {
  if (interaction.type === InteractionType.PING) {
    return jsonResponse({ type: InteractionResponseType.PONG });
  }

  const name = interaction.data?.name;
  if (interaction.type === InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE) {
    if (name === "remove_youtube") return handleAutocomplete(env, interaction, "youtube");
    if (name === "remove_twitch") return handleAutocomplete(env, interaction, "twitch");
  }

  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    if (name === "language") return handleLanguage(env, interaction);
    if (name === "add_youtube") return handleAddYoutube(env, interaction);
    if (name === "add_twitch") return handleAddTwitch(env, interaction);
    if (name === "remove_youtube") return handleRemove(env, interaction, "youtube");
    if (name === "remove_twitch") return handleRemove(env, interaction, "twitch");
  }

  return jsonResponse({ error: "Unsupported interaction" }, 400);
}
