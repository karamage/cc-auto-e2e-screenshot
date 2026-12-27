(() => {
  const root = document.documentElement;
  const THEME_KEY = "cc-e2e-site-theme";

  // 1. Theme toggle (Light / Dark)
  const saved = localStorage.getItem(THEME_KEY);
  if (saved === "light" || saved === "dark") {
    root.setAttribute("data-theme", saved);
  }

  const themeBtn = document.querySelector("[data-theme-toggle]");
  const updateThemeLabel = () => {
    if (!themeBtn) return;
    const isDark =
      root.getAttribute("data-theme") === "dark" ||
      (!root.hasAttribute("data-theme") &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    const labelLight = themeBtn.getAttribute("data-label-light") || "Light";
    const labelDark = themeBtn.getAttribute("data-label-dark") || "Dark";
    themeBtn.textContent = isDark ? labelLight : labelDark;
    themeBtn.setAttribute("aria-pressed", String(isDark));
  };

  if (themeBtn) {
    updateThemeLabel();
    themeBtn.addEventListener("click", () => {
      const currentlyDark =
        root.getAttribute("data-theme") === "dark" ||
        (!root.hasAttribute("data-theme") &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);
      const next = currentlyDark ? "light" : "dark";
      root.setAttribute("data-theme", next);
      localStorage.setItem(THEME_KEY, next);
      updateThemeLabel();
    });
  }

  // 2. Hero screenshot language preview switch & lightbox inspection
  const heroSource = document.querySelector("[data-hero-webp]");
  const heroImg = document.querySelector("[data-hero-img]");
  const langButtons = document.querySelectorAll("[data-shot-lang]");
  const lightbox = document.querySelector("[data-lightbox]");
  const lightboxImg = document.querySelector("[data-lightbox-img]");
  const lightboxClose = document.querySelector("[data-lightbox-close]");
  const zoomTriggers = document.querySelectorAll("[data-zoom-open]");

  langButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-shot-lang");
      if (!target || !heroImg) return;
      const webp = btn.getAttribute("data-webp");
      const png = btn.getAttribute("data-png");
      if (heroSource && webp) heroSource.setAttribute("srcset", webp);
      if (png) heroImg.setAttribute("src", png);
      langButtons.forEach((b) =>
        b.setAttribute("aria-pressed", String(b === btn)),
      );
    });
  });

  const openLightbox = () => {
    if (!lightbox || !lightboxImg || !heroImg) return;
    lightboxImg.setAttribute("src", heroImg.currentSrc || heroImg.src);
    lightboxImg.setAttribute("alt", heroImg.alt);
    lightbox.setAttribute("data-open", "true");
    document.body.style.overflow = "hidden";
    if (lightboxClose instanceof HTMLElement) lightboxClose.focus();
  };

  const closeLightbox = () => {
    if (!lightbox) return;
    lightbox.setAttribute("data-open", "false");
    document.body.style.overflow = "";
  };

  zoomTriggers.forEach((el) => {
    el.addEventListener("click", openLightbox);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openLightbox();
      }
    });
  });
  if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);
  if (lightbox) {
    lightbox.addEventListener("click", (e) => {
      if (e.target === lightbox) closeLightbox();
    });
  }

  // 3. Variant comparison demo (Side-by-side / Light / Dark + C key shortcut)
  const compareGrid = document.querySelector("[data-compare-grid]");
  const compareBtns = document.querySelectorAll("[data-compare-mode]");

  const setCompareMode = (mode) => {
    if (!compareGrid) return;
    compareGrid.setAttribute("data-mode", mode);
    compareBtns.forEach((b) =>
      b.setAttribute(
        "aria-pressed",
        String(b.getAttribute("data-compare-mode") === mode),
      ),
    );
  };

  compareBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-compare-mode");
      if (mode) setCompareMode(mode);
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeLightbox();
      return;
    }
    if (
      e.key.toLowerCase() === "c" &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      compareGrid &&
      !(document.activeElement instanceof HTMLInputElement) &&
      !(document.activeElement instanceof HTMLTextAreaElement)
    ) {
      const current = compareGrid.getAttribute("data-mode") || "side";
      setCompareMode(current === "side" ? "single" : "side");
    }
  });
})();
