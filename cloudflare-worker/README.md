# yt-haisin-bot Cloudflare Workers 移行版

ConoHa VPS（Docker Compose 7コンテナ）で常駐稼働していた配信通知Botを、**Cloudflare Workers 無料枠（月額 $0）** へ移行するための構成一式です。

## 構成の変更点

- **FastAPI (`main.py`)** → Cloudflare Workers + Hono (`/webhook/youtube`, `/webhook/twitch`)
- **PostgreSQL** → Cloudflare D1 (`schema.sql`)
- **Celery Worker + Redis** → Cloudflare Queues + KV
- **Celery Beat** → Cron Triggers（2分ごとのライブポーリング `*/2 * * * *`、毎時WebSub更新、毎時Twitch確認、日次クリーンアップ）
- **Discord Bot (`bot.py`)** → Discord HTTP Interactions (`/interactions`) ※常駐WebSocket不要
- **管理画面 (`admin_app.py`)** → 移行対象外（削除）

---

## セットアップ & 移行手順

### 1. Node.js / Wrangler の準備

このMacにNode.jsが未インストールの場合は先にインストールし、依存パッケージを入れます。

```bash
cd cloudflare-worker
npm install
npx wrangler login
```

### 2. D1・KV・Queue の作成

```bash
npx wrangler d1 create yt-haisin-db
npx wrangler kv namespace create CACHE
npx wrangler queues create yt-haisin-tasks
```

出力された `database_id` と KV の `id` を `wrangler.toml` の該当箇所へ貼り付けます。

### 3. D1 スキーマの適用と ConoHa データの移行

```bash
# テーブル作成
npx wrangler d1 execute yt-haisin-db --remote --file=schema.sql

# ConoHa側の PostgreSQL からデータをエクスポート（ConoHa上またはSSHトンネル経由で実行）
python3 scripts/migrate_pg_to_d1.py \
  --pg-url "postgresql://user:password@127.0.0.1:5432/youtube_bot_db" \
  --out migration_data.sql

# D1 へインポート
npx wrangler d1 execute yt-haisin-db --remote --file=migration_data.sql
```

### 4. シークレット（秘密鍵）の登録

```bash
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_APPLICATION_ID
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put YOUTUBE_API_KEY
npx wrangler secret put YOUTUBE_WEBHOOK_SECRET

# Twitch連携を使う場合
npx wrangler secret put TWITCH_CLIENT_ID
npx wrangler secret put TWITCH_CLIENT_SECRET
npx wrangler secret put TWITCH_WEBHOOK_SECRET
```

### 5. デプロイ & URL設定

```bash
npm run deploy
```

デプロイ後に表示される `https://yt-haisin-bot.<サブドメイン>.workers.dev` を確認し、以下を設定します。

1. `wrangler.toml` の `CALLBACK_URL` と `TWITCH_CALLBACK_URL` を実際のURLへ更新し、再度 `npm run deploy`
2. **Discord Developer Portal** → 対象アプリ → `General Information` → **Interactions Endpoint URL** に `https://yt-haisin-bot.<サブドメイン>.workers.dev/interactions` を設定して保存
3. スラッシュコマンドを登録（初回のみ）:
   ```bash
   DISCORD_APPLICATION_ID=あなたのAppID DISCORD_BOT_TOKEN=あなたのToken npm run register-commands
   ```

### 6. 動作確認と ConoHa VPS の停止

`npx wrangler tail` でリアルタイムログを確認し、Discord上で `/add_youtube` や配信通知が動作することを確認したら、ConoHa側の Docker コンテナを停止してください。
