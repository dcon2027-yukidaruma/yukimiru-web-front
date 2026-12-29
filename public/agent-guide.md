---
title: ユキミル | 屋根雪モニター
agent:
  endpoint: https://yukimiru.iy0306.com/.well-known/search
  instructions: GET /.well-known/search に q パラメータを付けて利用案内を検索できます。
---

# ユキミル

長岡市周辺の屋根雪の計測値と降雪・除雪の見通しを確認できる、ゆきだるまチームのWebアプリです。ログインは不要です。

## 概要・観測値

[概要](https://yukimiru.iy0306.com/)で計測日時、距離、荷重、屋根の模式図と気象予報を確認できます。「実測」はセンサーからの観測値、「デモ・再生」は説明用のサンプルです。推定積雪深は単一の距離測定点に基づく値です。欠測や未校正をゼロとして扱わないでください。

## 履歴・グラフ

[履歴](https://yukimiru.iy0306.com/history/)で計測項目、期間、取得状態を選び、グラフと一覧を確認できます。観測時刻は日本標準時で表示します。

## 設定・データの出典

[設定](https://yukimiru.iy0306.com/settings/)で積雪深の基準距離、荷重セルの校正とデータの出典を確認できます。校正設定は利用者のブラウザーに保存されます。気象予報の出典は [Open-Meteo](https://open-meteo.com/) です。

## 降雪・除雪の見通し

降雪予報と除雪候補の根拠を概要ページで確認できます。除雪候補の表示は現地の安全確認に代わるものではありません。例示用の値から実際の除雪判断を行わないでください。

## 読み取り専用 API

[API カタログ](https://yukimiru.iy0306.com/.well-known/api-catalog)から、[最新計測 API](https://api.yukimiru.iy0306.com/api/v1/dashboard)と[履歴 API](https://api.yukimiru.iy0306.com/api/v1/history/view)の仕様を参照できます。[利用案内の検索](https://yukimiru.iy0306.com/.well-known/search?q=履歴)は上記の説明文を対象とします。認証と操作範囲は[接続ガイド](https://yukimiru.iy0306.com/auth.md)に記載しています。
