# 本番配信

フロントエンドはNext.jsの静的エクスポートをWorkers Static Assetsとして配備します。通常の静的ファイルはWorkerの呼び出しやR2操作を消費せずに配信されます。公開のダッシュボード・天気・履歴は同一オリジンのWorkerを経由して本番のGo APIから取得します。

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

本番のビルドは `NEXT_PUBLIC_EDGE_API_URL` を設定し、WorkerのWebSocketを使用します。開発時または旧ビルドでは従来のRealtime/SSE経路を利用します。

本番APIは`https://api.yukimiru.iy0306.com`を使用し、CORSで`https://yukimiru.iy0306.com`からのアクセスを許可する必要があります。APIドメインはDNSのみのAレコードで本番VMの公開IPv4アドレスに向けます。HTTPSと証明書の更新はTraefikが担います。WorkerのカスタムドメインにAPIドメインを追加する必要はありません。

## 1万人規模の閲覧負荷対策

- `/api/v1/live` のWebSocketを機器とデータソース別に32個のDurable Objectへ分散します。1個の上限は512接続で、理論上の設定上限は16,384接続です。
- WebSocket Hibernation APIで接続を維持し、15秒間隔のpingを自動応答します。画面を開いた際の接続と切断後の再接続は分散したタイミングで行います。
- 接続中のシャードは60秒おきにリースを更新します。機器・ソース別のコーディネーターがGo APIから最新値を5秒間隔で取得し、内容に変更があったときだけ配信します。更新遅延はポーリング間隔とネットワーク・処理時間に依存します。
- 公開GETのみをエッジでキャッシュします。ダッシュボードは2秒、天気は30秒、履歴概要は5秒、履歴一覧は3秒です。Cache APIがミスした場合はルートごとに32個の読み取りリレーへ分散し、同一キーの取得を共有します。各リレーは並行2件まで上流へ取得し、超過時は429を返します。
- WebSocketが切断された場合も、画面の定期更新はエッジ経由で継続します。書き込みと旧Realtimeのシグナリングは引き続きGo APIに接続します。

10,000人規模を継続的に運用するには [Workers Paidプラン](https://developers.cloudflare.com/durable-objects/platform/pricing/) が必要です。Durable Objectsのリクエスト・実行時間・ストレージ使用量を監視してください。初回接続数、キャッシュミス数、ポーリング遅延、429/503およびオリジン応答時間で容量を判断します。

### ローカル比較

`npm run test:edge` はMiniflareの実際のWebSocketとDurable Objectsを使って64接続をCIで確認します。1万接続の比較は以下のコマンドで再現できます。`--fixture` はラズパイエミュレーターが生成したJSONを指定します。上流HTTPはローカルのモックで、`--origin` にループバック上のGo APIを指定することもできます。

```sh
node scripts/benchmark-edge.mjs --viewers 10000 --parallel 128 --fixture /tmp/readings.json
```

2026-12-22の試験では、初回閲覧にダッシュボード・天気・3回の旧シグナリングと、20%の閲覧者による履歴取得を想定しました。旧経路の上流HTTPは52,000回、新経路は104回（99.80%減）でした。実際に10,000接続を開いた状態から、全接続への更新配信を3.36秒で確認しました。旧SFUはモックで、128並列の接続確立時間は本番の容量・応答時間の測定値ではありません。

## 配信と復旧

GitHub ActionsはCIがすべて成功した`main`のビルドだけを配信します。`out/_next/static/`のハッシュ付き資産をR2の`assets/_next/static/`へ同期した後、`wrangler deploy`でWorkerと`out/`を一括配備します。通常の資産はStatic Assetsから直接配信し、現在の配備に存在しないハッシュ付き資産だけをR2から取得します。

Workerの切り替えはCloudflareのエッジに順次反映されるため、直後はHTTP 200でも前のリリースのファイルが返ることがあります。`scripts/verify-deployment.mjs`は本番のHTML、画面遷移用データ、WASM、OGP画像を同じビルドの出力と比較し、全ファイルが一致するまで5秒間隔で最大12回検証します。失敗箇所のURL、HTTPステータス、CF-Ray、内容が異なる場合は両方のSHA-256をCIログに記録します。配信先が収束しない場合も検証は失敗します。

直近の正常なWorkerデプロイに戻すには、Cloudflare Workersのデプロイ履歴から該当バージョンにロールバックします。Static AssetsとWorkerは同じバージョンで復元されます。移行前のバージョンに戻す場合に備え、既存のR2リリースファイルとハッシュ付き資産を保持します。

## テレメトリー

`instrumentation-client.ts`でSentryのBrowser SDKとDatadog Browser RUM SDKを初期化します。本番ではGitHubコミットのSHAをリリース識別子として送ります。Datadogはセッションリプレイとユーザー操作追跡を無効化し、プライバシーレベルを`mask`に設定しています。Sentryはアプリケーションのエラーと一部の性能トレースを収集します。

開発時には各公開変数が設定されている場合だけSDKを有効化します。本番への初回配信後は、サイトにアクセスしてDatadogのRUM Viewが作成されること、Sentryプロジェクトがアプリのイベントを受信できることを確認します。

### 履歴APIの503を調べる

本番VMのTraefikアクセスログとGo APIのログを確認します。`/healthz`で接続とTLSを確認し、履歴の503が続く場合はMariaDBの疎通とバックエンドのログを調べます。詳細は[APIの本番運用手順](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/production.md)を参照してください。

旧R2履歴の互換性テストは`tests/history/wrangler.jsonc`のローカルWorkerで実行します。
