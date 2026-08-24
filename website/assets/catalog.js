(function () {
  "use strict";

  const FALLBACK_CATEGORY_NAMES = {
    culture: "文化",
    economy: "経済",
    engineering: "工学",
    politics: "政治",
    science: "理学"
  };

  let loadedCatalog = null;

  function locale() {
    return window.KiziLocale || {
      t: (key) => FALLBACK_CATEGORY_NAMES[key] || key,
      message: (key, values) => values?.title || FALLBACK_CATEGORY_NAMES[values?.category] || key,
      categoryName: (category) => FALLBACK_CATEGORY_NAMES[category] || category,
      localizedArticle: (article) => article,
      readingMinutes: (minutes) => `約${minutes}分`,
      byline: (author) => `文 / ${author}`
    };
  }

  function selectedEdition() {
    const value = new URLSearchParams(location.search).get("edition");
    return value === "engineering" || value === "other" ? value : null;
  }

  function visibleArticles(catalog) {
    const edition = selectedEdition();
    return edition ? catalog.articles.filter((article) => article.edition === edition) : catalog.articles;
  }

  function formatDate(value) {
    return String(value || "").replace(/-/g, ".");
  }

  function articleCategories(article) {
    return [article.category].concat(article.secondaryCategories || []);
  }

  function randomImage(catalog, category) {
    const choices = catalog.imagePools && catalog.imagePools[category];
    if (!Array.isArray(choices) || !choices.length) return null;
    return choices[Math.floor(Math.random() * choices.length)];
  }

  function updateHero(catalog, sourceArticle) {
    if (!sourceArticle) return;
    const hero = document.querySelector(".hero");
    if (!hero) return;
    const i18n = locale();
    const article = i18n.localizedArticle(sourceArticle);
    const title = hero.querySelector(".hero-title");
    const deck = hero.querySelector(".hero-deck");
    const tags = hero.querySelector(".hero-copy .eyebrow + div");
    const articleLink = hero.querySelector(".hero-link");
    const visual = hero.querySelector(".hero-visual");
    const image = visual && visual.querySelector("img");
    const readLater = hero.querySelector("[data-read-later-toggle]");
    const metadata = hero.querySelectorAll(".hero-meta > *");

    if (title) {
      title.textContent = article.title;
      title.removeAttribute("data-i18n");
    }
    if (deck) {
      deck.textContent = article.description;
      deck.removeAttribute("data-i18n");
    }
    if (tags) {
      tags.textContent = "";
      articleCategories(sourceArticle).forEach((category) => {
        const link = document.createElement("a");
        link.className = "tag";
        link.href = `#${category}`;
        link.textContent = i18n.categoryName(category);
        tags.append(link, document.createTextNode(" "));
      });
    }
    if (articleLink) articleLink.href = sourceArticle.url;
    if (visual) {
      visual.href = sourceArticle.url;
      visual.setAttribute("aria-label", i18n.message("readArticleLabel", { title: article.title }));
    }
    const imageName = randomImage(catalog, sourceArticle.category);
    if (image && imageName) {
      image.src = `/assets/images/${imageName}`;
      image.dataset.randomImage = sourceArticle.category;
      image.alt = i18n.message("categoryImageAlt", { category: i18n.categoryName(sourceArticle.category) });
    }
    if (readLater) {
      readLater.dataset.articleSlug = sourceArticle.id;
      readLater.dataset.articleUrl = sourceArticle.url;
      readLater.dataset.articleTitle = article.title;
      readLater.dataset.articleDate = sourceArticle.date;
    }
    if (metadata[0]) {
      metadata[0].dateTime = sourceArticle.date;
      metadata[0].textContent = formatDate(sourceArticle.date);
    }
    if (metadata[1]) {
      metadata[1].textContent = i18n.readingMinutes(sourceArticle.readingMinutes);
      metadata[1].removeAttribute("data-i18n");
    }
    if (metadata[2]) {
      metadata[2].textContent = i18n.byline(sourceArticle.author);
      metadata[2].removeAttribute("data-i18n");
    }
    const description = document.querySelector('meta[name="description"]');
    if (description) description.content = article.description;
  }

  function updateList(sourceArticles) {
    const list = document.querySelector(".article-list");
    if (!list) return;
    const i18n = locale();
    list.textContent = "";
    sourceArticles.forEach((sourceArticle) => {
      const article = i18n.localizedArticle(sourceArticle);
      const link = document.createElement("a");
      link.className = "article-row";
      link.href = sourceArticle.url;

      const time = document.createElement("time");
      time.dateTime = sourceArticle.date;
      time.textContent = formatDate(sourceArticle.date);
      const title = document.createElement("h3");
      title.textContent = article.title;
      const category = document.createElement("span");
      category.className = "article-row-category";
      category.append(document.createTextNode(articleCategories(sourceArticle).map((id) => i18n.categoryName(id)).join(" / ") + " "));
      const favorite = document.createElement("span");
      favorite.className = "favorite-indicator";
      favorite.dataset.favoriteIndicator = sourceArticle.id;
      favorite.setAttribute("aria-label", i18n.t("favorites"));
      favorite.textContent = "★";
      category.append(favorite);
      const arrow = document.createElement("span");
      arrow.className = "article-row-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "↗";
      link.append(time, title, category, arrow);
      list.append(link);
    });
  }

  function updateCounts(articles) {
    Object.keys(FALLBACK_CATEGORY_NAMES).forEach((category) => {
      const count = articles.filter((article) => articleCategories(article).includes(category)).length;
      const target = document.querySelector(`#${category} .category-count`);
      if (target) target.textContent = String(count).padStart(2, "0");
    });
  }

  function updateFooter(article) {
    const link = document.querySelector(".footer-links a[href^='/articles/']");
    if (!link || !article) return;
    link.href = article.url;
    link.textContent = locale().t("latestArticle");
    link.removeAttribute("data-i18n");
  }

  function renderCatalog(catalog) {
    const articles = visibleArticles(catalog);
    updateHero(catalog, articles[0]);
    updateList(articles);
    updateCounts(articles);
    updateFooter(articles[0]);
    document.dispatchEvent(new CustomEvent("kizi:catalog-rendered"));
  }

  async function loadCatalog() {
    try {
      const response = await fetch("/api/catalog", { headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(`catalog request failed: ${response.status}`);
      loadedCatalog = await response.json();
      window.KiziCatalog = loadedCatalog;
      renderCatalog(loadedCatalog);
    } catch (error) {
      console.warn("kizi catalog could not be loaded; using embedded fallback", error);
    }
  }

  document.addEventListener("kizi:languagechange", () => {
    if (loadedCatalog) renderCatalog(loadedCatalog);
  });

  loadCatalog();
})();
