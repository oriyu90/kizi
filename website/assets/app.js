const KIZI_IMAGES = {
  culture: ["culture-2026-01.webp", "culture-2026-02.webp", "culture-2026-03.webp", "culture-2026-04.webp"],
  economy: ["economy-2026-01.webp", "economy-2026-02.webp", "economy-2026-03.webp", "economy-2026-04.webp"],
  engineering: ["engineering-2026-01.webp", "engineering-2026-02.webp", "engineering-2026-03.webp", "engineering-2026-04.webp"],
  politics: ["politics-2026-01.webp", "politics-2026-02.webp", "politics-2026-03.webp", "politics-2026-04.webp"],
  science: ["science-2026-01.webp", "science-2026-02.webp", "science-2026-03.webp", "science-2026-04.webp"]
};

function initRandomImages() {
  document.querySelectorAll("[data-random-image]").forEach((image) => {
    const category = image.dataset.randomImage;
    const choices = KIZI_IMAGES[category];
    if (!choices?.length) return;
    const pick = choices[Math.floor(Math.random() * choices.length)];
    image.src = `/assets/images/${pick}`;
    image.dataset.selectedImage = pick;
  });
}

function initMenu() {
  const button = document.querySelector("[data-menu-toggle]");
  const nav = document.querySelector("[data-main-nav]");
  if (!button || !nav) return;

  button.addEventListener("click", () => {
    const open = nav.classList.toggle("is-open");
    document.body.classList.toggle("menu-open", open);
    button.setAttribute("aria-expanded", String(open));
  });
  nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => {
    nav.classList.remove("is-open");
    document.body.classList.remove("menu-open");
    button.setAttribute("aria-expanded", "false");
  }));
}

function initReadingProgress() {
  const progress = document.querySelector("[data-reading-progress]");
  const article = document.querySelector("[data-article-body]");
  if (!progress || !article) return;

  const update = () => {
    const start = article.offsetTop;
    const end = start + article.offsetHeight - window.innerHeight;
    const value = Math.min(1, Math.max(0, (window.scrollY - start) / Math.max(1, end - start)));
    progress.style.width = `${value * 100}%`;
  };
  update();
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
}

initRandomImages();
initMenu();
initReadingProgress();
