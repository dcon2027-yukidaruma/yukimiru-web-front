# 本番配信

フロントエンドはNext.jsの静的エクスポートをCloudflare R2に保存し、R2バインディングを持つWorkerを経由して配信します。R2バケットを直接公開する必要はありません。

計測データは別の非公開R2バケット`yukimiru-readings`にAPIサーバーが保存します。履歴ページの取得先はWorkerの`GET /api/v1/history`です。Workerの`READINGS`バインディングでR2のオブジェクトを直接読み出し、Realtime SFUとWebRTC DataChannelで受信した新しい計測結果を合成します。Realtime SFUのApp Secretと計測用R2トークンの設定は[APIの本番運用手順](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/production.md)を参照してください。

履歴APIは`device_id`、`source`、任意の`start`・`end`（日本時間の日付）を受け付けます。1回の取得は最大100件と4MiBを目安に制限し、続きがある場合は`next`を返します。取得済み範囲の続きは`cursor`で取得します。オブジェクトのキーは計測時刻の降順で並ぶため、数値オフセットでページ送りする必要がありません。履歴画面は指定期間の最大1,000件をまとめ、グラフ・集計・状態絞り込み・25件単位の番号付きページネーションをブラウザーで処理します。日付単位の絞り込みができ、1日だけで1,000件を超える場合、その日の古い観測を取得するには履歴APIのカーソルを使用します。R2オブジェクトはETag付きのキーでエッジキャッシュを利用します。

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
| `NEXT_PUBLIC_SENTRY_DSN` | リポジトリ変数 | Sentryのフロントエンド用公開DSN |
| `NEXT_PUBLIC_DD_APPLICATION_ID` | リポジトリ変数 | Datadog RUMのアプリケーションID |
| `NEXT_PUBLIC_DD_CLIENT_TOKEN` | リポジトリ変数 | DatadogのRUM用クライアントトークン |
| `NEXT_PUBLIC_DD_SITE` | リポジトリ変数 | Datadogのサイト（例 `us5.datadoghq.com`） |

`NEXT_PUBLIC_`の変数は、Next.jsの静的ファイルに含まれます。公開できる値だけを設定してください。SentryとDatadogの認証用APIキーを入れないでください。

本番APIは`https://api.yukimiru.iy0306.com`を使用し、CORSで`https://yukimiru.iy0306.com`からのアクセスを許可する必要があります。CloudflareのUniversal SSLでは多階層のAPIドメインをカバーできないため、APIドメインもWorkerのカスタムドメインとして設定します。WorkerはAPIホストへのリクエストだけを、Cloudflare Tunnelの第一階層のホスト`https://api-yukimiru.iy0306.com`に転送します。メソッド、パス、クエリ、ボディ、認証ヘッダーとCORS関連ヘッダーを維持し、応答をキャッシュしません。TunnelのオリジンへのHostヘッダーは`api.yukimiru.iy0306.com`に設定し、サーバー側のTraefikが処理します。

## 配信と復旧

GitHub ActionsはCIがすべて成功した`main`のビルドだけを配信します。ハッシュ付きの静的資産はR2の`assets/_next/static/`、HTMLなどのリリース別ファイルは`releases/<コミットSHA>/`に保存します。アップロードが成功した後にWorkerを再配備し、`RELEASE`変数を更新します。以前のリリースが参照する静的資産は削除しません。

Workerの切り替えはCloudflareのエッジに順次反映されるため、直後はHTTP 200でも前のリリースのファイルが返ることがあります。`scripts/verify-deployment.mjs`は本番のHTML、画面遷移用データ、WASM、OGP画像を同じビルドの出力と比較し、全ファイルが一致するまで5秒間隔で最大12回検証します。失敗箇所のURL、HTTPステータス、CF-Ray、内容が異なる場合は両方のSHA-256をCIログに記録します。配信先が収束しない場合も検証は失敗します。

直近の正常なWorkerデプロイに戻すには、Cloudflare Workersのデプロイ履歴から該当バージョンにロールバックします。R2にアップロードされた旧リリースのファイルが残っていることを確認してください。古いオブジェクトの保持期間は運用方針に合わせて決めます。

## テレメトリー

`instrumentation-client.ts`でSentryのBrowser SDKとDatadog Browser RUM SDKを初期化します。本番ではGitHubコミットのSHAをリリース識別子として送ります。Datadogはセッションリプレイとユーザー操作追跡を無効化し、プライバシーレベルを`mask`に設定しています。Sentryはアプリケーションのエラーと一部の性能トレースを収集します。

開発時には各公開変数が設定されている場合だけSDKを有効化します。本番への初回配信後は、サイトにアクセスしてDatadogのRUM Viewが作成されること、Sentryプロジェクトがアプリのイベントを受信できることを確認します。
