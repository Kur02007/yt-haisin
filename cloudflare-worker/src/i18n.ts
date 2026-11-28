import { LanguageCode } from "./types";

export const DEFAULT_LANGUAGE: LanguageCode = "ja";

export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  ja: "日本語",
  en: "English",
  ko: "한국어",
  zh: "中文",
};

type MessageMap = Record<string, Partial<Record<LanguageCode, string>> & { ja?: string }>;

export const MESSAGES: MessageMap = {
  language_set: {
    ja: "🌐 このサーバーの言語を **日本語** に設定しました。",
    en: "🌐 This server's language has been set to **English**.",
    ko: "🌐 이 서버의 언어를 **한국어**로 설정했습니다.",
    zh: "🌐 已将本服务器的语言设置为 **中文**。",
  },
  this_channel: { ja: "このチャンネル", en: "this channel", ko: "이 채널", zh: "此频道" },
  youtube_created: {
    ja: "✅ **新規登録しました！**\nID: `{youtube_id}`\n通知先: {channel}\nメッセージ: `{message}`",
    en: "✅ **Registered!**\nID: `{youtube_id}`\nNotify in: {channel}\nMessage: `{message}`",
    ko: "✅ **새로 등록했습니다!**\nID: `{youtube_id}`\n알림 채널: {channel}\n메시지: `{message}`",
    zh: "✅ **已新增登记！**\nID: `{youtube_id}`\n通知频道: {channel}\n消息: `{message}`",
  },
  default_message: { ja: "デフォルト設定", en: "Default", ko: "기본 설정", zh: "默认设置" },
  youtube_updated: {
    ja: "🔄 **設定を更新しました！**\n通知先: {channel}\n{message_status}",
    en: "🔄 **Settings updated!**\nNotify in: {channel}\n{message_status}",
    ko: "🔄 **설정을 업데이트했습니다!**\n알림 채널: {channel}\n{message_status}",
    zh: "🔄 **设置已更新！**\n通知频道: {channel}\n{message_status}",
  },
  message_set: { ja: "設定: `{message}`", en: "Message: `{message}`", ko: "메시지: `{message}`", zh: "消息: `{message}`" },
  message_unchanged: { ja: "メッセージ変更なし", en: "Message unchanged", ko: "메시지 변경 없음", zh: "消息未更改" },
  system_error: {
    ja: "❌ システム内部エラーが発生しました。時間をおいて再度お試しください。",
    en: "❌ An internal error occurred. Please try again later.",
    ko: "❌ 시스템 내부 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
    zh: "❌ 发生系统内部错误，请稍后再试。",
  },
  unknown_error: { ja: "❌ エラー: {error}", en: "❌ Error: {error}", ko: "❌ 오류: {error}", zh: "❌ 错误: {error}" },
  error_invalid_input: {
    ja: "❌ YouTubeのチャンネルID（UCから始まる24文字）、チャンネルURL、またはハンドルURLを指定してください。",
    en: "❌ Please specify a YouTube channel ID (24 characters starting with UC), channel URL, or handle URL.",
    ko: "❌ YouTube 채널 ID(UC로 시작하는 24자), 채널 URL 또는 핸들 URL을 입력해 주세요.",
    zh: "❌ 请输入 YouTube 频道 ID（以 UC 开头的 24 个字符）、频道 URL 或账号 URL。",
  },
  error_not_found: {
    ja: "❌ YouTubeチャンネル「@{handle}」が見つかりません。ハンドルを確認してください。",
    en: "❌ YouTube channel \"@{handle}\" was not found.",
    ko: "❌ YouTube 채널 \"@{handle}\"을(를) 찾을 수 없습니다.",
    zh: "❌ 找不到 YouTube 频道「@{handle}」。",
  },
  error_not_configured: {
    ja: "❌ YOUTUBE_API_KEY が未設定のためハンドルURLを解決できません。",
    en: "❌ YOUTUBE_API_KEY is not set.",
    ko: "❌ YOUTUBE_API_KEY가 설정되어 있지 않습니다.",
    zh: "❌ 未设置 YOUTUBE_API_KEY。",
  },
  error_quota_exceeded: {
    ja: "❌ YouTube APIの利用上限に達しました。時間をおいて再度お試しください。",
    en: "❌ YouTube API quota exceeded. Please try again later.",
    ko: "❌ YouTube API 사용 한도에 도달했습니다.",
    zh: "❌ 已达到 YouTube API 使用上限。",
  },
  error_guild_limit_reached: {
    ja: "❌ このサーバーで登録できるチャンネルは{max}個までです（YouTube・Twitch合計）。",
    en: "❌ This server has reached the limit of {max} channels (YouTube + Twitch).",
    ko: "❌ 이 서버의 등록 한도({max}개)에 도달했습니다.",
    zh: "❌ 本服务器已达到登记上限（{max} 个）。",
  },
  error_lookup_failed: {
    ja: "❌ YouTubeチャンネルの確認に失敗しました（{code}）。",
    en: "❌ Failed to verify the YouTube channel ({code}).",
    ko: "❌ YouTube 채널 확인에 실패했습니다({code}).",
    zh: "❌ YouTube 频道验证失败（{code}）。",
  },
  unexpected_error: {
    ja: "❌ 予期しないエラーが発生しました。",
    en: "❌ An unexpected error occurred.",
    ko: "❌ 예기치 않은 오류가 발생했습니다.",
    zh: "❌ 发生意外错误。",
  },
  twitch_unchanged: {
    ja: "ℹ️ **このサーバーでは既に登録済みです**\n{twitch}\n通知先: {channel}{subscription}",
    en: "ℹ️ **Already registered in this server**\n{twitch}\nNotify in: {channel}{subscription}",
    ko: "ℹ️ **이 서버에 이미 등록되어 있습니다**\n{twitch}\n알림 채널: {channel}{subscription}",
    zh: "ℹ️ **本服务器已登记过此频道**\n{twitch}\n通知频道: {channel}{subscription}",
  },
  twitch_updated: {
    ja: "🔄 **設定を更新しました！**\n{twitch}\n通知先: {channel}\n{message_status}{subscription}",
    en: "🔄 **Settings updated!**\n{twitch}\nNotify in: {channel}\n{message_status}{subscription}",
    ko: "🔄 **설정을 업데이트했습니다!**\n{twitch}\n알림 채널: {channel}\n{message_status}{subscription}",
    zh: "🔄 **设置已更新！**\n{twitch}\n通知频道: {channel}\n{message_status}{subscription}",
  },
  twitch_created: {
    ja: "✅ **Twitchチャンネルを新規登録しました！**\n{twitch}\n通知先: {channel}\nメッセージ: `{message}`{subscription}",
    en: "✅ **Twitch channel registered!**\n{twitch}\nNotify in: {channel}\nMessage: `{message}`{subscription}",
    ko: "✅ **Twitch 채널을 새로 등록했습니다!**\n{twitch}\n알림 채널: {channel}\n메시지: `{message}`{subscription}",
    zh: "✅ **已新增登记 Twitch 频道！**\n{twitch}\n通知频道: {channel}\n消息: `{message}`{subscription}",
  },
  eventsub_enabled: { ja: "📡 EventSub購読: 有効", en: "📡 EventSub subscription: enabled", ko: "📡 EventSub 구독: 활성", zh: "📡 EventSub 订阅: 已启用" },
  eventsub_failed: {
    ja: "⚠️ 登録は保存しましたが、EventSub購読の作成に失敗しました（{reason}）。",
    en: "⚠️ Saved, but creating EventSub subscription failed ({reason}).",
    ko: "⚠️ 등록은 저장되었지만 EventSub 구독 생성에 실패했습니다({reason}).",
    zh: "⚠️ 登记已保存，但创建 EventSub 订阅失败（{reason}）。",
  },
  removed: {
    ja: "🗑️ **通知登録を削除しました**\n{label}\nこのサーバーの登録: {remaining}/{max}",
    en: "🗑️ **Notification removed**\n{label}\nRegistrations in this server: {remaining}/{max}",
    ko: "🗑️ **알림 등록을 삭제했습니다**\n{label}\n이 서버의 등록: {remaining}/{max}",
    zh: "🗑️ **已删除通知登记**\n{label}\n本服务器的登记: {remaining}/{max}",
  },
  error_twitch_invalid_input: {
    ja: "❌ Twitchのチャンネル名またはURLを指定してください。",
    en: "❌ Please specify a Twitch channel name or URL.",
    ko: "❌ Twitch 채널 이름 또는 URL을 입력해 주세요.",
    zh: "❌ 请输入 Twitch 频道名称或 URL。",
  },
  error_twitch_not_found: {
    ja: "❌ Twitchチャンネル「{login}」が見つかりません。",
    en: "❌ Twitch channel \"{login}\" was not found.",
    ko: "❌ Twitch 채널 \"{login}\"을(를) 찾을 수 없습니다.",
    zh: "❌ 找不到 Twitch 频道「{login}」。",
  },
  error_twitch_api: {
    ja: "❌ Twitchチャンネルの確認に失敗しました（{code}）。",
    en: "❌ Failed to verify the Twitch channel ({code}).",
    ko: "❌ Twitch 채널 확인에 실패했습니다({code}).",
    zh: "❌ Twitch 频道验证失败（{code}）。",
  },
  error_twitch_not_configured: {
    ja: "❌ Twitch連携が未設定です（{code}）。",
    en: "❌ Twitch integration is not configured ({code}).",
    ko: "❌ Twitch 연동 설정이 올바르지 않습니다({code}).",
    zh: "❌ Twitch 集成未正确配置（{code}）。",
  },
  error_remove_no_match_youtube: {
    ja: "❌ 「{identifier}」に一致する登録が見つかりません。",
    en: "❌ No registration matches \"{identifier}\".",
    ko: "❌ \"{identifier}\"와(과) 일치하는 등록이 없습니다.",
    zh: "❌ 找不到与「{identifier}」匹配的登记。",
  },
  error_remove_no_match_twitch: {
    ja: "❌ 「{identifier}」に一致する登録が見つかりません。",
    en: "❌ No registration matches \"{identifier}\".",
    ko: "❌ \"{identifier}\"와(과) 일치하는 등록이 없습니다.",
    zh: "❌ 找不到与「{identifier}」匹配的登记。",
  },
  error_not_registered: {
    ja: "❌ このサーバーには登録されていないチャンネルです（{identifier}）。",
    en: "❌ This channel is not registered in this server ({identifier}).",
    ko: "❌ 이 서버에 등록되지 않은 채널입니다({identifier}).",
    zh: "❌ 本服务器未登记此频道（{identifier}）。",
  },
  error_ambiguous_name: {
    ja: "❌ 「{identifier}」に一致する登録が複数あります。候補から選び直してください。",
    en: "❌ Multiple registrations match \"{identifier}\".",
    ko: "❌ \"{identifier}\"와(과) 일치하는 등록이 여러 개 있습니다.",
    zh: "❌ 有多个登记与「{identifier}」匹配。",
  },
  error_guild_only: {
    ja: "❌ このコマンドはサーバー内で実行してください。",
    en: "❌ Please run this command in a server.",
    ko: "❌ 이 명령어는 서버 안에서 실행해 주세요.",
    zh: "❌ 请在服务器内使用此命令。",
  },
  members_only_followup: {
    ja: "🔒 追記：さきほどの **{name}** の配信は**メンバー限定**の可能性があります(自動判定・非公式シグナルによる推測です)。\n{link}",
    en: "🔒 Update: **{name}**'s stream above may be **members-only**.\n{link}",
    ko: "🔒 추가: 방금 전 **{name}** 님의 방송은 **멤버십 전용**일 수 있습니다.\n{link}",
    zh: "🔒 补充：刚才 **{name}** 的直播可能是**会员限定**。\n{link}",
  },
  archive_title_prefix: { ja: "【アーカイブ】", en: "[Archive] ", ko: "[다시보기] ", zh: "【回放】" },
  archive_duration: { ja: "配信時間", en: "Duration", ko: "방송 시간", zh: "直播时长" },
  archive_ended: { ja: "・配信終了", en: " · Stream ended", ko: " · 방송 종료", zh: "・直播已结束" },
  notify_live: {
    ja: "🔴{lock} **{name}** が{kind}を開始しました！",
    en: "🔴{lock} **{name}** has started a {kind}!",
    ko: "🔴{lock} **{name}** 님이 {kind}을 시작했습니다!",
    zh: "🔴{lock} **{name}** 开始了{kind}！",
  },
  notify_upcoming: {
    ja: "📅{lock} **{name}** の{kind}が **{time}** から始まる予定です！",
    en: "📅{lock} **{name}**'s {kind} is scheduled to start at **{time}**!",
    ko: "📅{lock} **{name}** 님의 {kind}이 **{time}**부터 시작될 예정입니다!",
    zh: "📅{lock} **{name}** 的{kind}预定于 **{time}** 开始！",
  },
  notify_premiere_upcoming: {
    ja: "🎬{lock} **{name}** の{kind}が **{time}** から始まります！",
    en: "🎬{lock} **{name}**'s {kind} starts at **{time}**!",
    ko: "🎬{lock} **{name}** 님의 {kind}가 **{time}**부터 시작됩니다!",
    zh: "🎬{lock} **{name}** 的{kind}将于 **{time}** 开始！",
  },
  notify_premiere_live: {
    ja: "🎬{lock} **{name}** の{kind}が始まりました！",
    en: "🎬{lock} **{name}**'s {kind} has started!",
    ko: "🎬{lock} **{name}** 님의 {kind}가 시작되었습니다!",
    zh: "🎬{lock} **{name}** 的{kind}开始了！",
  },
  notify_video: {
    ja: "📹{lock} **{name}** が{kind}を投稿しました！",
    en: "📹{lock} **{name}** has uploaded a new {kind}!",
    ko: "📹{lock} **{name}** 님이 {kind}을 올렸습니다!",
    zh: "📹{lock} **{name}** 发布了{kind}！",
  },
  kind_live: { ja: "配信", en: "live stream", ko: "라이브 방송", zh: "直播" },
  kind_live_members: { ja: "メンバー限定配信", en: "members-only live stream", ko: "멤버십 전용 방송", zh: "会员限定直播" },
  kind_video: { ja: "動画", en: "video", ko: "동영상", zh: "视频" },
  kind_video_members: { ja: "メンバー限定動画", en: "members-only video", ko: "멤버십 전용 동영상", zh: "会员限定视频" },
  kind_premiere: { ja: "プレミア公開", en: "premiere", ko: "최초 공개", zh: "首映" },
  kind_premiere_members: { ja: "メンバー限定プレミア公開", en: "members-only premiere", ko: "멤버십 전용 최초 공개", zh: "会员限定首映" },
};

export function normalizeLanguage(lang: string | null | undefined): LanguageCode {
  if (lang === "ja" || lang === "en" || lang === "ko" || lang === "zh") {
    return lang;
  }
  return DEFAULT_LANGUAGE;
}

export function t(
  language: string | null | undefined,
  key: string,
  params?: Record<string, string | number>
): string {
  const entry = MESSAGES[key];
  if (!entry) return key;
  const lang = normalizeLanguage(language);
  let text = entry[lang] ?? entry.ja ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}
