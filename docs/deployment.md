# 本番配信

フロントエンドはNext.jsの静的エクスポートをWorkers Static Assetsとして配備します。通常の静的ファイルはWorkerの呼び出しやR2操作を消費せずに配信されます。トップページはWorkerでHTMLとMarkdownを切り替え、どちらの実体も同じリリースのStatic Assetsから返します。HTMLは既存の`noindex`を保持します。APIと履歴はブラウザーから本番のGo APIへ直接リクエストします。

履歴ページは本番Go APIの `GET /api/v1/history/view` を使用します。選択期間・項目・取得状態を指定し、一覧は25件単位、グラフは時間区間ごと（最大256区間）の集約結果を取得します。全件の有効・欠測件数・最小値・最大値を保持し、欠測を含む区間はグラフの線を接続しません。

初回取得後はリビジョンと区間幅を指定し、変更された区間だけを同期します。一覧を過去ページで閲覧している間はリビジョンを確認し、最新の計測が到着した場合には先頭への更新操作を表示します。旧APIを利用する環境では既存の履歴取得方式に切り替えます。バックエンド仕様は[APIのドキュメント](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/api.md)を参照してください。

## CloudflareとGitHubの設定

以下のリソースを用意します。

- R2のプライベートバケット`yukimiru-web-front`（旧ページ向けのハッシュ付き資産のフォールバック）
- Worker`yukimiru-web-front`とカスタムドメイン`yukimiru.iy0306.com`（Wranglerによる配備時に設定します）
- GitHub Actionsの`production`環境（`main`ブランチに限定）

GitHub Actionsの変数・環境シークレットには以下を設定します。

| 名前 | 種類 | 内容 |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | リポジトリ変数 | CloudflareのアカウントID |
| `CLOUDFLARE_API_TOKEN` | productionシークレット | 対象Workerの編集とカスタムドメインの管理に必要な権限を持つAPIトークン |
| `R2_ACCESS_KEY_ID` | productionシークレット | ハッシュ付き資産のフォールバック用R2トークンのアクセスキー |
| `R2_SECRET_ACCESS_KEY` | productionシークレット | 同トークンのシークレットキー |
| `NEXT_PUBLIC_DEVICE_ID` | リポジトリ変数 | 表示する機器ID（省略時は`roof-01`）。変更後は再ビルド・再配信が必要です。 |
| `NEXT_PUBLIC_SENTRY_DSN` | リポジトリ変数 | Sentryのフロントエンド用公開DSN |
| `NEXT_PUBLIC_DD_APPLICATION_ID` | リポジトリ変数 | Datadog RUMのアプリケーションID |
| `NEXT_PUBLIC_DD_CLIENT_TOKEN` | リポジトリ変数 | DatadogのRUM用クライアントトークン |
| `NEXT_PUBLIC_DD_SITE` | リポジトリ変数 | Datadogのサイト（例 `us5.datadoghq.com`） |

`NEXT_PUBLIC_`の変数は、Next.jsの静的ファイルに含まれます。公開できる値だけを設定してください。SentryとDatadogの認証用APIキーを入れないでください。

機器別のライブ配信に移行する際は、先に`POST /api/v1/realtime/session`で`device_id`を受け付けるAPIを配備します。旧APIはこの要求を拒否するため、更新にはSSEまたは定期取得が使われます。

本番APIは`https://api.yukimiru.iy0306.com`を使用し、CORSで`https://yukimiru.iy0306.com`からのアクセスを許可する必要があります。APIドメインはDNSのみのAレコードで本番VMの公開IPv4アドレスに向けます。HTTPSと証明書の更新はTraefikが担います。WorkerのカスタムドメインにAPIドメインを追加する必要はありません。

## 配信と復旧

GitHub ActionsはCIがすべて成功した`main`のビルドだけを配信します。`out/_next/static/`のハッシュ付き資産をR2の`assets/_next/static/`へ同期した後、`wrangler deploy`でWorkerと`out/`を一括配備します。通常の資産はStatic Assetsから直接配信し、現在の配備に存在しないハッシュ付き資産だけをR2から取得します。

Workerの切り替えはCloudflareのエッジに順次反映されるため、直後はHTTP 200でも前のリリースのファイルが返ることがあります。`scripts/verify-deployment.mjs`は本番のHTML、画面遷移用データ、WASM、OGP画像を同じビルドの出力と比較し、全ファイルが一致するまで5秒間隔で最大12回検証します。失敗箇所のURL、HTTPステータス、CF-Ray、内容が異なる場合は両方のSHA-256をCIログに記録します。配信先が収束しない場合も検証は失敗します。

直近の正常なWorkerデプロイに戻すには、Cloudflare Workersのデプロイ履歴から該当バージョンにロールバックします。Static AssetsとWorkerは同じバージョンで復元されます。移行前のバージョンに戻す場合に備え、既存のR2リリースファイルとハッシュ付き資産を保持します。

## テレメトリー

`instrumentation-client.ts`でSentryのBrowser SDKとDatadog Browser RUM SDKを初期化します。本番ではGitHubコミットのSHAをリリース識別子として送ります。Datadogはセッションリプレイとユーザー操作追跡を無効化し、プライバシーレベルを`mask`に設定しています。Sentryはアプリケーションのエラーと一部の性能トレースを収集します。

開発時には各公開変数が設定されている場合だけSDKを有効化します。本番への初回配信後は、サイトにアクセスしてDatadogのRUM Viewが作成されること、Sentryプロジェクトがアプリのイベントを受信できることを確認します。

### 履歴APIの503を調べる

本番VMのTraefikアクセスログとGo APIのログを確認します。`/healthz`で接続とTLSを確認し、履歴の503が続く場合はMariaDBの疎通とバックエンドのログを調べます。詳細は[APIの本番運用手順](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/production.md)を参照してください。

旧R2履歴の互換性テストは`tests/history/wrangler.jsonc`のローカルWorkerで実行します。本番のStatic Assets Workerは履歴APIを処理しません。
