# kizi Publisher for macOS 詳細設計 v1

> 履歴資料（非正本）: これは実装開始前の設計案をローカル削除に備えて保存したものです。更新、公開終了、版移転など現行版に未実装の案を含みます。現行仕様は`AGENTS.md`、`docs/article-format.md`、`docs/system-design-and-operations.md`、private `oriyu90/kizi-publisher-macos` repositoryの`README.md`、`docs/ARCHITECTURE.md`、`docs/QUALITY_REPORT.md`を優先してください。

最終更新: 2026-08-22  
状態: 実装前設計  
対象: `oriyu90/kizi`、`oriyu90/kizi-kougaku`、`oriyu90/kizi-other`

## 1. この文書の位置付け

この文書は、AIが作ったMarkdown原稿を貼り付け、ジャンルを選ぶだけで、kiziの記事を追加、更新、公開終了、削除できるmacOSアプリ「kizi Publisher」の実装設計です。

上位契約は次の3文書です。この設計と上位契約が食い違う場合は上位契約を優先し、生成器、検証器、文書を同じ変更で整合させます。

- `AGENTS.md`
- `docs/article-format.md`
- `docs/system-design-and-operations.md`

この設計は記事版の公開方法を変える提案を含みますが、`kizi` 案内版へ記事を置くものではありません。

## 2. 結論

v1は、次の二層構成にします。

```text
kizi Publisher.app
  ├─ 起動時にGitHubのmainと同期
  ├─ Markdown取込、ジャンル選択、プレビュー
  ├─ 採番、版判定、差分確認、履歴、復旧
  └─ gh / gitの安全な実行
            ↓
各記事リポジトリの決定的なサイト生成器
  ├─ canonical Markdownを生成
  ├─ 記事HTML、index.json、トップ、RSS、sitemapを再生成
  ├─ Service Workerとredirectsを同期
  └─ npm run check
            ↓
対象リポジトリのmainへ1コミットだけpush
            ↓
Cloudflare PagesのCheck Runと本番URLを確認
```

アプリは、ユーザーが普段使うcloneを操作しません。アプリ専用のcloneをApplication Support内に持ち、起動時に3リポジトリを同期します。記事操作では、対象記事版の生成物をすべて再生成し、差分を1コミットにまとめてpushします。

この方式なら、ユーザーの通常入力は次の2つだけです。

1. AIが作成したMarkdown
2. 主ジャンルと、必要なら副ジャンル

ID、Issue、公開日、更新日、掲載順、著者、言語、`heroPool`、公開状態、配信先、コミットメッセージはアプリが決めます。

## 3. 現状調査と前提

2026-08-22時点のローカル環境では、次を確認済みです。

- `gh` は `/opt/homebrew/bin/gh` にあり、GitHubへログイン済み。
- 3リポジトリの既定ブランチは `main`。
- 工学版と非工学版の `npm run check` は成功する。
- 工学版のCloudflare Pagesは、GitHubのCheck Run名 `Cloudflare Pages` として対象commitの成功を返す。
- 工学版には1記事、非工学版には0記事ある。
- 現行リポジトリには記事検証器はあるが、Markdownから全公開成果物を作り直す生成器はない。

最後の点がv1実装前の最大の不足です。アプリからHTMLを場当たり的に文字列編集すると、トップ、RSS、サイトマップ、翻訳、Service Workerがすぐ不整合になります。先に生成器を作り、アプリはその生成器のオーケストレーターにします。

## 4. 目標と非目標

### 4.1 v1の目標

- `.app` を開くだけで3リポジトリの最新 `main` を取得する。
- 初回だけ `gh` の存在とログイン状態を確認する。
- Markdown貼り付けとジャンル選択だけで公開準備を完了する。
- `categories` 全体に `engineering` があるかで配信先を決める。
- 2記事版を横断して記事IDとIssueを採番する。
- 追加、既存記事更新、公開終了、完全削除を行える。
- 全生成物を決定的に作り直す。
- publish前に差分と対象版を表示する。
- 対象リポジトリの全差分を1コミットにし、`main` へfast-forward pushする。
- Cloudflare Pagesの対象commitの成功と本番表示を確認する。
- 失敗した工程から安全に再開できる。
- 誤公開を `git revert` で戻せる。

### 4.2 v1の非目標

- kizi案内版への記事公開。
- GitHubの `main` へのforce push。
- Git履歴の書き換え。
- Cloudflare Pagesへの直接アップロード。
- 複数編集者が同時に同じ記事を共同編集する機能。
- 記事本文中の画像、埋め込み、raw HTML。
- アプリ内での記事取材や事実確認の完全自動化。
- GitHub、リポジトリ、Pagesプロジェクト自体の削除。

## 5. v1の主要判断

| 論点 | 判断 | 理由 |
| --- | --- | --- |
| macOS UI | Electron + TypeScript | 現行のNode/JavaScript資産を流用しやすく、`.app` 化とCLI実行が容易 |
| GitHub認証 | 既存の `gh` 認証を利用 | アプリがGitHub tokenを保存しない |
| ローカル作業場所 | アプリ専用clone | ユーザーのdirty worktreeや未push作業を巻き込まない |
| 同期 | 起動時と公開直前に全3リポジトリをfetch | ID競合と古いテンプレート利用を避ける |
| 生成 | 対象版を全再生成 | 差分更新ロジックより単純で、削除漏れを防げる |
| commit | 操作ごとに対象版へ1コミット | Cloudflareへ途中状態を公開しない |
| routing | `site.config.json` を評価 | リポジトリ名やURLに依存しない |
| 下書き | Application Support内 | `status: draft` を `main` に入れない |
| 翻訳 | Provider経由で生成し、digest付きキャッシュをcommit | 再生成可能性と5言語契約を両立 |
| 公開確認 | GitHub Check Run + 本番HTTP | push成功と公開成功を区別する |

Electronの配布サイズを抑えることより、既存のJavaScript検証器と生成処理を一つの言語で実装できることを優先します。将来SwiftUIへ置き換えても、生成器とGit操作契約はそのまま利用できます。

## 6. 必要な依存関係

### 6.1 ユーザー環境に必要なもの

- macOS 14以降
- `gh`
- `gh auth login` 済みのGitHub認証
- `oriyu90/kizi-kougaku` と `oriyu90/kizi-other` へpushできる権限

`git`、Node.js、npmはアプリへ同梱する方針とし、ユーザーへ別途インストールを要求しません。`gh` の実行ファイルは次の順で探索し、見つかった絶対パスを設定へ保存します。

1. ユーザーが設定画面で選択したパス
2. `/opt/homebrew/bin/gh`
3. `/usr/local/bin/gh`
4. `/usr/bin/gh`
5. GUIアプリ用に正規化した `PATH` 上の `gh`

シェル初期化ファイルを実行して探す処理は既定にしません。ユーザーの `.zshrc` に副作用がある可能性があるためです。

### 6.2 翻訳についての追加前提

現在の公開契約は英語、ポルトガル語、ドイツ語、簡体字中国語、アラビア語の5翻訳を必須にしています。この要件は `gh` だけでは満たせません。

そのためv1は翻訳Providerインターフェースを持ち、初回だけAI翻訳サービスを設定します。API credentialはmacOS Keychainへ保存し、リポジトリ、設定JSON、ログへ保存しません。Provider未設定時は日本語プレビューまでは許可しますが、「公開」ボタンを無効にします。

将来、オンデバイス翻訳が全対象言語と品質要件を満たせる場合は、同じProviderインターフェースへ追加できます。

## 7. 画面設計

### 7.1 初回セットアップ

表示項目:

- `gh` 検出結果とバージョン
- GitHubログインアカウント
- 3リポジトリの接続可否
- push権限の確認結果
- 翻訳Providerの設定状態
- アプリ専用cloneの保存場所

主ボタン:

- 「再確認」
- 「ghの場所を選ぶ」
- 「GitHubでログイン手順を表示」
- 「翻訳を設定」
- 「利用開始」

アプリからユーザーのGitHub tokenを読み出したり表示したりしません。`gh auth status --hostname github.com` の終了コードとアカウント名だけを使います。

### 7.2 ホーム

```text
┌──────────────────────────────────────────────┐
│ kizi Publisher                同期済み 12:40 │
├──────────────┬───────────────────────────────┤
│ 新しい記事   │ 工学版  12記事  main abc1234 │
│ 記事一覧     │ 非工学版 31記事 main def5678 │
│ 操作履歴     │                               │
│ 設定         │ 最近の操作                    │
│              │ ✓ 2026.8.22.1 公開済み       │
│              │ ✓ 2026.8.20.2 削除済み       │
└──────────────┴───────────────────────────────┘
```

起動直後は同期を始めます。同期中も過去の一覧は閲覧できますが、追加、更新、削除、revertは同期完了まで無効にします。

### 7.3 新しい記事

入力欄は原則2群だけです。

1. Markdown貼り付け欄
2. ジャンル選択

ジャンルUI:

- 主ジャンルは1つを選ぶ。
- 副ジャンルは0〜4個を選ぶ。
- 同じジャンルの重複は禁止する。
- 選択順を `categories` の順序にする。
- `engineering` がどこかにある場合、画面上部へ「公開先: kizi 工学」と即時表示する。
- `engineering` がない場合、「公開先: kizi 非工学」と表示する。

自動表示するが通常は編集させない項目:

- 次の記事ID
- 次のIssue
- 公開日（Asia/Tokyoの今日）
- 読了時間
- 配信先
- 公開URL

「詳細設定」を開いた場合だけ公開日を変更できます。ID、Issue、orderは直接編集不可とし、公開日変更時に再採番します。

### 7.4 検証・プレビュー

タブ:

- 日本語プレビュー
- 各翻訳プレビュー
- メタデータ
- 変更ファイル
- 検証結果

エラーはフィールド単位、Markdown行単位で表示します。警告は公開可能、エラーは公開不可です。

公開前の最終確認には次を表示します。

- 記事タイトル
- 記事IDとIssue
- 全ジャンル
- 対象リポジトリ
- 公開URL
- 追加、変更、削除されるファイル数
- commit message
- Cloudflare Pagesが更新されること

### 7.5 記事一覧

両版の記事を一つの一覧へ統合します。

表示列:

- Issue
- 公開日
- タイトル
- 主ジャンルと副ジャンル
- 現在の版
- 状態
- 本番URL

操作:

- 本番を開く
- Markdownを表示
- 更新
- 公開終了
- 完全削除
- この公開コミットをrevert

### 7.6 削除確認

完全削除は破壊的なので2段階にします。

1. 影響範囲を表示する。
2. 記事タイトルを確認欄へ入力して実行する。

確認画面には「Git履歴には残る」「公開URLは404になる」「お気に入りに保存済みの利用者にはリンク切れが残り得る」と表示します。通常は「公開終了」を先に提示します。

## 8. アプリ構成

```text
kizi-publisher/
├─ app/
│  ├─ main/                 Electron main process
│  │  ├─ command-runner.ts  gh/git/nodeをshellなしで実行
│  │  ├─ repo-manager.ts    clone、fetch、fast-forward、push
│  │  ├─ operation-runner.ts 状態遷移と再開
│  │  ├─ deploy-checker.ts  Check RunとHTTP確認
│  │  └─ keychain.ts        翻訳credential
│  ├─ preload/              許可したIPCだけ公開
│  └─ renderer/             画面。filesystemへ直接触れない
├─ publisher-core/
│  ├─ import-draft.ts       AI原稿の取込
│  ├─ normalize.ts          canonical Markdown化
│  ├─ allocate.ts           ID、Issue採番
│  ├─ route.ts              site.config評価
│  ├─ translate.ts          Providerと翻訳cache
│  ├─ build.ts              リポジトリ側生成器の起動
│  ├─ validate-cross-repo.ts
│  └─ diff-policy.ts
├─ runtime/                 同梱Node/npm。配布時に署名
└─ tests/
```

RendererではNode integrationを無効にし、`contextIsolation` を有効にします。Rendererから任意コマンド、任意パス、任意URLをmain processへ渡せるIPCは作りません。

## 9. アプリの保存領域

```text
~/Library/Application Support/jp.studio-rizi.kizi-publisher/
├─ settings.json
├─ repos/
│  ├─ kizi/
│  ├─ kizi-kougaku/
│  └─ kizi-other/
├─ drafts/
│  └─ <draft-id>/
│     ├─ input.md
│     ├─ normalized.md
│     └─ draft.json
├─ operations/
│  └─ <operation-id>/
│     ├─ operation.json
│     ├─ commands.jsonl
│     ├─ validation.json
│     └─ diff.patch
└─ cache/
```

設定と履歴にcredentialを含めません。翻訳credentialはKeychainだけへ保存します。Markdown原稿には未公開情報が含まれ得るため、draft保存を無効にする設定と、公開後にdraftを自動消去する設定を用意します。

## 10. 内部データモデル

### 10.1 RepositoryState

```json
{
  "repository": "oriyu90/kizi-kougaku",
  "localPath": "<Application Support>/repos/kizi-kougaku",
  "branch": "main",
  "headSha": "40桁SHA",
  "remoteSha": "40桁SHA",
  "siteConfigSchemaVersion": 1,
  "edition": "engineering",
  "isClean": true,
  "lastSyncedAt": "ISO 8601"
}
```

### 10.2 Operation

```json
{
  "operationId": "UUID",
  "type": "create | update | unpublish | delete | migrate | revert",
  "state": "draft",
  "articleId": "2026.8.22.1",
  "issue": 2,
  "sourceEdition": null,
  "targetEdition": "other",
  "startHeads": {
    "engineering": "40桁SHA",
    "other": "40桁SHA"
  },
  "generatorVersion": "1.0.0",
  "sourceDigest": "sha256",
  "commitSha": null,
  "deploymentResult": null,
  "startedAt": "ISO 8601",
  "updatedAt": "ISO 8601",
  "error": null
}
```

### 10.3 状態遷移

```text
draft
  → syncing
  → normalized
  → validated
  → translated
  → generated
  → checked
  → awaitingConfirmation
  → committed
  → pushed
  → deploying
  → published

任意の実行状態 → failedRecoverable
push後の検証失敗 → pushedNeedsAttention
revert完了 → reverted
```

操作状態は各工程の完了後に原子的に保存します。アプリが強制終了しても、再起動時にGitHub、ローカルHEAD、operationを照合して再開します。

## 11. 起動時同期

### 11.1 同期対象

- `oriyu90/kizi`
- `oriyu90/kizi-kougaku`
- `oriyu90/kizi-other`

`kizi` は記事配信には使いませんが、最新の共通契約を確認するため同期します。

### 11.2 アルゴリズム

1. アプリ全体の単一実行lockを取得する。
2. `gh --version` と `gh auth status --hostname github.com` を確認する。
3. cloneがなければ `gh repo clone` で `main` のsingle-branch cloneを作る。
4. remote URLが期待するGitHubリポジトリと一致するか確認する。
5. `git status --porcelain=v2` を確認する。
6. cleanなら `git fetch --prune origin main` を行う。
7. local `main` がremoteより進んでいないことを確認する。
8. `git merge --ff-only origin/main` で同期する。
9. 3つの `site.config.json` と対応schemaVersionを読む。
10. 2記事版のMarkdownとindexを読み、横断重複を検査する。
11. 記事一覧cacheを更新する。
12. lockを解放する。

`reset --hard` は通常同期に使いません。dirty状態がアプリの未完了operationに属する場合だけ「再開」または「この操作を破棄」を提示します。操作破棄でも、対象がアプリ専用cloneであることと、退避patchを保存したことを確認してから復元します。

### 11.3 同期失敗時

- オフライン: 最後の一覧を読み取り専用で表示する。
- gh未ログイン: セットアップ画面へ戻す。
- fast-forward不可: 自動mergeしない。最新cloneを別の一時ディレクトリへ作り直して照合する。
- 未知のschemaVersion: 読み取り専用にしてアプリ更新を要求する。
- 横断ID重複: すべての書き込み操作を止め、重複箇所を表示する。

## 12. AI Markdownの取込契約

ユーザーが貼り付けるMarkdownは、公開ファイルそのものではなく `ImportDraft` として扱います。そのため、アプリ管理項目が欠けていても構いません。

### 12.1 ImportDraftで必須

- `title`
- `subtitle`
- `description`
- `tags`
- `## 要点` から始まる本文
- `## 結論`
- 末尾の `## 出典`

### 12.2 ImportDraftで省略可能

- `schemaVersion`
- `id`
- `issue`
- `publishedAt`
- `updatedAt`
- `order`
- `author`
- `language`
- `categories`
- `readingMinutes`
- `heroPool`
- `status`

AIが完全なformat v2を出力した場合も受け付けますが、上記のアプリ管理項目は信用せず、公開時の最新状態から上書きします。これによりAIへ次IDやIssueを事前に教えなくても、原稿をそのまま貼れます。

### 12.3 canonical化

公開用Markdownでは次を設定します。

| 項目 | 値 |
| --- | --- |
| `schemaVersion` | `2` |
| `id` | 両版横断で採番したID |
| `issue` | 両版横断の最大値 + 1 |
| `publishedAt` | Asia/Tokyoの公開日 |
| `updatedAt` | 新規時は公開日と同じ |
| `order` | ID末尾のN |
| `author` | 原稿値がなければ `kizi編集部` |
| `language` | `ja` |
| `categories` | UIで選んだ順序 |
| `readingMinutes` | 原稿値が正なら採用、なければ日本語文字数から算出 |
| `heroPool` | `categories[0]` |
| `status` | `published` |

読了時間の初期式は `max(1, ceil(本文の日本語相当文字数 / 600))` とし、コードブロックと出典URLは文字数から除外します。算出式はgeneratorVersionへ含め、将来変更時に意図しない全記事差分を出さないようにします。

## 13. 記事IDとIssueの採番

### 13.1 ID

指定公開日が `2026-08-22` の場合、両記事版にある次の集合を作ります。

```text
content/articles/*.md のID
website/articles/index.json のID
website/articles/*.html のID
アプリでpushed済みだが公開確認待ちのoperationのID
```

同日の最大Nに1を足し、`2026.8.22.N` を作ります。IDがいずれか一箇所に残っていれば再利用しません。

### 13.2 Issue

両版のcanonical Markdownとindexから最大Issueを取り、1を足します。indexにIssueがない現行schemaではMarkdownを正とします。

### 13.3 競合時

採番後、commit直前に両remote `main` のSHAを再確認します。どちらかが変わっていれば、変更を捨てずにdraftへ戻し、再同期、再採番、canonical化、翻訳cacheのsourceDigest更新、再生成、再検証を行います。

## 14. 配信先判定

配信先はリポジトリ名をif文で固定せず、2つの `site.config.json` を一般的に評価します。

記事の全categoriesに対して、各版が次を満たすか確認します。

```text
requireCategories の全要素を含む
かつ
excludeCategories の全要素を含まない
```

一致する版がちょうど1つなら、その版へ公開します。

- 0件一致: 設定またはジャンルが不正として停止。
- 2件以上一致: routing設定が曖昧として停止。
- `engineering` がcategoriesのどこかにある: 現行設定では工学版。
- `engineering` がない: 現行設定では非工学版。

特記事項として `2026.8.19.1` は常に工学版だけに存在することをcross-repo検証へ残します。

## 15. 新規記事公開フロー

1. Markdownとジャンルをdraftへ保存する。
2. 3リポジトリを同期する。
3. 両記事版の開始SHAをoperationへ記録する。
4. IDとIssueを採番する。
5. ImportDraftをcanonical Markdownへ変換する。
6. Markdown構造、front matter、URL、出典、禁止記法を検証する。
7. `site.config.json` で対象版を決める。
8. 日本語本文の正規化済みASTからsourceDigestを計算する。
9. 5言語を翻訳し、構造、数値、URL、見出し対応を検証する。
10. 対象版へMarkdownと翻訳cacheを置く。
11. 対象版の全記事から公開成果物を一時ディレクトリへ再生成する。
12. 生成結果を対象repoへ反映する。
13. 対象版で `npm run check` を実行する。
14. 両版横断検証を実行する。
15. `git diff --check` とallowlist検査を行う。
16. ユーザーへプレビューと全差分を表示する。
17. publish確認後、remote SHAを再確認する。
18. 対象repoの全差分をstageする。
19. 1コミットを作る。
20. `git push origin HEAD:main` を実行する。
21. 対象commitのCloudflare Pages Check Runを待つ。
22. 本番URL、canonical、index、RSS、sitemapをHTTP確認する。
23. operationを `published` にして履歴へ保存する。

commit messageの既定形:

```text
Publish 2026.8.22.1: 記事タイトル
```

## 16. 全再生成の設計

### 16.1 なぜ全再生成か

記事の追加・削除は少なくともMarkdown、記事HTML、index、トップ、RSS、sitemap、Service Workerへ影響します。個別ファイルの文字列置換は削除漏れや件数ずれを起こしやすいため、対象版の全記事を読み直して成果物を作ります。

記事数が小さい間は全再生成の時間も問題になりません。将来記事数が増えた場合も、記事HTMLだけdigestで再利用し、集合系成果物は毎回再生成する最適化が可能です。

### 16.2 生成器導入時のリポジトリ構成案

各記事版へ次を追加します。

```text
content/
├─ articles/<ID>.md
├─ translations/<ID>.json       AI生成翻訳cache
├─ redirects.json               手編集可能な転送の正本
└─ site-content.json            カテゴリ表示、画像pool、版文言の正本
publisher/
├─ templates/
│  ├─ article.html
│  ├─ index.html
│  ├─ favorites.html
│  └─ read-later.html
├─ schemas/
│  ├─ article.schema.json
│  ├─ translation.schema.json
│  └─ site-content.schema.json
└─ lib/
scripts/
├─ build-site.mjs
├─ validate-articles.mjs
└─ validate-cross-repo.mjs
```

`website/` は引き続き公開成果物です。`website/articles/index.json` に現在混在しているカテゴリ定義と画像poolは `content/site-content.json` を正本に移します。

この追加は現行の所有関係を拡張するため、実装時には `docs/system-design-and-operations.md`、関連schema、2記事版のファイルを同じ変更で更新します。

### 16.3 翻訳cache

```json
{
  "schemaVersion": 1,
  "articleId": "2026.8.22.1",
  "sourceLanguage": "ja",
  "sourceDigest": "sha256",
  "provider": "provider-id",
  "model": "model-id",
  "generatedAt": "ISO 8601",
  "translations": {
    "en": { "title": "...", "subtitle": "...", "bodyAst": [] },
    "pt": { "title": "...", "subtitle": "...", "bodyAst": [] },
    "de": { "title": "...", "subtitle": "...", "bodyAst": [] },
    "zh-CN": { "title": "...", "subtitle": "...", "bodyAst": [] },
    "ar": { "title": "...", "subtitle": "...", "bodyAst": [] }
  }
}
```

翻訳はHTML文字列ではなく、安全な構造化ASTとして保存します。リンクURL、コード、数値、単位は日本語ASTから固定し、翻訳対象のテキストだけをProviderへ渡します。これにより翻訳結果からscriptや危険なURLを混入できなくします。

同じsourceDigestのcacheがあれば再利用します。日本語が変わった場合はcacheを無効にし、5言語すべてを再生成します。

### 16.4 生成対象

毎回同期するもの:

- `website/articles/<ID>.html`
- `website/articles/index.json`
- `website/index.html`
- `website/feed.xml`
- `website/sitemap.xml`
- `website/service-worker.js`
- `website/_redirects`

記事本文に関係しないCSS、reader.js、app.js、画像、iconは原則そのまま保ちます。生成器が意図せずそれらを変更した場合はdiff policyで停止します。

### 16.5 決定性

- 記事順は `publishedAt` 降順、同日では `order` 降順。
- JSON key順、インデント、末尾改行を固定。
- XMLの日時形式とタイムゾーンを固定。
- HTML属性順とescapingを固定。
- ランダムな画像選択はHTML生成時に行わず、`heroPool` だけを出力する。
- `generatedAt` のような毎回変わる値を公開成果物へ入れない。
- Service Workerのcache名は内容digestから算出する。

同じsource、translation cache、template、config、generatorVersionからはbyte単位で同じ成果物を作ります。

## 17. 更新フロー

更新では記事ID、Issue、`publishedAt`、orderを維持します。

1. 記事一覧から対象を選ぶ。
2. 現在のcanonical Markdownを編集画面へ読み込む。
3. 新しいAI Markdownを貼るか、本文を直接編集する。
4. `updatedAt` をAsia/Tokyoの当日にする。
5. sourceDigestが変われば全翻訳を再生成する。
6. 対象版を全再生成し、検証、1コミット、push、公開確認を行う。

ジャンル変更で `engineering` の有無が変わる場合は通常更新ではなく版移転へ切り替えます。

## 18. 公開終了と完全削除

### 18.1 公開終了

既定操作です。元URLへ `noindex` の公開終了ページを残し、トップ、index、RSS、sitemapから除外します。お気に入りや外部リンクから来た読者へ、記事が公開終了したことを説明できます。

公開終了の正本をMarkdown front matterの新しい状態で表現するか、tombstone台帳で表現するかは、生成器実装前に上位契約を更新して決めます。既存の `status` が `draft | published` だけなので、文書とschemaを変えずに `unpublished` を書き込んではいけません。

### 18.2 完全削除

1. 対象版と記事IDを確認する。
2. `content/articles/<ID>.md` を削除する。
3. `content/translations/<ID>.json` を削除する。
4. tombstoneやredirectに対象IDがあれば方針に沿って更新する。
5. 対象版を全再生成する。
6. 記事HTML、index項目、トップ掲載、RSS、sitemap、Service Worker参照が消えたことを検証する。
7. 1コミットでpushする。
8. Cloudflare Pages成功後、本番記事URLが404、一覧系から消えていることを確認する。

commit messageの既定形:

```text
Remove 2026.8.22.1: 記事タイトル
```

削除はGit履歴を書き換えないため、commit SHAから復旧できます。アプリの「元に戻す」は該当commitへの `git revert` を新しいコミットとして実行します。

## 19. 版移転

`engineering` の有無が変わった更新は2リポジトリにまたがるため、単一Gitトランザクションにはできません。

安全側の順序:

1. 旧版から記事を削除または公開終了する。
2. 旧版のCloudflare Pages成功と旧URLの状態を確認する。
3. 新版へ同じID、Issue、`publishedAt` を維持して追加する。
4. canonical、OGP、JSON-LDを新originで生成する。
5. 新版の公開完了を確認する。
6. 必要なら旧版に新URLへの301 redirectを追加する。

短時間404になることと、2コミットになることを確認画面で明示します。v1では版移転中に失敗した場合、自動でforce rollbackせず、完了済み工程と次の安全な操作を表示します。

## 20. GitとGitHubの実行契約

### 20.1 コマンド実行

- shell文字列を組み立てず、実行ファイルと引数配列で起動する。
- `gh`、`git`、同梱Node/npmは絶対パスで実行する。
- working directoryは検証済みのアプリ専用repoだけを許可する。
- stdout、stderr、終了コード、開始終了時刻を記録する。
- credentialらしい値はログ保存前に伏せる。
- 1コマンドにtimeoutを設け、停止要求でprocess groupを終了できるようにする。

### 20.2 push前条件

次をすべて満たすまでcommitしません。

- 対象repoがアプリ専用clone。
- branchが `main`。
- remoteが期待値。
- 開始SHAが記録済み。
- `npm run check` 成功。
- cross-repo検証成功。
- `git diff --check` 成功。
- 変更パスがoperation種別のallowlist内。
- 秘密情報scan成功。
- ユーザーが最終差分を確認済み。

### 20.3 commitとpush

アプリ専用cloneでは対象repoの全差分を `git add -A` します。これは「更新は全部のものをpush commit」の方針に合います。ただし、その前にallowlistと生成差分を検査するため、予期しないファイルを巻き込みません。

commit後、push直前にremote SHAをもう一度取得します。remoteが開始SHAと一致した場合だけ `git push origin HEAD:main` を実行します。non-fast-forward、409、422相当は競合として扱い、force pushしません。

### 20.4 gh credential

cloneは `gh repo clone` を使います。pushは `gh auth setup-git` が済んだGit credential helper、またはprocess単位で明示した `gh auth git-credential` を使います。アプリは `gh auth token` の値を取得して環境変数へコピーしません。

## 21. Cloudflare Pages公開確認

push後、次を行います。

1. `gh api repos/<owner>/<repo>/commits/<sha>/check-runs` をpollする。
2. Check Run名 `Cloudflare Pages` が `completed/success` になるまで待つ。
3. `failure`、`cancelled`、timeoutは公開失敗として表示する。
4. 成功後、cache busting付きで本番URLを取得する。
5. 記事ページのID、canonical、titleを確認する。
6. indexに対象IDがあることを確認する。
7. RSSとsitemapに対象URLがあることを確認する。
8. 削除なら逆に、対象がなく記事URLが期待する状態であることを確認する。

Check Runは対象commitに紐付くため、どのcommitが公開されたかを確認できます。HTTP確認はCDN cacheを考慮して指数backoffで再試行します。

既定timeoutは10分、間隔は最初5秒、最大30秒です。timeoutになってもpushを再実行せず、状態を `pushedNeedsAttention` にします。「公開状況を再確認」だけを提供します。

## 22. 検証仕様

### 22.1 既存検証

- `npm run check`
- JavaScript構文
- MarkdownとHTMLの1対1対応
- ID、日付、order
- 許可ジャンルとrouting
- 5翻訳
- canonical
- お気に入り、あとで読むUI
- 5ジャンル×4画像

### 22.2 追加するcross-repo検証

- ID重複なし。
- Issue重複なし。
- 同一IDが両版に存在しない。
- 全記事がちょうど1つのroutingへ一致する。
- `2026.8.19.1` が工学版だけにある。
- Markdown、index、HTML、URLのIDが一致する。
- translation cacheのsourceDigestが日本語Markdownと一致する。
- RSS、sitemapのXMLがparseできる。
- index、トップ、RSS、sitemapの集合が公開記事集合と一致する。
- Service Workerの全precache URLが生成ツリー内にある。
- `_redirects` に循環、重複、消滅先がない。
- `javascript:`、`data:`、危険な外部schemeがない。
- raw HTML、script、iframe、本文画像がない。
- 公開成果物からsecret patternが検出されない。

### 22.3 diff policy

create/update/deleteで変更を許す既定パス:

```text
content/articles/**
content/translations/**
website/articles/**
website/index.html
website/feed.xml
website/sitemap.xml
website/service-worker.js
website/_redirects
```

テンプレート、CSS、JavaScript、画像、設定、契約文書が変わった場合は通常の記事操作としてcommitせず、「予期しない変更」として止めます。アプリ更新やサイト保守は別operation種別に分けます。

## 23. エラーと復旧

| 失敗地点 | 状態 | 既定の復旧 |
| --- | --- | --- |
| sync前 | ローカル変更なし | 再同期 |
| canonical化 | draftのみ | 原稿修正 |
| 翻訳 | 未commit | Provider再試行、翻訳再生成 |
| 生成・check | dirty app clone | 原因表示、修正後に同operation再実行 |
| commit後、push前 | local commitのみ | remote再確認後push、またはcommitを退避 |
| push応答不明 | remote照合が必要 | SHAを照合し、未push時だけ再push |
| Pages失敗 | main更新済み | 修正commitまたはrevert |
| HTTP確認timeout | main更新済み | pushせず公開確認だけ再実行 |

「再試行」は工程ごとに冪等にします。createの再試行で別IDを増やさず、最初のoperationIdと予約IDを使います。ただしremote競合で同IDが先に使われた場合だけ再採番します。

## 24. セキュリティ

- GitHub tokenをアプリへ取り込まず、ghへ委譲する。
- 翻訳credentialはKeychainへ保存する。
- Rendererからfilesystem、process、Keychainへ直接アクセスさせない。
- MarkdownをAST化し、許可要素だけHTMLへ出力する。
- URL schemeは `https:` と必要な `http:` だけを許可し、原則 `https:` を要求する。
- raw HTMLを捨てるのではなく入力エラーとして拒否する。
- 外部リンクへ適切な `rel` を付ける。
- subprocessをshell経由で実行しない。
- clone先と操作対象を実パスで検証し、symlinkでApplication Support外へ抜けないようにする。
- ログへ原稿全文を既定で複製しない。
- crash reportへcredential、原稿、外部URL queryを含めない。
- アプリ本体、同梱runtime、helperをDeveloper IDで署名しnotarizeする。

## 25. ログと監査

ユーザー向け履歴には次だけを表示します。

- operation種別
- 記事ID、Issue、タイトル
- 対象版
- 開始SHA、commit SHA
- generatorVersion
- 開始・終了時刻
- check結果
- deployment結果
- 本番URL
- エラー概要

詳細コマンドログでは引数と出力を保持しますが、token、Authorization header、Keychain値を伏せます。保存期間の既定は90日とし、ユーザーが履歴をエクスポート、削除できます。

## 26. テスト計画

### 26.1 unit test

- Asia/Tokyoの日付境界。
- 同日0件、1件、複数件のID採番。
- 両版にまたがるIssue採番。
- 全categories位置での `engineering` 判定。
- 0件一致、2件一致のrouting異常。
- ImportDraftからcanonical front matterへの変換。
- Markdown禁止記法。
- HTML escapingと危険URL拒否。
- sourceDigestと翻訳cache無効化。
- RSS、sitemap、Service Worker生成。
- delete後の参照消去。

### 26.2 fixture test

現行記事 `2026.8.19.1` をgolden fixtureにし、生成結果をsnapshot比較します。現在の手書きHTMLにある表、目次、6言語、RTL、保存ボタン、SEOを失わないことを確認します。

空の非工学版もfixtureにし、0記事のトップ、RSS、sitemap、Service Workerを検証します。

### 26.3 integration test

一時Git repositoryを2つ作り、次を実行します。

- 非工学記事のcreate。
- 副ジャンルにengineeringがあるcreate。
- 同日2記事の連続create。
- update。
- delete。
- 版移転。
- remote SHA競合。
- push応答が失われた後の照合。
- check失敗時にcommitされないこと。
- 予期しないCSS変更をdiff policyが止めること。

### 26.4 end-to-end test

本番とは別のprivate test repositoryとCloudflare Pages previewを用意し、`.app` からclone、生成、push、Check Run、本番HTTP確認まで通します。

### 26.5 手動QA

- ライト、ダーク。
- VoiceOver、キーボードだけの操作。
- 文字拡大。
- 長いタイトル、長いエラー、巨大Markdown。
- 日本語、英語、アラビア語プレビュー。
- オフライン起動。
- gh未インストール、未ログイン、権限不足。
- アプリ強制終了後の再開。

## 27. 実装フェーズ

### Phase 0: 公開生成器の確立

1. 現行HTMLからarticleとindexのtemplateを抽出する。
2. `content/site-content.json` と `content/redirects.json` を定義する。
3. translation cache schemaを定義する。
4. `build-site.mjs` を工学版で実装する。
5. 現行記事を再生成し、表示差分をなくす。
6. 非工学版へ同じ生成器を適用する。
7. validatorと共通契約を更新する。
8. 両版で `npm run check` を通す。

完了条件: cloneしたリポジトリだけから、既存の全公開成果物を再現できる。

### Phase 1: CLI core

1. 3repo同期。
2. cross-repo採番。
3. ImportDraft canonical化。
4. routing。
5. create/update/delete。
6. 全再生成とcheck。
7. dry-runとdiff。
8. 1commit push。
9. Check RunとHTTP確認。

完了条件: GUIなしで一連の操作を安全に自動テストできる。

### Phase 2: macOS GUI

1. 初回セットアップ。
2. ホームと同期表示。
3. Markdown入力とジャンルUI。
4. プレビュー、差分、エラー表示。
5. 記事一覧、更新、削除。
6. 操作履歴と再試行。

### Phase 3: 配布品質

1. Keychain。
2. code signing、notarization。
3. auto update。
4. crash recovery。
5. test repositoryでE2E。
6. バックアップとrevert演習。

## 28. v1の受け入れ条件

### 起動

- ghがありログイン済みなら、初回起動で3repoをcloneできる。
- 2回目以降はdirty worktreeを作らずfast-forward同期できる。
- オフラインでは過去一覧を読み取り専用で表示する。

### 追加

- ユーザー入力がMarkdownとジャンルだけで済む。
- ID、Issue、日付、order、heroPool、statusを自動設定する。
- secondary categoryにengineeringがある場合も工学版へ行く。
- 対象版だけが変更される。
- 正本と全生成物が1コミットに入る。
- push前に `npm run check` とcross-repo検証が成功する。
- Cloudflare Pagesと本番URLまで確認して「公開済み」になる。

### 削除

- 対象記事を両版統合一覧から選べる。
- Markdown、翻訳、HTML、index、トップ、RSS、sitemap、Service Workerの参照が同期して消える。
- 1コミットでpushされる。
- 本番URLと一覧系の消去を確認できる。
- revertで復旧できる。

### 安全性

- user tokenを保存しない。
- force pushしない。
- remote競合時に上書きしない。
- 予期しないファイル変更をcommitしない。
- 同じ記事を両版へ公開しない。
- 失敗後の再試行で記事を二重作成しない。

## 29. 実装開始前に確定する項目

設計上の推奨値は示していますが、次は実装着手時に明示的に確定します。

1. 翻訳Providerと一回限りのcredential設定方法。
2. 公開終了ページの状態をfront matterへ追加するか、tombstone台帳にするか。
3. アプリの配布方法。Developer ID配布か、個人利用のローカルbuildか。
4. 自動updateをv1へ含めるか。
5. 公開前の最終確認を毎回必須にするか、「検証成功なら即公開」を設定で許可するか。

推奨は、最初は個人利用の署名付きbuild、公開前確認必須、公開終了はtombstone台帳、翻訳Providerは一つだけ実装です。機能を増やす前に、Phase 0の生成器とCLI coreを安定させます。

## 30. 最短実装案

実装量をさらに減らす場合も、GUIより先にPhase 0とPhase 1を作ります。Macアプリは次の4画面だけで開始できます。

1. 同期状態
2. Markdown＋ジャンル
3. プレビュー＋差分
4. 記事一覧＋削除

起動時に毎回3repoを同期し、公開操作では対象版を全再生成して、変更された全ファイルを1コミットでpushします。これは現行の静的サイト規模に合っており、追加・削除ごとの細かな差分更新を実装するより保守しやすい構成です。
