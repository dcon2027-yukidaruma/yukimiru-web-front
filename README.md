# yukimiru-web-front

屋根雪のセンサー計測値、降雪・除雪の見通し、計測履歴を表示するユキミルのWebアプリです。Next.jsの静的エクスポートを使用します。ログインは不要です。

すべての公開ページに`noindex`のメタタグとHTTPヘッダーを設定しています。共有リンクにはOpen GraphとTwitterカードのメタデータを設定し、`public/social-card.png`（1,200×630px）を提供します。

## ローカル開発

Node.js 24.15以上、npm、Rustupを使います。3DレンダラーはRust 1.91.1と`wasm32-unknown-unknown`でビルドし、wasm-bindgen CLI 0.2.105でブラウザー用バインディングを生成します。`nvm`を使用する場合は`nvm use`でこのリポジトリの指定バージョンに切り替えます。

```bash
rustup toolchain install 1.91.1 --profile minimal --target wasm32-unknown-unknown
cargo +1.91.1 install wasm-bindgen-cli --version 0.2.105 --locked
npm ci
cp .env.example .env.local
npm run dev
```

[http://127.0.0.1:3000/](http://127.0.0.1:3000/)を開きます。APIは既定で`http://127.0.0.1:8080`に接続します。Golang API、MariaDB、Redis、Traefikの起動とエミュレーターデータの送信は[ローカルデモ手順](https://github.com/dcon2027-yukidaruma/yukimiru-web-sv/blob/main/docs/demo.md)を参照してください。

APIのURLを変更するには、`.env.local`の`NEXT_PUBLIC_API_URL`を編集します。ブラウザーから接続するAPIのオリジンを指定してください。API側のCORS設定にフロントエンドのオリジンを含めます。

表示する機器は、`.env.local`の`NEXT_PUBLIC_DEVICE_ID`に計測を送信するクライアントと同じ機器IDを指定します（例 `roof-02`）。半角英数字と`.`、`_`、`-`の1〜64文字が使えます。未設定または空の場合は`roof-01`です。変更後は開発サーバーを再起動するか、静的サイトを再ビルドしてください。

停止するときは、開発サーバーを起動したターミナルでCtrl+Cを押します。

## ダッシュボード

- 初回訪問時は「概要」「履歴」「設定」のガイドツアーを表示します。スキップでき、ヘッダーの「使い方」からいつでも再表示できます。
- 設定した機器IDの計測を表示します。開発環境の初期表示は「デモ・再生」、本番環境では「実測」です。最新値・履歴・更新通知・ライブ配信と積雪深の校正設定は機器IDとデータ種別ごとに分かれています。
- 最新値と日本標準時（JST）の計測時刻を表示します。Cloudflare Realtime SFUのWebRTC DataChannelから新しい計測結果を受信して表示を更新し、R2に保存された履歴をAPIから取得します。WebRTC接続が利用できない場合はServer-Sent Events（SSE）による更新通知または30秒ごとの自動取得を使用します。取得に失敗したときは前回の計測値とエラーを表示します。
- センサーの状態を「正常」「未校正」「未接続」「取得エラー」「欠測」の文字で識別します。未校正のロードセルは生のcounts、距離センサーは基準距離未校正の距離を表示します。計測に失敗した値、物理範囲外の値を欠測として扱います。
- 履歴ページ（`/history/`）では、項目と期間を選んで計測値の推移と集計を確認できます。本番ではCloudflare WorkerがR2から新しい順に最大1,000件ずつ取得します。「さらに古い記録を表示」で同じ日の古い記録にもさかのぼれます。グラフと集計は表示中の範囲が対象です。欠測の前後は線で接続しません。記録の一覧は取得状態による絞り込みと25件単位のページ送りに対応します。
- 降雪・除雪の見通しは[Open-Meteo](https://open-meteo.com/)の長岡市周辺の予報を利用し、24時間と7日間を切り替えて、選択期間の降雪量、最初の降雪予想、降雪後の除雪候補を表示します。24時間は3時間ごとの降雪量、7日間は日別降雪量と除雪候補時間帯を確認できます。予報は30分ごとに更新し、取得失敗・古い予報は1分ごとに再試行します。欠測は「―」で表示します。
- 除雪候補は選択期間内の最初の降雪予想が終わった後のうち、日中（日本時間9〜15時）の晴れ・くもり、降雪量0cm、降水確率20%以下、瞬間風速5m/s未満の連続した時間帯を抽出します。7日間の時間別予報から候補を選び、従来APIなどで時間別の予報を確認できない先の日付は、降雪予想日の翌日以降から全日の気象条件を用いて日別候補を示します。降雪予想がない期間は候補を表示しません。古い予報からは候補を表示しません。これは気象条件による検討の目安であり、除雪の必要性や安全性は判定しません。実測・デモどちらも同じ予報を使用します。
- データの出典と気象予報の利用条件は設定画面の「データの出典」に集約しています。気象観測履歴は未連携です。
- 端末の外観設定に連動してライト・ダークテーマを自動的に切り替えます。スマートフォンの幅にも対応しています。

## 3Dの屋根雪

トップページの家の模式図はRust製のthree-dをWebAssemblyにコンパイルし、WebGL 2で描画します。ドラッグ、タッチ操作、視点操作ボタンで家屋の周囲を回転・拡大縮小でき、キーボードの矢印、`+`、`-`、`Home`でも操作できます。WebGLが利用できない場合にも、積雪・除雪判断の状態は確認できます。

- 積雪深は、鉛直下向きに固定したHC-SR04の無積雪時の基準距離から最新の計測距離を差し引いて算出します。ナビゲーションの「設定」から設定画面（`/settings/`）を開き、「積雪深の設定」で基準距離（2cmを超え400cm以下）と設置方向を確認し、このブラウザーに保存します。実測とデモ・再生の設定は独立しており、設定の変更・削除ができます。設定後の有効な計測から3D描画を自動更新します。未設定、欠測、古いデータ、計測距離が基準距離を超える場合は数値と雪の描画を保留します。
- HC-SR04の単一測定点を使った推定積雪深です。音速の温度依存や雪面の反射に起因する誤差があり、屋根全体の積雪分布や荷重を示すものではありません。荷重センサーは未校正のため除雪の必要性は判定できません。
- 一般住宅の切妻屋根は[模擬屋根仕様](https://github.com/dcon2027-yukidaruma/yukimiru_hardware/blob/main/params/project_spec.yaml)の屋根勾配32°を参考にした模式図です。
- `rust/roof-snow`で家屋・雪面のメッシュ、視点、照明、影、GPU描画を処理します。`npm run wasm:build`で生成する`public/wasm/roof_renderer.wasm`は静的配信し、リポジトリには成果物を含めません。推定積雪深や表示状態が変わったときとユーザー操作時に描画を更新します。視点操作のみでは影を再計算しません。

## 画面の操作例

以下の画面はテストデータで撮影しました。

<details>
<summary>1日に1,440件の記録がある日の早朝を確認する</summary>

履歴で開始日と終了日に同じ日を指定し、「さらに古い記録を表示」を押します。例では最新1,000件の前にある0時から7時19分までの440件がグラフと集計の対象です。「期間内の最新の記録に戻る」で元の範囲に戻れます。過去のページを読んでいるときに新しい計測が届いた場合は、「最新の記録を反映して先頭へ」で一覧を更新できます。

![12月21日早朝の440件の気温推移](docs/screens/history.png)
</details>

<details>
<summary>基準距離の入力エラーを修正する</summary>

保存時に入力に問題があると、その欄にフォーカスが移ります。例では実測の距離が上限を超えています。測定した距離を確認し、2cmを超え400cm以下の値を入力してください。

![実測の基準距離に401cmを入力した場合のエラーと、未入力のデモ用設定](docs/screens/settings.png)
</details>

<details>
<summary>スマートフォンで屋根を回転させる</summary>

「視点」を開くと、上下左右のボタンをタップして家の向きを変えられます。キーボードではEscで操作欄を閉じられます。

![屋根の下に表示した4方向の回転ボタン](docs/screens/roof.png)
</details>

## Spindleデザインシステム

[AmebaのSpindle](https://github.com/openameba/spindle)の公式パッケージを使用しています。

- `@openameba/spindle-ui`の`Button`、`UnderlineTab`、`InlineNotification`、`TextLink`、`Table`と各コンポーネントのCSSを使用しています。
- `@openameba/spindle-tokens`のフォント・スペーシングトークンと、`ameba-color-palette.css`のPrimitive Colors、Theme Colorsを用います。端末の外観設定に応じてテーマカラーを切り替えます。
- [Spindleの原則](https://spindle.ameba.design/principles/)と[実際のAmebaマンガ](https://dokusho-ojikan.jp/)のデスクトップ・スマートフォン画面を確認し、白基調の平面構成、コンパクトなヘッダーとナビゲーション、下線付きタブ、横に並ぶ一覧、スマートフォンの下部ナビゲーションを採用しました。降雪量は時間別と日別の棒で比較し、気象上の除雪候補を同じ欄で確認できます。
- [UIタイポグラフィ](https://spindle.ameba.design/styles/typography/ui/)のBasic Version 2を使用し、主要な見出しや選択中のナビゲーションには`bold`を指定します。計測値は文字の大きさ、補足情報は文字色で区別し、本文と小見出しは標準の太さにします。

Spindleのコンポーネント・トークンはMITライセンスです。ライブラリはnpmでバージョンを固定してビルドし、CDNからの動的読み込みは行いません。

## テスト

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test:unit
npm run wasm:test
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

履歴の本番経路は `npm run test:history` で個別に検証できます。Go をインストールし、バックエンドを `../yukimiru-web-sv` にチェックアウトしてください。別の場所にある場合は `BACKEND_DIR` で指定します。Go の保存処理が生成したキーと JSON を Wrangler のローカル R2 に入れ、Worker の応答と画面表示を確認します。Cloudflare の認証情報や起動中の API は不要です。本番用の環境設定で `out/` を再ビルドするため、上記のブラウザーテストの後に実行してください。

単体・結合・E2Eは、ダッシュボードの振る舞い（単体テストではWorkerも含む）に関する行・文・分岐・関数のカバレッジがそれぞれ80%以上の場合のみ成功します。各レポートは`coverage/`に出力します。GitHub ActionsではすべてのチェックをPR作成時に実行します。

他リポジトリの初回PRとの連携では、リポジトリ変数`BACKEND_REF`と`CLIENT_REF`で参照ブランチを設定できます。変更を`main`にマージした後は変数を削除し、既定の`main`からE2Eの対象を取得します。

## 本番配信

`main`のCIが全件成功したら、Next.jsの`out/`をCloudflare R2のプライベートバケット`yukimiru-web-front`にアップロードします。Workerが`/`、`/settings/`、`/history/`を各ディレクトリの`index.html`として配信し、`https://yukimiru.iy0306.com`を公開します。`trailingSlash: true`の静的エクスポートで生成された`index.txt`や`__next.*.txt`のReact Server Components（RSC）データも同じリリースから配信します。ページ間はNext.jsのLinkで遷移し、文書を再読み込みせずに設定や履歴を開けます。ブラウザーは`https://api.yukimiru.iy0306.com`にアクセスします。

[本番配信の設定とロールバック](docs/deployment.md)を参照してください。
