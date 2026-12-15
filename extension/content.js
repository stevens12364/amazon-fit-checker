let lastMarkedResults = [];
let lastMarkedSourceUrl = "";
let lastMarkedLanguage = "zh";

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "EXTRACT_PRODUCTS") {
    extractProducts(
      message.scope,
      message.runId,
      message.knownAsins || [],
      message.analysisContext || null
    )
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error?.message || "读取 Amazon 页面失败。" }));
    return true;
  }

  if (message?.type === "RENDER_RESULTS") {
    try {
      sendResponse({
        ok: true,
        ...renderResults(
          message.results || [],
          message.language || currentUiLanguage,
          message.sourceUrl || location.href
        )
      });
    } catch (error) {
      sendResponse({
        ok: false,
        reason: error?.code,
        error: error?.message || "无法标记商品卡片。"
      });
    }
  }

  if (message?.type === "FOCUS_RESULT") {
    Promise.resolve()
      .then(() => {
        renderResults(
          Array.isArray(message.results) ? message.results : lastMarkedResults,
          message.language || currentUiLanguage,
          message.sourceUrl || location.href
        );
        return globalThis.AmazonFitPage.focus(
          message.asin,
          message.sourceUrl || location.href
        );
      })
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({
        ok: false,
        reason: error?.code,
        error: error?.message || "无法定位商品卡片。"
      }));
    return true;
  }

  if (message?.type === "GET_LOADED_ASINS") {
    try {
      sendResponse({
        ok: true,
        url: location.href,
        asins: getLoadedSearchAsins()
      });
    } catch (error) {
      sendResponse({ ok: false, error: error?.message || "无法扫描当前商品。" });
    }
  }
});

async function extractProducts(scope, runId = "", knownAsinList = [], analysisContext = null) {
  if (scope === "current") {
    const product = extractCurrentProduct();
    if (product && analysisContext) {
      await analyzeProductBatch([product], runId, analysisContext, 1, 1);
    }
    return { products: product ? [product] : [], totalResults: null };
  }

  const cards = Array.from(document.querySelectorAll(
    '#search [data-component-type="s-search-result"][data-asin], ' +
    '[data-component-type="s-search-result"][data-asin]'
  ));
  const seen = new Set();
  const products = [];

  const knownAsins = new Set(
    knownAsinList.map((asin) => String(asin || "").trim().toUpperCase()).filter(Boolean)
  );
  let skippedKnownCount = 0;

  for (const card of cards) {
    const asin = (card.getAttribute("data-asin") || "").trim();
    const heading = card.querySelector("h2");
    const link = heading?.querySelector("a[href]") || card.querySelector("a.a-link-normal.s-no-outline[href]");
    const titleNode = heading?.querySelector("span") || heading;
    const title = normalizeText(titleNode?.innerText || link?.getAttribute("aria-label") || "");
    if (!asin || !title || seen.has(asin)) continue;

    seen.add(asin);
    if (knownAsins.has(asin.toUpperCase())) {
      skippedKnownCount += 1;
      continue;
    }
    const productUrl = /^[A-Z0-9]{10}$/i.test(asin)
      ? new URL(`/dp/${asin}`, location.origin).href
      : toAbsoluteUrl(link?.getAttribute("href"));
    products.push({
      asin,
      title,
      url: productUrl,
      rating: extractRating(card),
      details: extractSearchCardDetails(card),
      images: extractProductImages(card, "search_result"),
      sourceType: "search_result",
      selectedOfferPrice: ""
    });
  }

  return {
    products: await readDetailPages(products, runId, analysisContext),
    totalResults: extractTotalResults(),
    skippedKnownCount
  };
}

function extractCurrentProduct() {
  const titleNode = document.querySelector("#productTitle");
  if (!titleNode) return null;

  const title = normalizeText(titleNode.innerText);
  if (!title) return null;
  const detailExtraction = extractProductDetails(document);

  return {
    asin: extractAsinFromUrl() || document.querySelector("#ASIN")?.value || "",
    title,
    url: location.href,
    rating: normalizeText(document.querySelector("#acrPopover")?.getAttribute("title") || ""),
    details: detailExtraction.text,
    detailsTruncated: detailExtraction.truncated,
    images: extractProductImages(document, "product_detail"),
    sourceType: "product_detail",
    selectedOfferPrice: extractSelectedOfferPrice(),
    currentSelections: extractCurrentSelections()
  };
}

function extractSearchCardDetails(card) {
  const clone = card.cloneNode(true);
  stripPriceAndUiElements(clone);
  const lines = (clone.innerText || clone.textContent || "")
    .split(/\n+/)
    .map(normalizeText)
    .filter(Boolean)
    .filter((line) => !looksLikeListingPriceOrPromotion(line));
  return [...new Set(lines)].join("\n").slice(0, 1800);
}

function extractProductDetails(root = document) {
  const selectors = [
    "#productFactsDesktopExpander",
    "#productFactsDesktop_feature_div",
    "#featurebullets_feature_div",
    "#productOverview_feature_div",
    "#feature-bullets",
    "#productDescription",
    "#productDescription_feature_div",
    "#aplus_feature_div",
    "#aplus",
    "#detailBullets_feature_div",
    "#detailBulletsWrapper_feature_div",
    "#productDetails_feature_div",
    "#productDetails_db_sections",
    "#productDetails_techSpec_section_1",
    "#technicalSpecifications_section_1",
    "#prodDetails",
    "#importantInformation"
  ];
  const pieces = [];

  for (const selector of selectors) {
    for (const node of root.querySelectorAll(selector)) {
      const clone = node.cloneNode(true);
      stripPriceAndUiElements(clone);
      stripUnrelatedProductModules(clone);
      const text = (clone.innerText || clone.textContent || "")
        .split(/\n+/)
        .map(normalizeText)
        .filter(Boolean)
        .filter((line) => !looksLikeListingPriceOrPromotion(line));
      pieces.push(...text);
    }
  }

  const text = [...new Set(pieces)].join("\n");
  return {
    text: text.slice(0, 26000),
    truncated: text.length > 26000
  };
}

function extractProductImages(root, sourceType) {
  const selectors = sourceType === "product_detail"
    ? ["#landingImage", "#imgTagWrapperId img", "#altImages img"]
    : ["img.s-image", "img[data-a-dynamic-image]"];
  const urls = [];

  for (const selector of selectors) {
    for (const image of root.querySelectorAll(selector)) {
      const candidates = getImageCandidates(image);
      const isGalleryThumbnail = sourceType === "product_detail" &&
        image.closest("#altImages") &&
        image !== root.querySelector("#landingImage");
      const selected = isGalleryThumbnail
        ? candidates.find((candidate) =>
            (candidate.source === "dynamic" || candidate.source === "hires") &&
            isAmazonImageUrl(toAbsoluteUrl(candidate.url)))
        : candidates.find((candidate) => isAmazonImageUrl(toAbsoluteUrl(candidate.url)));
      if (selected) urls.push(selected.url);
    }
  }

  const unique = [...new Set(urls.map(toAbsoluteUrl).filter(isAmazonImageUrl))];
  return unique.slice(0, sourceType === "product_detail" ? 6 : 1);
}

function getImageCandidates(image) {
  const candidates = [];
  const dynamicValue = image.getAttribute("data-a-dynamic-image");
  if (dynamicValue) {
    try {
      const images = Object.entries(JSON.parse(dynamicValue))
        .map(([url, dimensions]) => ({
          url,
          width: Number(dimensions?.[0]) || 0,
          height: Number(dimensions?.[1]) || 0,
          source: "dynamic"
        }))
        .filter((entry) => entry.url && Math.min(entry.width, entry.height) >= 160);
      images.sort((left, right) => {
        const leftArea = left.width * left.height;
        const rightArea = right.width * right.height;
        const leftPreferred = Math.max(left.width, left.height) <= 1600;
        const rightPreferred = Math.max(right.width, right.height) <= 1600;
        if (leftPreferred !== rightPreferred) return leftPreferred ? -1 : 1;
        return leftPreferred ? rightArea - leftArea : leftArea - rightArea;
      });
      if (images[0]) candidates.push(images[0]);
    } catch {
      // Ignore malformed responsive-image metadata and use the image element URL.
    }
  }

  for (const attribute of ["data-old-hires", "currentSrc", "src", "data-src"]) {
    const url = attribute === "currentSrc"
      ? image.currentSrc
      : image.getAttribute(attribute);
    if (url && !candidates.some((candidate) => candidate.url === url)) {
      candidates.push({ url, source: attribute === "data-old-hires" ? "hires" : "element" });
    }
  }
  return candidates;
}

function isAmazonImageUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "m.media-amazon.com" ||
      host.endsWith(".ssl-images-amazon.com") ||
      host === "images-amazon.com";
  } catch {
    return false;
  }
}

function stripPriceAndUiElements(root) {
  root.querySelectorAll([
    ".a-price",
    ".a-offscreen",
    "[data-a-strike]",
    "[class*='price']",
    "button",
    "input",
    "select",
    "script",
    "style",
    "nav",
    "[aria-hidden='true']"
  ].join(",")).forEach((node) => node.remove());
}

function stripUnrelatedProductModules(root) {
  root.querySelectorAll([
    "#reviewsMedley", "#customerReviews", "[data-hook='review']", "[data-hook='review-author']",
    "#deliveryBlockMessage", "[id*='delivery-block']", "[id*='address']", "textarea", "[contenteditable]",
    "#nav-main",
    "#nav-subnav",
    "#nav-belt",
    "footer",
    "[id*='recommend']",
    "[id*='Recommendation']",
    "[data-cel-widget*='recommend']",
    "[data-cel-widget*='sp_detail']",
    "[data-cel-widget*='sims']",
    "[class*='sims-fbt']",
    "[class*='sponsored']"
  ].join(",")).forEach((node) => node.remove());
}

function looksLikeListingPriceOrPromotion(line) {
  return /(?:[$€£]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:USD|EUR|GBP)\b)/i.test(line) ||
    /\b(?:list price|typical price|coupon|deal price|exclusive prime price|free delivery|delivery by|save\s+\$|ends in|only \d+ left)\b/i.test(line);
}

function extractSelectedOfferPrice(root = document) {
  const selectors = [
    "#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price):not(.basisPrice) .a-offscreen",
    "#corePrice_feature_div .a-price:not(.a-text-price):not(.basisPrice) .a-offscreen",
    "#corePrice_desktop .a-price:not(.a-text-price):not(.basisPrice) .a-offscreen",
    "#apex_offerDisplay_desktop .a-price:not(.a-text-price):not(.basisPrice) .a-offscreen",
    "#priceblock_dealprice",
    "#priceblock_ourprice",
    "#price_inside_buybox"
  ];

  for (const selector of selectors) {
    const node = root.querySelector(selector);
    const price = normalizeText(node?.innerText || node?.textContent || "");
    if (price && /[$€£]\s?\d[\d,.]*/.test(price)) return price;
  }
  return "";
}

function extractCurrentSelections(root = document) {
  const selected = [];
  const variationIds = [
    "#variation_color_name",
    "#variation_size_name",
    "#variation_style_name",
    "#variation_pattern_name"
  ];

  for (const selector of variationIds) {
    const row = root.querySelector(selector);
    if (!row) continue;
    const label = normalizeText(row.querySelector(".a-form-label")?.innerText || row.innerText || "");
    if (label) selected.push(label.slice(0, 180));
  }

  root.querySelectorAll("#twister select, #inline-twister-row select").forEach((select) => {
    const option = select.selectedOptions?.[0];
    if (option?.textContent) selected.push(normalizeText(option.textContent));
  });

  root.querySelectorAll(
    "#twister [aria-checked='true'], #inline-twister-row [aria-checked='true']"
  ).forEach((node) => {
    const value = normalizeText(node.getAttribute("aria-label") || node.innerText || "");
    if (value) selected.push(value.slice(0, 180));
  });

  return [...new Set(selected)].join("; ").slice(0, 700);
}

function extractRating(root) {
  const rating = root.querySelector(".a-icon-star .a-icon-alt, [aria-label*='out of 5 stars']");
  return normalizeText(rating?.innerText || rating?.getAttribute("aria-label") || "");
}

function extractAsinFromUrl(url = location.href, root = document) {
  return new URL(url, location.origin).pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i)?.[1] ||
    root.querySelector("#ASIN")?.value ||
    "";
}

function extractTotalResults() {
  const searchText = document.querySelector("#search")?.innerText || document.body.innerText.slice(0, 5000);
  const match = searchText.match(/[\d,]+\s*[-–]\s*([\d,]+)\s+of\s+(?:over\s+)?([\d,]+)/i);
  return match ? Number(match[2].replace(/,/g, "")) : null;
}

function toAbsoluteUrl(href) {
  if (!href) return "";
  try {
    return new URL(href, location.origin).href;
  } catch {
    return "";
  }
}

function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function renderResults(results, language = currentUiLanguage, sourceUrl = location.href) {
  return renderResultsWithPageRenderer(results, language, sourceUrl);
}

function renderResultsWithPageRenderer(results, language, sourceUrl) {
  lastMarkedResults = Array.isArray(results) ? results : [];
  lastMarkedLanguage = language === "en" ? "en" : "zh";
  lastMarkedSourceUrl = sourceUrl || location.href;
  if (!globalThis.AmazonFitPage) {
    const error = new Error("页面标记模块尚未加载。");
    error.code = "renderer-missing";
    throw error;
  }
  return globalThis.AmazonFitPage.update(
    lastMarkedResults,
    lastMarkedLanguage,
    lastMarkedSourceUrl
  );
}

function restoreMissingResultMarkers() {
  if (!lastMarkedResults.length) return;
  try {
    renderResultsWithPageRenderer(
      lastMarkedResults,
      lastMarkedLanguage,
      lastMarkedSourceUrl
    );
  } catch {
    // The page renderer will be available after the updated extension reloads.
  }
}

const detailRequests = new Set();
let consentEpoch = 0;
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== "local" || (!changes.geminiConsent && !changes.apiKey)) return;
  consentEpoch++;
  for (const controller of detailRequests) controller.abort();
});

async function readDetailPages(products, runId = "", analysisContext = null) {
  const epoch = consentEpoch;
  const enriched = new Array(products.length);
  const readyForAnalysis = [];
  let nextIndex = 0;
  let completed = 0;

  function queueReadyProduct(product) {
    if (!analysisContext) return;
    readyForAnalysis.push(product);
  }

  async function runWorker() {
    while (epoch === consentEpoch && nextIndex < products.length) {
      const index = nextIndex++;
      const product = products[index];
      try {
        enriched[index] = await fetchAndExtractProduct(product);
      } catch (error) {
        enriched[index] = {
          ...product,
          sourceType: "detail_unavailable",
          detailFetched: false,
          detailFetchError: error?.message || "详情页暂时无法读取。",
          images: []
        };
      }
      completed += 1;
      queueReadyProduct(enriched[index]);
      chrome.runtime.sendMessage({
        type: "DETAIL_FETCH_PROGRESS",
        completed,
        total: products.length,
        runId
      }).catch(() => {});
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(4, products.length) }, () => runWorker())
  );
  if (epoch !== consentEpoch) throw new Error(translateUiText("未授权 Google Gemini 分析。"));
  if (readyForAnalysis.length) {
    await analyzeProductBatch(
      readyForAnalysis,
      runId,
      analysisContext,
      readyForAnalysis.length,
      products.length
    );
  }
  return enriched;
}

async function analyzeProductBatch(products, runId, analysisContext, completed, total) {
  let response;
  try {
    response = await chrome.runtime.sendMessage({
      type: "DECIDE_PRODUCTS",
      requirements: analysisContext.requirements,
      products,
      marketplace: analysisContext.marketplace,
      sourceUrl: analysisContext.sourceUrl,
      tabId: analysisContext.tabId,
      incremental: analysisContext.incremental,
      runId
    });
  } catch {
    response = { ok: false, error: "无法连接扩展后台，请重试。" };
  }

  if (!response?.ok) {
    chrome.runtime.sendMessage({
      type: "ANALYSIS_BATCH_FAILED",
      asins: products.map((product) => product.asin).filter(Boolean),
      error: response?.error || "本批商品判断失败。",
      completed,
      total,
      runId
    }).catch(() => {});
    return 1;
  }

  return 0;
}

function isSearchPage() {
  return location.pathname === "/s" ||
    new URL(location.href).searchParams.has("k") ||
    new URL(location.href).searchParams.has("rh");
}

let observedPageUrl = location.href;
let announcedAsins = new Set();
let announceTimer = 0;

function announceNewSearchProducts() {
  if (!isSearchPage()) return;
  restoreMissingResultMarkers();
  if (observedPageUrl !== location.href) {
    observedPageUrl = location.href;
    announcedAsins = new Set();
  }

  const asins = getLoadedSearchAsins();
  const newAsins = asins.filter((asin) => !announcedAsins.has(asin));
  if (!newAsins.length) return;
  newAsins.forEach((asin) => announcedAsins.add(asin));
  chrome.runtime.sendMessage({
    type: "PRODUCTS_AVAILABLE",
    url: location.href,
    asins: newAsins
  }).catch(() => {});
}

function getLoadedSearchAsins() {
  return [...new Set([...document.querySelectorAll(
    '#search [data-component-type="s-search-result"][data-asin], ' +
    '[data-component-type="s-search-result"][data-asin]'
  )]
    .map((card) => (card.getAttribute("data-asin") || "").trim().toUpperCase())
    .filter(Boolean))];
}

function scheduleProductAnnouncement() {
  clearTimeout(announceTimer);
  announceTimer = setTimeout(announceNewSearchProducts, 350);
}

if (isSearchPage()) {
  const productObserver = new MutationObserver(scheduleProductAnnouncement);
  productObserver.observe(document.documentElement, { childList: true, subtree: true });
  scheduleProductAnnouncement();
}

async function fetchAndExtractProduct(product) {
  let url;
  try {
    url = new URL(product.url);
  } catch {
    throw new Error("商品链接无效，已跳过详情页读取。");
  }
  if (url.origin !== location.origin || !/\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(url.pathname)) {
    throw new Error("商品链接无法安全确认，已跳过详情页读取。");
  }

  const expectedAsin = String(product.asin || "").toUpperCase();
  const urlAsin = extractAsinFromUrl(url.href);
  if (expectedAsin && urlAsin && expectedAsin !== urlAsin.toUpperCase()) {
    throw new Error("详情页链接与搜索卡片商品编号不一致。");
  }

  const controller = new AbortController();
  detailRequests.add(controller);
  const timeoutId = setTimeout(() => controller.abort(), 18000);
  let response;
  try {
    response = await fetch(url.href, {
      credentials: "include",
      cache: "default",
      redirect: "follow",
      signal: controller.signal
    });
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("详情页加载超时。");
    throw new Error("Amazon 暂时没有返回详情页。");
  } finally {
    detailRequests.delete(controller);
    clearTimeout(timeoutId);
  }

  if (!response.ok) throw new Error(`详情页返回 HTTP ${response.status}。`);
  const responseUrl = new URL(response.url || url.href);
  if (responseUrl.origin !== location.origin) {
    throw new Error("Amazon 将详情页重定向到其他站点，已停止读取。");
  }

  const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
  if (isAmazonVerificationPage(parsed)) {
    throw new Error("Amazon 返回了人机验证页，详情暂时无法读取。");
  }

  const title = normalizeText(parsed.querySelector("#productTitle")?.textContent || "");
  if (!title) {
    throw new Error("详情页没有加载出商品信息，可能需要登录或遇到 Amazon 限流。");
  }

  const pageAsin = extractAsinFromUrl(responseUrl.href, parsed);
  if (expectedAsin && pageAsin && expectedAsin !== pageAsin.toUpperCase()) {
    throw new Error("Amazon 返回的详情商品编号与搜索结果不一致。");
  }
  const detailExtraction = extractProductDetails(parsed);

  return {
    ...product,
    asin: pageAsin || expectedAsin,
    title,
    url: responseUrl.href,
    rating: extractRating(parsed) || product.rating,
    details: detailExtraction.text,
    detailsTruncated: detailExtraction.truncated,
    images: extractProductImages(parsed, "product_detail"),
    sourceType: "product_detail",
    detailFetched: true,
    detailFetchedFromSearch: true,
    detailFetchError: "",
    selectedOfferPrice: extractSelectedOfferPrice(parsed),
    currentSelections: extractCurrentSelections(parsed)
  };
}

function isAmazonVerificationPage(parsed) {
  const title = normalizeText(parsed.querySelector("title")?.textContent || "").toLowerCase();
  const body = (parsed.body?.textContent || "").slice(0, 8000).toLowerCase();
  return Boolean(
    parsed.querySelector("#captchacharacters, form[action*='validateCaptcha'], input[name='amzn']") ||
    /robot check|sorry, we just need to make sure|enter the characters you see below|type the characters you see in this image/i.test(`${title}\n${body}`)
  );
}

onUiLanguageChange(() => {
  if (lastMarkedResults.length) {
    renderResultsWithPageRenderer(lastMarkedResults, currentUiLanguage, lastMarkedSourceUrl);
  }
});
uiLanguageReady.then(() => {
  if (lastMarkedResults.length) {
    renderResultsWithPageRenderer(lastMarkedResults, currentUiLanguage, lastMarkedSourceUrl);
  }
});
