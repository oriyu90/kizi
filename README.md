# kizi

背景まで丁寧に読み解く独立系ニュースサイト。ジャンルは文化・経済・工学・政治・理学の5つです。

- Author: [Yuki Orita](https://studio-rizi.pages.dev/)
- Production: [kizi.pages.dev](https://kizi.pages.dev/)
- Static site root: `website/`

## Article contract

記事IDは公開日とその日の連番を組み合わせた `YYYY.M.D.N` です。例: `2026.8.21.1`。

- 公開記事は必ず `website/articles/<記事ID>.html` の1ファイルにまとめる
- 翻訳本文も同じHTML内の `template[data-article-translation]` に入れる
- 記事本文を別のMarkdownや翻訳ファイルへ重複保存しない
- `website/articles/index.json` は一覧・自動化用メタデータだけを管理する
- URLは `/articles/<記事ID>` とし、末尾スラッシュを付けない

詳細は [docs/article-format.md](docs/article-format.md) を参照してください。

## Publishing workflow

```sh
npm run article:next-id -- 2026-08-21
npm run check
npx wrangler pages deploy website --project-name kizi
```

将来の投稿アプリも同じ順序で、採番、記事HTMLの作成、`index.json` 更新、検証、デプロイを実行できます。`npm run check` は1記事1ファイル、IDと日付、カテゴリ、各カテゴリ4枚の画像プールを検証します。

## Local preview

```sh
cd website
python3 -m http.server 4173
```

トップ画像は `website/assets/images/` に5ジャンル×4枚を収録し、`assets/app.js` が記事ジャンルのプールからランダムに選びます。
