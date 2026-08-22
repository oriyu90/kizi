# kizi

`kizi.pages.dev` は、工学版と非工学版の記事を1つの画面で読むための配信サイトです。

- 記事の正本: `oriyu90/kizi-kougaku` / `oriyu90/kizi-other`
- 配信ストア: Cloudflare R2 `kizi-articles`
- 公開URL: `https://kizi.pages.dev/articles/<ID>`
- 制作者: [Studio Rizi](https://studio-rizi.pages.dev/)

記事リポジトリの`main`更新後、GitHub ActionsがOIDCでkiziの同期APIへ接続します。変更された記事HTMLをR2へ保存し、最後に版カタログを切り替えるため、同期途中でも直前の公開版を読み続けられます。

```sh
npm run check
wrangler pages dev website
```

AI記事の形式は [docs/article-format.md](docs/article-format.md)、構成、同期プロトコル、Publisherの変更点、障害対応は [docs/system-design-and-operations.md](docs/system-design-and-operations.md) を参照してください。
