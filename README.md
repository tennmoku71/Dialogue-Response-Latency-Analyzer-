# Dialogue Response Latency Analyzer

対話動画の音量波形から無音区間を検出し、AI の応答待ち時間（レイテンシ）を分析する Web アプリです。

## 使い方（ローカル）

```bash
npm install
npm run dev
```

## GitHub Pages

公開 URL: https://tennmoku71.github.io/Dialogue-Response-Latency-Analyzer-/

`main` への push で GitHub Actions がビルド・デプロイします。

## 機能

- 音量波形の表示（再生位置と同期）
- 無音しきい値（dBFS）と最短無音長の調整
- 無音区間の選択と平均・分散（母分散）の算出
- CSV 書き出し
- MKV などブラウザ非対応コンテナは FFmpeg.wasm で音声抽出

同梱サンプル: `public/samples/sample.mkv`
