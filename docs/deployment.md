# 本番配信

フロントエンドはNext.jsの静的エクスポートをCloudflare R2に保存し、R2バインディングを持つWorkerを経由して配信します。R2バケットを直接公開する必要はありません。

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

直近の正常なWorkerデプロイに戻すには、Cloudflare Workersのデプロイ履歴から該当バージョンにロールバックします。R2にアップロードされた旧リリースのファイルが残っていることを確認してください。古いオブジェクトの保持期間は運用方針に合わせて決めます。

## テレメトリー

`instrumentation-client.ts`でSentryのBrowser SDKとDatadog Browser RUM SDKを初期化します。本番ではGitHubコミットのSHAをリリース識別子として送ります。Datadogはセッションリプレイとユーザー操作追跡を無効化し、プライバシーレベルを`mask`に設定しています。Sentryはアプリケーションのエラーと一部の性能トレースを収集します。

開発時には各公開変数が設定されている場合だけSDKを有効化します。本番への初回配信後は、サイトにアクセスしてDatadogのRUM Viewが作成されること、Sentryプロジェクトがアプリのイベントを受信できることを確認します。
