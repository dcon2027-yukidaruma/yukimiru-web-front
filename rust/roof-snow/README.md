# 屋根雪の3Dレンダラー

切妻屋根の家屋と積雪をRustで生成し、three-dとWebGL 2を使って描画します。座標はxが屋根の幅方向、yが高さ方向、zが屋根の棟方向です。家屋の各部品は材質ごとにまとめてGPUに送り、積雪面には滑らかな厚みの変化と軒先での薄まりを持たせています。

ブラウザーからは積雪深（cm）、表示サイズ、視点操作と入力イベントを渡します。Rustが積雪の頂点・法線・インデックス、カメラ、照明、影、GPUバッファと描画を管理します。積雪が変更されたときだけ影を更新します。実測値の解釈と校正はWebアプリ側で行います。

## ビルド・検証

Rustupで`rust-toolchain.toml`に指定したRust 1.91.1と`wasm32-unknown-unknown`ターゲットを利用します。wasm-bindgen CLI 0.2.105をインストールしてからリポジトリのルートで次を実行します。CIでは同じバージョンの公式配布バイナリーをSHA-256で照合してインストールします。

```sh
cargo +1.91.1 install wasm-bindgen-cli --version 0.2.105 --locked
npm run wasm:build
npm run wasm:test
```

WASMとブラウザー向けバインディングは`lib/generated/`に生成され、Next.jsがWASMを内容ハッシュ付きで静的配信します。WASM、バインディング、Cargoの作業ディレクトリはGitの追跡対象から除外しています。

`lib/roof-snow-wasm.ts`でWASMを遅延読み込みし、`app/roof-scene.ts`がDOMイベントと描画タイミングを接続します。未校正・欠測の場合は家屋を描画し、積雪は非表示にします。積雪厚は0〜4mに対応します。

Rustのテストでメッシュの整合性、家屋の寸法、視点操作の境界値を検証します。Vitestで実際のWASMの読み込みを、Playwrightで描画、積雪の更新、操作、フォールバックを検証します。
