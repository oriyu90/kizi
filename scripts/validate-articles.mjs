import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const articlesDirectory = path.join(root, "website/articles");
const manifest = JSON.parse(await readFile(path.join(articlesDirectory, "index.json"), "utf8"));
const idPattern = /^(\d{4})\.(\d{1,2})\.(\d{1,2})\.([1-9]\d*)$/;
const allowedCategories = new Set(["culture", "economy", "engineering", "politics", "science"]);
const requiredTranslations = ["en", "pt", "de", "zh-CN", "ar"];
const errors = [];

const entries = await readdir(articlesDirectory, { withFileTypes: true });
const files = entries.filter((entry) => entry.isFile() && entry.name.endsWith(".html"));
const directories = entries.filter((entry) => entry.isDirectory());
if (directories.length) errors.push(`記事ディレクトリは禁止です: ${directories.map((entry) => entry.name).join(", ")}`);

const seen = new Set();
for (const article of manifest.articles) {
  const match = idPattern.exec(article.id);
  if (!match) {
    errors.push(`記事IDの形式が不正です: ${article.id}`);
    continue;
  }
  const [, year, month, day, order] = match;
  const expectedDate = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  if (article.date !== expectedDate) errors.push(`${article.id}: dateは${expectedDate}である必要があります`);
  if (Number(order) !== article.order) errors.push(`${article.id}: orderは${order}である必要があります`);
  const date = new Date(`${expectedDate}T00:00:00Z`);
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() + 1 !== Number(month) || date.getUTCDate() !== Number(day)) errors.push(`${article.id}: 実在しない日付です`);
  if (!allowedCategories.has(article.category)) errors.push(`${article.id}: 未定義ジャンル ${article.category}`);
  for (const category of article.secondaryCategories || []) if (!allowedCategories.has(category)) errors.push(`${article.id}: 未定義ジャンル ${category}`);
  if (seen.has(article.id)) errors.push(`記事IDが重複しています: ${article.id}`);
  seen.add(article.id);

  const articlePath = path.join(articlesDirectory, `${article.id}.html`);
  try {
    const html = await readFile(articlePath, "utf8");
    if (!html.includes(`data-article-slug="${article.id}"`)) errors.push(`${article.id}: HTML内の記事IDが一致しません`);
    if (!html.includes(`https://kizi.pages.dev/articles/${article.id}`)) errors.push(`${article.id}: canonical URLが一致しません`);
    if (!html.includes("data-favorite-toggle")) errors.push(`${article.id}: お気に入りボタンがありません`);
    if (!html.includes("data-read-later-toggle")) errors.push(`${article.id}: あとで読むボタンがありません`);
    for (const language of requiredTranslations) {
      const marker = `data-article-translation="${language}"`;
      if (html.split(marker).length !== 2) errors.push(`${article.id}: ${language}翻訳は同じHTML内に1つ必要です`);
    }
  } catch {
    errors.push(`${article.id}: 記事ファイルがありません`);
  }
}

for (const file of files) {
  const id = file.name.slice(0, -5);
  if (!seen.has(id)) errors.push(`index.jsonにない記事ファイルです: ${file.name}`);
}

for (const category of allowedCategories) {
  const pool = manifest.imagePools[category];
  if (!Array.isArray(pool) || pool.length !== 4) {
    errors.push(`${category}: 画像は4枚ちょうど必要です`);
    continue;
  }
  for (const image of pool) {
    try { await access(path.join(root, "website/assets/images", image)); }
    catch { errors.push(`${category}: 画像がありません: ${image}`); }
  }
}

if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join("\n"));
  process.exit(1);
}
console.log(`Validated ${manifest.articles.length} article file and 5 × 4 image assets.`);
