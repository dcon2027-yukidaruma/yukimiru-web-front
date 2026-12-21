export function DataSources() {
  return (
    <section
      id="data-sources"
      className="provenance section"
      aria-labelledby="source-heading"
    >
      <h2 id="source-heading">データの出典</h2>
      <dl>
        <div>
          <dt>実測</dt>
          <dd>Raspberry Piに接続したセンサーから取得した測定値です。</dd>
        </div>
        <div>
          <dt>デモ・再生</dt>
          <dd>エミュレーターで生成したデータや再生した計測データです。</dd>
        </div>
        <div>
          <dt>気象情報</dt>
          <dd>
            <a href="https://open-meteo.com/">Open-Meteo</a>
            の長岡市周辺の気象モデル推定値と予報を、現在・時間別・日別の表示に合わせて整形しています。気象データのライセンスは
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
            です。
            <a href="https://open-meteo.com/en/license">
              提供元データと利用条件
            </a>
          </dd>
        </div>
        <div>
          <dt>除雪候補日</dt>
          <dd>
            デモでは仮定した気象シナリオを使用しています。実測では荷重が未校正のため、判定できません。
          </dd>
        </div>
        <div>
          <dt>気象観測履歴</dt>
          <dd>未連携</dd>
        </div>
      </dl>
    </section>
  );
}
