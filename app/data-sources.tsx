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
          <dd>
            校正済みの状態を想定した計測値と気象予報のサンプルデータです。再生データを選ぶと、エミュレーターで生成したデータや再生した計測データを表示します。
          </dd>
        </div>
        <div>
          <dt>降雪・除雪の見通し</dt>
          <dd>
            <a href="https://open-meteo.com/">Open-Meteo</a>
            の長岡市周辺の予報を実測・再生データで利用し、降雪量と気象条件による除雪候補に加工しています。気象データのライセンスは
            <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
            です。
            <a href="https://open-meteo.com/en/license">
              提供元データと利用条件
            </a>
          </dd>
        </div>
        <div>
          <dt>除雪候補の目安</dt>
          <dd>
            降雪後の日中の穏やかな時間帯を抽出します。サンプルデータでは架空の降雪・気象条件を使用します。荷重や現地の安全性は判定に含まれません。
            <a href="https://www.pref.niigata.lg.jp/site/chiikiseisaku/191025zikoboushi.html">
              新潟県の除雪作業時の注意事項
            </a>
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
