# yukimiru-web-front

屋根雪のセンサー計測値、除雪候補日、計測履歴を表示するユキミルのWebアプリです。Next.jsの静的エクスポートを使用します。ログインは不要です。

## ローカル開発

Node.js 24.15以上とnpmを使います。`nvm`を使用する場合は`nvm use`でこのリポジトリの指定バージョンに切り替えます。

```bash
npm ci
cp .env.example .env.local
npm run dev
```

[http://127.0.0.1:3000/](http://127.0.0.1:3000/)を開きます。APIは既定で`http://127.0.0.1:8080`に接続します。Golang API、MariaDB、Redis、Traefikの起動とエミュレーターデータの送信は[ローカルデモ手順](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/demo.md)を参照してください。

APIのURLを変更するには、`.env.local`の`NEXT_PUBLIC_API_URL`を編集します。ブラウザーから接続するAPIのオリジンを指定してください。API側のCORS設定にフロントエンドのオリジンを含めます。

停止するときは、開発サーバーを起動したターミナルでCtrl+Cを押します。

## ダッシュボード

- 開発環境の初期表示は`roof-01`の「デモ・再生」、本番環境では「実測」です。タブを切り替えると対応するデータ種別だけを表示します。
- 最新値と日本標準時（JST）の計測時刻を表示します。30秒ごとにデータを再取得します。取得に失敗したときは前回の計測値とエラーを表示します。
- センサーの状態を「正常」「未校正」「未接続」「取得エラー」「欠測」の文字で識別します。未校正のロードセルは生のcounts、距離センサーは基準距離未校正の距離を表示します。計測に失敗した値、物理範囲外の値を欠測として扱います。
- 履歴グラフは項目ごとに切り替えられます。欠測の前後は線で接続せず、記録の一覧で元の日時と値を確認できます。
- 除雪候補日はAPIが返す候補・根拠・出典・不確実性を表示します。気象観測履歴、実際の気象予報は未連携です。除雪の安全性を保証するものではありません。
- 端末の外観設定に連動し、ヘッダーでライト、ダークテーマを選べます。スマートフォンの幅にも対応しています。

## Spindleデザインシステム

[AmebaのSpindle](https://github.com/openameba/spindle)の公式パッケージを使用しています。

- `@openameba/spindle-ui`の`Button`、`UnderlineTab`、`InlineNotification`、`TextLink`、`Table`と各コンポーネントのCSSを使用しています。
- `@openameba/spindle-tokens`のフォント・スペーシングトークンと、`ameba-color-palette.css`のPrimitive Colors、Theme Colorsを用います。デバイスの外観やユーザーの指定に応じてテーマカラーを切り替えます。
- [Spindleの原則](https://spindle.ameba.design/principles/)と[実際のAmebaマンガ](https://dokusho-ojikan.jp/)のデスクトップ・スマートフォン画面を確認し、白基調の平面構成、コンパクトなヘッダーとナビゲーション、全幅の緑色のデータ種別帯、下線付きタブ、横に並ぶ一覧、スマートフォンの下部ナビゲーションを採用しました。除雪候補日は横方向の日付一覧から選択して根拠と出典を確認できます。

Spindleのコンポーネント・トークンはMITライセンスです。ライブラリはnpmでバージョンを固定してビルドし、CDNからの動的読み込みは行いません。

## テスト

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:unit
npm run build
```

ブラウザーテストは、カバレッジ測定用のソースマップを含む静的ビルドを作ってから実行します。

```bash
npx playwright install chromium
BROWSER_COVERAGE=1 npm run build
npm run test:integration
npm run test:e2e
```

単体テストはVitestでダッシュボードとR2へのルーティングを検証し、結合テストはNext.js静的出力とAPIレスポンス境界のフィクスチャ、E2Eは実際のGo APIとMariaDB・Redis、Traefikを通じた計測記録を使用します。E2Eの正常系では`rpi-emulator`が作成したデータを`yukimiru-client`から送信して検証します。ローカルE2Eを実行する前にAPIを起動し、10分以内の正常なシミュレーションデータを含む2件以上の計測を送信してください。実測データが空の開発用データベースを用います。

単体・結合・E2Eは、ダッシュボードの振る舞い（単体テストではWorkerも含む）に関する行・文・分岐・関数のカバレッジがそれぞれ80%以上の場合のみ成功します。各レポートは`coverage/`に出力します。GitHub ActionsではすべてのチェックをPR作成時に実行します。

他リポジトリの初回PRとの連携では、リポジトリ変数`BACKEND_REF`と`CLIENT_REF`で参照ブランチを設定できます。変更を`main`にマージした後は変数を削除し、既定の`main`からE2Eの対象を取得します。

## 本番配信

`main`のCIが全件成功したら、Next.jsの`out/`をCloudflare R2のプライベートバケット`yukimiru-web-front`にアップロードします。Workerが`/`を`index.html`として配信し、`https://yukimiru.iy0306.com`を公開します。ブラウザーは`https://api.yukimiru.iy0306.com`にアクセスします。

[本番配信の設定とロールバック](docs/deployment.md)を参照してください。
