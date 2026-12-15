// Also injected into tabs opened before an extension update. Keep initialization idempotent.
(() => {
  const version = "1.11.0";
  if (globalThis.AmazonFitPage?.version === version) return;
  globalThis.AmazonFitPage?.dispose();
  const badgeClass = "amazon-fit-checker-badge";
  const focusClass = "amazon-fit-checker-focused";
  const classes = [
    "amazon-fit-checker-match", "amazon-fit-checker-no", "amazon-fit-checker-uncertain"
  ];
  let results = [];
  let language = "zh";
  let sourceUrl = "";
  let timer = 0;
  let focusTimer = 0;
  let focusedAsin = "";
  const normalizeAsin = (value) => String(value || "").trim().toUpperCase();
  const normalizePageUrl = (value) => {
    if (globalThis.AmazonFitPageIdentity?.pageIdentity) {
      return globalThis.AmazonFitPageIdentity.pageIdentity(value);
    }
    try {
      const url = new URL(value);
      url.hash = "";
      for (const key of [...url.searchParams.keys()]) {
        if (
          ["qid", "xpid", "crid", "sprefix", "ref", "ref_", "sr"].includes(key.toLowerCase()) ||
          key.toLowerCase().startsWith("pd_rd_")
        ) {
          url.searchParams.delete(key);
        }
      }
      url.searchParams.sort();
      return url.href;
    } catch {
      return "";
    }
  };
  const samePage = (left, right) =>
    Boolean(normalizePageUrl(left)) && normalizePageUrl(left) === normalizePageUrl(right);
  const asinFromUrl = (value) => {
    try {
      return normalizeAsin(new URL(value, location.origin).pathname.match(
        /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i
      )?.[1]);
    } catch {
      return "";
    }
  };
  const cards = () => {
    const primary = [...document.querySelectorAll(
      '[data-component-type="s-search-result"][data-asin]'
    )].filter((card) => normalizeAsin(card.getAttribute("data-asin")));
    const primarySet = new Set(primary);
    const fallback = [...document.querySelectorAll("#search [data-asin]")]
      .filter((card) => {
        if (primarySet.has(card) || card.closest('[data-component-type="s-search-result"][data-asin]')) {
          return false;
        }
        const asin = normalizeAsin(card.getAttribute("data-asin"));
        if (!/^[A-Z0-9]{10}$/.test(asin)) return false;
        const hasMatchingProductLink = [...card.querySelectorAll("a[href]")]
          .some((link) => asinFromUrl(link.href) === asin);
        return hasMatchingProductLink &&
          Boolean(card.querySelector("img, h2, [data-cy='title-recipe']"));
      });
    return [...primary, ...fallback];
  };
  const classFor = (verdict) => verdict === "yes" ? classes[0] : verdict === "no" ? classes[1] : classes[2];

  function markerText(result) {
    const labels = language === "en"
      ? {
          yes: "Strong match", no: "Unlikely match", uncertain: "Possible match",
          unavailable: "Needs review · Details unavailable",
          high: "High confidence", medium: "Medium confidence", low: "Low confidence",
          unknown: "Confidence unavailable"
        }
      : {
          yes: "高度符合", no: "不太符合", uncertain: "可能符合",
          unavailable: "待核实 · 详情未读取",
          high: "高置信", medium: "中置信", low: "低置信", unknown: "置信度未知"
        };
    if (result.detailUnavailable) return `⚠ ${labels.unavailable}`;
    const confidence = Number.isFinite(result.confidence) ? result.confidence : null;
    const level = confidence === null ? "unknown" : confidence >= .8 ? "high" : confidence >= .6 ? "medium" : "low";
    return `${result.verdict === "yes" ? "✨" : result.verdict === "no" ? "⛔" : "🔎"} ` +
      `${labels[result.verdict] || labels.uncertain} · ${labels[level]}` +
      (confidence === null ? "" : ` ${Math.round(confidence * 100)}%`);
  }

  function mark(card, result) {
    const expectedClass = classFor(result.verdict);
    for (const name of classes) {
      if (card.classList.contains(name) !== (name === expectedClass)) {
        card.classList.toggle(name, name === expectedClass);
      }
    }
    const asin = normalizeAsin(result.asin);
    const text = markerText(result);
    let badge = card.querySelector(`.${badgeClass}`);
    if (!badge || badge.dataset.asin !== asin) {
      card.querySelectorAll(`.${badgeClass}`).forEach((node) => node.remove());
      badge = document.createElement("span");
      badge.dataset.asin = asin;
      card.prepend(badge);
    }
    const confidenceLevel = !Number.isFinite(result.confidence)
      ? "unknown"
      : result.confidence >= .8 ? "high" : result.confidence >= .6 ? "medium" : "low";
    const badgeClasses = `${badgeClass} ${badgeClass}--${result.verdict} ${badgeClass}--confidence-${confidenceLevel}`;
    if (badge.className !== badgeClasses) badge.className = badgeClasses;
    if (badge.textContent !== text) {
      badge.textContent = text;
      badge.setAttribute("aria-label", text);
    }
    if (focusedAsin === asin && !card.classList.contains(focusClass)) {
      card.classList.add(focusClass);
    }
  }

  function clear(card) {
    for (const name of [...classes, focusClass]) {
      if (card.classList.contains(name)) card.classList.remove(name);
    }
    card.querySelectorAll(`.${badgeClass}`).forEach((badge) => badge.remove());
  }

  function render() {
    const sourceMatches = samePage(sourceUrl, location.href);
    const byAsin = new Map(
      (sourceMatches ? results : [])
        .map((result) => [normalizeAsin(result.asin), result])
        .filter(([asin]) => asin)
    );
    const allCards = cards();
    const loadedAsins = [...new Set(allCards.map((card) => normalizeAsin(card.getAttribute("data-asin"))))];
    const markedAsins = new Set();
    for (const card of allCards) {
      const asin = normalizeAsin(card.getAttribute("data-asin"));
      const result = byAsin.get(asin);
      if (result) {
        mark(card, result);
        markedAsins.add(asin);
      } else {
        clear(card);
      }
    }
    const detailRoot = document.querySelector("#ppd") || document.querySelector("#dp");
    if (!allCards.length && detailRoot) {
      const currentAsin = normalizeAsin(
        location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1] ||
        document.querySelector("#ASIN")?.value
      );
      const result = byAsin.get(currentAsin);
      if (result) {
        mark(detailRoot, result);
        loadedAsins.push(currentAsin);
        markedAsins.add(currentAsin);
      } else clear(detailRoot);
    }
    // Discard our own mutations, so restoring a badge cannot cause an observer loop.
    observer.takeRecords();
    const expectedAsins = loadedAsins.filter((asin) => byAsin.has(asin));
    const report = {
      url: location.href,
      sourceMatches,
      loadedAsins,
      markedAsins: [...markedAsins],
      renderedCount: markedAsins.size,
      expectedCount: expectedAsins.length,
      missingAsins: expectedAsins.filter((asin) => !markedAsins.has(asin))
    };
    publishStatus(report);
    return report;
  }

  function findSearchCard(asin) {
    return cards().find((card) =>
      normalizeAsin(card.getAttribute("data-asin")) === asin &&
      card.getClientRects().length
    ) || null;
  }

  const waitForPageUpdate = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));

  async function findCardAfterLoading(asin) {
    const originalTop = window.scrollY ||
      document.scrollingElement?.scrollTop ||
      document.documentElement?.scrollTop ||
      0;
    const viewportHeight = Math.max(500, window.innerHeight || 800);
    let bottomStalls = 0;

    for (let step = 0; step < 24; step += 1) {
      const loadedCard = findSearchCard(asin);
      if (loadedCard) return loadedCard;

      const scrollRoot = document.scrollingElement || document.documentElement;
      const currentTop = window.scrollY || scrollRoot?.scrollTop || 0;
      const currentHeight = scrollRoot?.scrollHeight ||
        document.body?.scrollHeight ||
        viewportHeight;
      const maximumTop = Math.max(0, currentHeight - viewportHeight);

      if (currentTop >= maximumTop - 2) {
        await waitForPageUpdate(300);
        const updatedHeight = scrollRoot?.scrollHeight ||
          document.body?.scrollHeight ||
          viewportHeight;
        const updatedMaximumTop = Math.max(0, updatedHeight - viewportHeight);
        if (updatedMaximumTop <= maximumTop + 2 && currentTop >= updatedMaximumTop - 2) {
          bottomStalls += 1;
        } else {
          bottomStalls = 0;
        }
        if (bottomStalls >= 2) break;
        continue;
      }

      bottomStalls = 0;
      const nextTop = Math.min(maximumTop, currentTop + Math.round(viewportHeight * 0.82));
      window.scrollTo({ top: nextTop, behavior: "auto" });
      await waitForPageUpdate(220);
    }

    window.scrollTo({ top: originalTop, behavior: "auto" });
    return null;
  }

  function publishStatus(report) {
    try {
      const runtime = globalThis.chrome?.runtime;
      if (!runtime?.sendMessage) return;
      runtime.sendMessage({ type: "PAGE_RENDER_STATUS", report }).catch(() => {});
    } catch {
      // The renderer can also run in a page context without extension messaging.
    }
  }

  async function focus(asin, expectedUrl) {
    const pageMatches = samePage(expectedUrl, location.href) &&
      samePage(sourceUrl, location.href);
    asin = normalizeAsin(asin);
    if (!pageMatches) {
      return { ok: false, reason: "different-page" };
    }
    render();
    let target = findSearchCard(asin);
    if (!target && /^\/s\/?$/i.test(location.pathname)) {
      target = await findCardAfterLoading(asin);
    }
    const detailRoot = document.querySelector("#ppd") || document.querySelector("#dp");
    const detailAsin = normalizeAsin(location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1]);
    const card = target || (detailAsin === asin ? detailRoot : null);
    if (!card) return { ok: false, reason: "not-loaded" };
    document.querySelectorAll(`.${focusClass}`).forEach((node) => node.classList.remove(focusClass));
    clearTimeout(focusTimer);
    focusedAsin = asin;
    card.classList.add(focusClass);
    try {
      card.scrollIntoView({
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "center",
        inline: "nearest"
      });
    } catch {
      card.scrollIntoView();
    }
    setTimeout(() => {
      const bounds = card.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) {
        window.scrollBy({
          top: bounds.top + bounds.height / 2 - window.innerHeight / 2,
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
        });
      }
    }, 80);
    focusTimer = setTimeout(() => {
      focusedAsin = "";
      document.querySelectorAll(`.${focusClass}`).forEach((node) => node.classList.remove(focusClass));
      observer.takeRecords();
    }, 4500);
    observer.takeRecords();
    return { ok: true, asin };
  }

  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(render, 180);
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["class", "data-asin"]
  });
  globalThis.AmazonFitPage = {
    version,
    update(nextResults, nextLanguage, nextSourceUrl) {
      results = Array.isArray(nextResults) ? nextResults : [];
      language = nextLanguage === "en" ? "en" : "zh";
      sourceUrl = nextSourceUrl || location.href;
      return render();
    },
    snapshot: render,
    focus,
    dispose() {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(focusTimer);
    }
  };
})();
