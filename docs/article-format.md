# kizi article format v1

## ID and file

公開日の年月日と当日内の連番をドットで結びます。

```text
2026-08-21 の1本目 → 2026.8.21.1
2026-08-21 の2本目 → 2026.8.21.2
```

記事本体は `website/articles/2026.8.21.1.html` のように1記事1ファイルで保存します。記事ごとのディレクトリ、別本文ファイル、別翻訳ファイルは作りません。

## Required HTML hooks

- `link[rel="canonical"]`: `https://kizi.pages.dev/articles/<記事ID>`
- お気に入りボタン: `data-article-slug="<記事ID>"`
- 本文: `[data-article-body]`
- 翻訳: `template[data-article-translation="en|pt|de|zh-CN|ar"]`
- メイン画像: `data-random-image="culture|economy|engineering|politics|science"`

日本語本文は本文要素へ直接置き、英語、ポルトガル語、ドイツ語、簡体字中国語、アラビア語は同じHTMLのtemplate要素へ置きます。

## Catalog entry

`website/articles/index.json` の `articles` に、最低限次の情報を追加します。

```json
{
  "id": "2026.8.21.1",
  "date": "2026-08-21",
  "order": 1,
  "category": "science",
  "secondaryCategories": [],
  "title": "記事タイトル",
  "description": "記事概要",
  "readingMinutes": 8,
  "author": "kizi編集部",
  "url": "/articles/2026.8.21.1"
}
```

許可カテゴリは `culture`、`economy`、`engineering`、`politics`、`science` のみです。

## Automation sequence

1. `npm run article:next-id -- YYYY-MM-DD` でIDを予約する。
2. 1つのHTMLを `website/articles/<記事ID>.html` に書き出す。
3. `website/articles/index.json` にメタデータを追加する。
4. トップ、RSS、サイトマップをカタログから更新する。
5. `npm run check` を通す。
6. Cloudflare Pagesへデプロイする。

投稿アプリはこの契約をAPI境界として扱い、書き込み途中のファイルを公開しないよう、生成と検証が完了してからデプロイしてください。
