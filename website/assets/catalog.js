(function () {
  "use strict";

  const CATEGORY_NAMES = {
    culture: "文化",
    economy: "経済",
    engineering: "工学",
    politics: "政治",
    science: "理学"
  };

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

  function updateHero(catalog, article) {
    if (!article) return;
    const hero = document.querySelector(".hero");
    if (!hero) return;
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
      articleCategories(article).forEach(function (category) {
        const link = document.createElement("a");
        link.className = "tag";
        link.href = "#" + category;
        link.textContent = CATEGORY_NAMES[category] || category;
        tags.append(link, document.createTextNode(" "));
      });
    }
    if (articleLink) articleLink.href = article.url;
    if (visual) {
      visual.href = article.url;
      visual.setAttribute("aria-label", article.title + "を読む");
    }
    const imageName = randomImage(catalog, article.category);
    if (image && imageName) {
      image.src = "/assets/images/" + imageName;
      image.dataset.randomImage = article.category;
      image.alt = (CATEGORY_NAMES[article.category] || article.category) + "ジャンルのイメージ";
    }
    if (readLater) {
      readLater.dataset.articleSlug = article.id;
      readLater.dataset.articleUrl = article.url;
      readLater.dataset.articleTitle = article.title;
      readLater.dataset.articleDate = article.date;
    }
    if (metadata[0]) {
      metadata[0].dateTime = article.date;
      metadata[0].textContent = formatDate(article.date);
    }
    if (metadata[1]) {
      metadata[1].textContent = "約" + article.readingMinutes + "分";
      metadata[1].removeAttribute("data-i18n");
    }
    if (metadata[2]) {
      metadata[2].textContent = "文 / " + article.author;
      metadata[2].removeAttribute("data-i18n");
    }
  }

  function updateList(articles) {
    const list = document.querySelector(".article-list");
    if (!list) return;
    list.textContent = "";
    articles.forEach(function (article) {
      const link = document.createElement("a");
      link.className = "article-row";
      link.href = article.url;

      const time = document.createElement("time");
      time.dateTime = article.date;
      time.textContent = formatDate(article.date);
      const title = document.createElement("h3");
      title.textContent = article.title;
      const category = document.createElement("span");
      category.className = "article-row-category";
      category.append(document.createTextNode(articleCategories(article).map(function (id) { return CATEGORY_NAMES[id] || id; }).join(" / ") + " "));
      const favorite = document.createElement("span");
      favorite.className = "favorite-indicator";
      favorite.dataset.favoriteIndicator = article.id;
      favorite.setAttribute("aria-label", "お気に入り");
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
    Object.keys(CATEGORY_NAMES).forEach(function (category) {
      const count = articles.filter(function (article) { return articleCategories(article).includes(category); }).length;
      const target = document.querySelector("#" + category + " .category-count");
      if (target) target.textContent = String(count).padStart(2, "0");
    });
  }

  function updateFooter(article) {
    const link = document.querySelector(".footer-links a[href^='/articles/']");
    if (!link || !article) return;
    link.href = article.url;
    link.textContent = "最新記事";
    link.removeAttribute("data-i18n");
  }

  async function loadCatalog() {
    try {
      const response = await fetch("/api/catalog", { headers: { accept: "application/json" } });
      if (!response.ok) throw new Error("catalog request failed: " + response.status);
      const catalog = await response.json();
      const articles = visibleArticles(catalog);
      updateHero(catalog, articles[0]);
      updateList(articles);
      updateCounts(articles);
      updateFooter(articles[0]);
      document.dispatchEvent(new CustomEvent("kizi:catalog-rendered"));
    } catch (error) {
      console.warn("kizi catalog could not be loaded; using embedded fallback", error);
    }
  }

  loadCatalog();
})();
