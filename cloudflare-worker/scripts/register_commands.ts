/**
 * Discord スラッシュコマンドをグローバル登録するスクリプト。
 *
 * 実行例:
 *   DISCORD_APPLICATION_ID=... DISCORD_BOT_TOKEN=... npm run register-commands
 */

declare const process: {
  env: Record<string, string | undefined>;
  exit(code?: number): never;
};

const appId = process.env.DISCORD_APPLICATION_ID;
const botToken = process.env.DISCORD_BOT_TOKEN;

if (!appId || !botToken) {
  console.error("エラー: DISCORD_APPLICATION_ID と DISCORD_BOT_TOKEN を設定してください。");
  process.exit(1);
}

const commands = [
  {
    name: "language",
    description: "Botの応答・通知の言語を設定します",
    description_localizations: {
      "en-US": "Set the language for bot replies and notifications",
      "en-GB": "Set the language for bot replies and notifications",
      ko: "봇의 응답 및 알림 언어를 설정합니다",
      "zh-CN": "设置机器人回复和通知的语言",
      "zh-TW": "设置机器人回复和通知的语言",
    },
    dm_permission: false,
    options: [
      {
        type: 3,
        name: "language",
        description: "言語",
        description_localizations: {
          "en-US": "Language",
          "en-GB": "Language",
          ko: "언어",
          "zh-CN": "语言",
          "zh-TW": "语言",
        },
        required: true,
        choices: [
          { name: "日本語 (ja)", value: "ja" },
          { name: "English (en)", value: "en" },
          { name: "한국어 (ko)", value: "ko" },
          { name: "中文 (zh)", value: "zh" },
        ],
      },
    ],
  },
  {
    name: "add_youtube",
    description: "YouTubeチャンネルの通知を登録・更新します",
    description_localizations: {
      "en-US": "Register or update notifications for a YouTube channel",
      "en-GB": "Register or update notifications for a YouTube channel",
      ko: "YouTube 채널 알림을 등록하거나 업데이트합니다",
      "zh-CN": "登记或更新 YouTube 频道的通知",
      "zh-TW": "登记或更新 YouTube 频道的通知",
    },
    dm_permission: false,
    options: [
      {
        type: 3,
        name: "url",
        description: "チャンネルURL・ハンドルURL(@name)・チャンネルID",
        description_localizations: {
          "en-US": "Channel URL, handle URL (@name), or channel ID",
          "en-GB": "Channel URL, handle URL (@name), or channel ID",
          ko: "채널 URL, 핸들 URL(@name) 또는 채널 ID",
          "zh-CN": "频道 URL、账号 URL（@name）或频道 ID",
          "zh-TW": "频道 URL、账号 URL（@name）或频道 ID",
        },
        required: true,
      },
      {
        type: 7,
        name: "channel",
        description: "通知先チャンネル",
        description_localizations: {
          "en-US": "Channel to post notifications in",
          "en-GB": "Channel to post notifications in",
          ko: "알림을 보낼 채널",
          "zh-CN": "发送通知的频道",
          "zh-TW": "发送通知的频道",
        },
        channel_types: [0, 5],
        required: false,
      },
      {
        type: 3,
        name: "message",
        description: "通知メッセージ",
        description_localizations: {
          "en-US": "Notification message",
          "en-GB": "Notification message",
          ko: "알림 메시지",
          "zh-CN": "通知消息",
          "zh-TW": "通知消息",
        },
        required: false,
      },
    ],
  },
  {
    name: "add_twitch",
    description: "Twitchを追加：Twitchチャンネルの配信開始通知を登録・更新します",
    description_localizations: {
      "en-US": "Add Twitch: register or update go-live notifications for a Twitch channel",
      "en-GB": "Add Twitch: register or update go-live notifications for a Twitch channel",
      ko: "Twitch 추가: Twitch 채널의 방송 시작 알림을 등록하거나 업데이트합니다",
      "zh-CN": "添加 Twitch：登记或更新 Twitch 频道的开播通知",
      "zh-TW": "添加 Twitch：登记或更新 Twitch 频道的开播通知",
    },
    dm_permission: false,
    options: [
      {
        type: 3,
        name: "url",
        description: "TwitchのチャンネルURLまたはチャンネル名",
        description_localizations: {
          "en-US": "Twitch channel URL or channel name",
          "en-GB": "Twitch channel URL or channel name",
          ko: "Twitch 채널 URL 또는 채널 이름",
          "zh-CN": "Twitch 频道 URL 或频道名称",
          "zh-TW": "Twitch 频道 URL 或频道名称",
        },
        required: true,
      },
      {
        type: 7,
        name: "channel",
        description: "通知先チャンネル",
        channel_types: [0, 5],
        required: false,
      },
      {
        type: 3,
        name: "message",
        description: "通知メッセージ",
        required: false,
      },
    ],
  },
  {
    name: "remove_youtube",
    description: "YouTubeチャンネルの通知登録をこのサーバーから削除します",
    description_localizations: {
      "en-US": "Remove a YouTube channel's notifications from this server",
      "en-GB": "Remove a YouTube channel's notifications from this server",
      ko: "이 서버에서 YouTube 채널 알림 등록을 삭제합니다",
      "zh-CN": "从本服务器删除 YouTube 频道的通知登记",
      "zh-TW": "从本服务器删除 YouTube 频道的通知登记",
    },
    dm_permission: false,
    options: [
      {
        type: 3,
        name: "channel",
        description: "登録済みチャンネル（候補から選択、またはチャンネルID・URL）",
        required: true,
        autocomplete: true,
      },
    ],
  },
  {
    name: "remove_twitch",
    description: "Twitchチャンネルの通知登録をこのサーバーから削除します",
    description_localizations: {
      "en-US": "Remove a Twitch channel's notifications from this server",
      "en-GB": "Remove a Twitch channel's notifications from this server",
      ko: "이 서버에서 Twitch 채널 알림 등록을 삭제합니다",
      "zh-CN": "从本服务器删除 Twitch 频道的通知登记",
      "zh-TW": "从本服务器删除 Twitch 频道的通知登记",
    },
    dm_permission: false,
    options: [
      {
        type: 3,
        name: "channel",
        description: "登録済みチャンネル（候補から選択、またはチャンネル名・URL）",
        required: true,
        autocomplete: true,
      },
    ],
  },
];

async function main() {
  const resp = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
    method: "PUT",
    headers: {
      Authorization: `Bot ${botToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
  });

  if (!resp.ok) {
    console.error("登録失敗:", resp.status, await resp.text());
    process.exit(1);
  }
  const data = (await resp.json()) as Array<{ name: string }>;
  console.log("登録完了:", data.map((c) => `/${c.name}`).join(", "));
}

main();
