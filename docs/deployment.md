# 本番配信

フロントエンドはNext.jsの静的エクスポートをCloudflare R2に保存し、R2バインディングを持つWorkerを経由して配信します。R2バケットを直接公開する必要はありません。

計測データは別の非公開R2バケット`yukimiru-readings`にAPIサーバーが保存します。履歴ページの取得先はWorkerの`GET /api/v1/history`です。Workerの`READINGS`バインディングでR2のオブジェクトを直接読み出し、Realtime SFUとWebRTC DataChannelで受信した新しい計測結果を合成します。Realtime SFUのApp Secretと計測用R2トークンの設定は[APIの本番運用手順](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/production.md)を参照してください。

履歴APIは`device_id`、`source`、任意の`start`・`end`（日本時間の日付）を受け付けます。1回の取得は最大100件（`limit`で1〜100件を指定可能）、容量は4MiBを目安に制限し、続きがある場合は`next`を返します。次のページは`next`の値を`cursor`に指定して取得します。R2オブジェクトはETag付きのキーでエッジキャッシュを利用します。

初回取得後は差分同期を使用します。初回の履歴とともに各オブジェクトのキー末尾・ETag（`entries`）を保持し、`sync=1`と表示範囲のリビジョンを送信します。WorkerはR2の一覧から変更を判定します。変更のない範囲は`unchanged`を返し、変更がある場合は最新の一覧を返します。ブラウザーは未取得またはETagの変わったキーだけを`keys`（カンマ区切り、最大100件）で取得し、遅れて到着した計測や表示範囲から外れた記録も反映します。

履歴画面は新しい順に最大1,000件ずつ取得し、その範囲でグラフ・集計・状態絞り込み・25件単位のページ送りを処理します。「さらに古い記録を表示」を選ぶと、表示範囲で最も古い`observed_at`を`before`（RFC 3339）に指定します。Workerはマイクロ秒精度のR2キーを使い、その計測より前の記録を同じ期間内で取得します。

## CloudflareとGitHubの設定

以下のリソースを用意します。

- R2のプライベートバケット`yukimiru-web-front`
- Worker`yukimiru-web-front`とカスタムドメイン`yukimiru.iy0306.com`、`api.yukimiru.iy0306.com`（Wranglerによる配備時に設定します）
- GitHub Actionsの`production`環境（`main`ブランチに限定）

GitHub Actionsの変数・環境シークレットには以下を設定します。

| 名前 | 種類 | 内容 |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | リポジトリ変数 | CloudflareのアカウントID |
| `CLOUDFLARE_API_TOKEN` | productionシークレット | 対象Workerの編集とカスタムドメインの管理に必要な権限を持つAPIトークン |
| `R2_ACCESS_KEY_ID` | productionシークレット | 対象バケットに限定したオブジェクト読み書き用R2トークンのアクセスキー |
| `R2_SECRET_ACCESS_KEY` | productionシークレット | 同トークンのシークレットキー |
| `NEXT_PUBLIC_DEVICE_ID` | リポジトリ変数 | 表示する機器ID（省略時は`roof-01`）。変更後は再ビルド・再配信が必要です。 |
| `NEXT_PUBLIC_SENTRY_DSN` | リポジトリ変数 | Sentryのフロントエンド用公開DSN |
| `NEXT_PUBLIC_DD_APPLICATION_ID` | リポジトリ変数 | Datadog RUMのアプリケーションID |
| `NEXT_PUBLIC_DD_CLIENT_TOKEN` | リポジトリ変数 | DatadogのRUM用クライアントトークン |
| `NEXT_PUBLIC_DD_SITE` | リポジトリ変数 | Datadogのサイト（例 `us5.datadoghq.com`） |

`NEXT_PUBLIC_`の変数は、Next.jsの静的ファイルに含まれます。公開できる値だけを設定してください。SentryとDatadogの認証用APIキーを入れないでください。

機器別のライブ配信に移行する際は、先に`POST /api/v1/realtime/session`で`device_id`を受け付けるAPIを配備します。旧APIはこの要求を拒否するため、更新にはSSEまたは定期取得が使われます。

本番APIは`https://api.yukimiru.iy0306.com`を使用し、CORSで`https://yukimiru.iy0306.com`からのアクセスを許可する必要があります。CloudflareのUniversal SSLでは多階層のAPIドメインをカバーできないため、APIドメインもWorkerのカスタムドメインとして設定します。WorkerはAPIホストへのリクエストだけを、Cloudflare Tunnelの第一階層のホスト`https://api-yukimiru.iy0306.com`に転送します。メソッド、パス、クエリ、ボディ、認証ヘッダーとCORS関連ヘッダーを維持し、応答をキャッシュしません。TunnelのオリジンへのHostヘッダーは`api.yukimiru.iy0306.com`に設定し、サーバー側のTraefikが処理します。

## 配信と復旧

GitHub ActionsはCIがすべて成功した`main`のビルドだけを配信します。ハッシュ付きの静的資産はR2の`assets/_next/static/`、HTMLなどのリリース別ファイルは`releases/<コミットSHA>/`に保存します。アップロードが成功した後にWorkerを再配備し、`RELEASE`変数を更新します。以前のリリースが参照する静的資産は削除しません。

Workerの切り替えはCloudflareのエッジに順次反映されるため、直後はHTTP 200でも前のリリースのファイルが返ることがあります。`scripts/verify-deployment.mjs`は本番のHTML、画面遷移用データ、WASM、OGP画像を同じビルドの出力と比較し、全ファイルが一致するまで5秒間隔で最大12回検証します。失敗箇所のURL、HTTPステータス、CF-Ray、内容が異なる場合は両方のSHA-256をCIログに記録します。配信先が収束しない場合も検証は失敗します。

直近の正常なWorkerデプロイに戻すには、Cloudflare Workersのデプロイ履歴から該当バージョンにロールバックします。R2にアップロードされた旧リリースのファイルが残っていることを確認してください。古いオブジェクトの保持期間は運用方針に合わせて決めます。

## テレメトリー

`instrumentation-client.ts`でSentryのBrowser SDKとDatadog Browser RUM SDKを初期化します。本番ではGitHubコミットのSHAをリリース識別子として送ります。Datadogはセッションリプレイとユーザー操作追跡を無効化し、プライバシーレベルを`mask`に設定しています。Sentryはアプリケーションのエラーと一部の性能トレースを収集します。

開発時には各公開変数が設定されている場合だけSDKを有効化します。本番への初回配信後は、サイトにアクセスしてDatadogのRUM Viewが作成されること、Sentryプロジェクトがアプリのイベントを受信できることを確認します。

### 履歴APIの503を調べる

履歴APIは応答ごとに1件の構造化ログを[Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)に出力します。複数の読み出しが並行して失敗した場合は、最初に検出した原因を記録します。R2のキー、計測本文、認証情報、例外のメッセージは出力しません。`wrangler.jsonc`では呼び出しログを無効にし、カーソルを含むクエリ文字列をマスクします。

1. Cloudflareの「Workers & Pages」で`yukimiru-web-front`の「Observability」を開きます。Query Builderで調査期間を指定し、`event`が`history_request`のログに絞ります。
2. `status`別に件数を集計します。空の履歴を含む正常応答は200、入力不正は400、メソッド不正は405です。503に絞って`stage`と`reason`別に件数を集計し、下表に従って調べます。
3. 個別の問い合わせでは発生時刻と応答の[`CF-Ray`](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-ray)を確認します。末尾の拠点コードを除いた16桁の値で`requestId`を検索します。Workerで有効な値を取得できなかった場合はUUIDを記録するため、発生時刻から絞り込みます。

| `stage` | `reason` | 確認すること |
| --- | --- | --- |
| `config` | `missing_binding` | 配備したWorkerの`READINGS`が計測用バケットに接続されているか確認します。 |
| `r2` | `list_failed`、`get_failed` | R2の障害情報と、一覧取得または個別取得の失敗が続いているかを確認します。期間指定時は最新値の取得も対象です。 |
| `r2` | `missing_object` | 一覧取得から個別取得までの間に削除や保存期間の満了がなかったか確認します。 |
| `decode` | `body_read_failed`、`invalid_json` | 本文の読み出し失敗とJSONの構文エラーを区別し、前者は再取得、後者は保存処理を確認します。 |
| `validate` | `invalid_reading` | 計測機器、種別、計測時刻が保存形式に合うか、権限のある環境で確認します。 |
| `internal` | `unexpected` | 直近のWorker変更を確認し、模擬データで再現します。 |
