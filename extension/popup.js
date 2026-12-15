const requirementsInput = document.getElementById("requirements");
const statusNode = document.getElementById("status");
const resultsNode = document.getElementById("results");
const resultSummaryNode = document.getElementById("resultSummary");
const usageRequestsNode = document.getElementById("usageRequests");
const usageInputTokensNode = document.getElementById("usageInputTokens");
const usageOutputTokensNode = document.getElementById("usageOutputTokens");
const usageModalitiesNode = document.getElementById("usageModalities");
const usageCostNode = document.getElementById("usageCost");
const usageNoteNode = document.getElementById("usageNote");
const usageProductsNode = document.getElementById("usageProducts");
const languageInput = document.getElementById("panelLanguage");
const countNode = document.getElementById("count");
const resultsButton = document.getElementById("checkResults");
const currentButton = document.getElementById("checkCurrent");
const pageContextNode = document.getElementById("pageContext");
const matchNavigatorNode = document.getElementById("matchNavigator");
const candidateCountNode = document.getElementById("candidateCount");
const candidatePositionNode = document.getElementById("candidatePosition");
const candidateListNode = document.getElementById("candidateList");
const pageCoverageNode = document.getElementById("pageCoverage");
const candidatePreviousButton = document.getElementById("candidatePrevious");
const candidateNextButton = document.getElementById("candidateNext");
const previousPageNode = document.createElement("p");
previousPageNode.className = "previous-page-note";
previousPageNode.hidden = true;
resultsNode.before(previousPageNode);

const setupLink = document.getElementById("setupLink");
setupLink.addEventListener("click", () => chrome.runtime.openOptionsPage());
async function hasAnalysisAccess() {
  const { apiKey, geminiConsent } = await chrome.storage.local.get(["apiKey", "geminiConsent"]);
  setupLink.hidden = Boolean(apiKey && geminiConsent === true);
  if (!setupLink.hidden) setStatus("请到设置中允许 Gemini 分析并保存密钥。", "warning");
  return setupLink.hidden;
}
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.apiKey || changes.geminiConsent) {
    clearTimeout(autoIncrementalTimer);
    pendingAutoIncremental = false;
    hasAnalysisAccess().then(allowed => {
      if (allowed) { statusNode.textContent = ""; currentStatus = null; }
    });
  }
  if (changes.requirements && changes.requirements.newValue === undefined) {
    requirementsInput.value = "";
    countNode.textContent = "0 / 1200";
  }
  if (activeTabId && changes[resultStorageKey(activeTabId)]?.oldValue &&
      !changes[resultStorageKey(activeTabId)].newValue) {
    activeRunId = "";
    setBusy(false);
    refreshActiveTab(true);
  }
});

let activeTabId = null;
let activeTabUrl = "";
let activeRunId = "";
let savedSourceUrl = "";
let displayedResults = [];
let pendingAutoIncremental = false;
let autoIncrementalTimer = 0;
let savedRequirements = "";
let persistChain = Promise.resolve();
let analysisBatchErrors = 0;
let activeRunRequirements = "";
let displayedUsage = createEmptyUsage();
let uiBusy = false;
let currentStatus = null;
let matchCandidates = [];
let selectedCandidateAsin = "";
let lastPageRenderReport = null;
let pageRefreshId = 0;

languageInput.addEventListener("change", async () => {
  const language = languageInput.value === "en" ? "en" : "zh";
  await chrome.storage.local.set({ language });
  setUiLanguage(language);
});

document.getElementById("openSettings").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

requirementsInput.addEventListener("input", () => {
  countNode.textContent = `${requirementsInput.value.length} / 1200`;
  chrome.storage.local.set({ requirements: requirementsInput.value });
  if (savedRequirements && savedRequirements !== requirementsInput.value.trim()) {
    setStatus("筛选要求已变化，请重新开始分析。", "warning");
  }
});

resultsButton.addEventListener("click", () => runCheck());
currentButton.addEventListener("click", () => runCheck());
candidatePreviousButton.addEventListener("click", () => moveCandidate(-1));
candidateNextButton.addEventListener("click", () => moveCandidate(1));

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "PAGE_RENDER_STATUS") {
    const tabId = sender?.tab?.id;
    const report = message.report;
    if (tabId === activeTabId && sameAmazonPage(report?.url, activeTabUrl)) {
      renderPageCoverage(report);
    }
    return;
  }
  if (message?.type === "PRODUCTS_AVAILABLE") {
    if (sender?.tab?.id !== activeTabId) return;
    if (message.url !== activeTabUrl) {
      refreshActiveTab(true);
    } else if (getPageMode(activeTabUrl) === "search") {
      queueAutoIncrementalAnalysis();
    }
    return;
  }
  if (message?.runId !== activeRunId) return;
  if (message.type === "ANALYSIS_USAGE_UPDATE") {
    displayedUsage = normalizeUsage(message.usage);
    renderUsage(displayedUsage);
  } else if (message.type === "DETAIL_FETCH_PROGRESS") {
    setStatus("正在读取商品详情页 {0} / {1}…", "loading", message.completed, message.total);
  } else if (message.type === "DECISION_PROGRESS") {
    setStatus("正在比较详情与图片 {0} / {1}…", "loading", message.completed, message.total);
  } else if (message.type === "ANALYSIS_BATCH_RESULT") {
    mergeResults(message.items || []);
    displayedUsage = normalizeUsage(message.usage);
    renderUsage(displayedUsage);
    renderStreamedResults().catch(() => {});
    const completed = Number(message.completed) || displayedResults.length;
    const total = Number(message.total) || displayedResults.length;
    setStatus("已返回一批结果，当前完成 {0} / {1}…", "loading", Math.min(completed, total), total);
  } else if (message.type === "ANALYSIS_BATCH_FAILED") {
    analysisBatchErrors += 1;
    setStatus("有 {0} 批商品判断失败，其他批次仍会继续返回。", "warning", analysisBatchErrors);
  }
});

chrome.tabs.onActivated.addListener(() => refreshActiveTab(true));
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === activeTabId && (changeInfo.url || changeInfo.status === "complete")) {
    refreshActiveTab(true);
  }
});

initialize();

async function initialize() {
  await uiLanguageReady;
  document.getElementById("versionNote").textContent =
    `Amazon Fit Checker · v${chrome.runtime.getManifest().version}`;
  languageInput.value = currentUiLanguage;
  const { requirements = "" } = await chrome.storage.local.get("requirements");
  requirementsInput.value = requirements;
  countNode.textContent = `${requirements.length} / 1200`;
  await refreshActiveTab(true);
  await hasAnalysisAccess();
}

async function getActivePage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || (tab.url && !isAmazonUrl(tab.url))) return tab;
  // A persistent side panel can lose access to Tab.url after navigation.
  // The content script can still identify its own document, including the page number.
  try {
    const page = await chrome.tabs.sendMessage(tab.id, { type: "GET_LOADED_ASINS" });
    if (page?.ok && isAmazonUrl(page.url)) {
      return { ...tab, url: page.url, connected: true, asins: page.asins || [] };
    }
  } catch {
    // The page may still be loading. onUpdated will retry when it finishes.
  }
  return tab;
}

async function refreshActiveTab(loadSavedResults) {
  const refreshId = ++pageRefreshId;
  const tab = await getActivePage();
  if (refreshId !== pageRefreshId) return;
  if (activeTabId !== tab?.id || !sameAmazonPage(activeTabUrl, tab?.url)) {
    clearTimeout(autoIncrementalTimer);
    pendingAutoIncremental = false;
    activeRunId = "";
    setBusy(false);
    lastPageRenderReport = null;
    pageCoverageNode.textContent = "";
    currentStatus = null;
    statusNode.textContent = "";
  }
  activeTabId = tab?.id ?? null;
  activeTabUrl = tab?.url || "";
  updatePageContext();
  updatePreviousPageNote();

  if (loadSavedResults && activeTabId !== null) {
    const key = resultStorageKey(activeTabId);
    const saved = (await chrome.storage.local.get(key))[key];
    if (refreshId !== pageRefreshId) return;
    savedSourceUrl = saved?.sourceUrl || "";
    savedRequirements = saved?.requirements || "";
    displayedResults = saved?.results || [];
    displayedUsage = normalizeUsage(saved?.usage);
    renderResults(displayedResults);
    renderUsage(displayedUsage);
    updatePreviousPageNote();
    if (getPageMode(activeTabUrl) === "unsupported") return;
    const samePage = sameAmazonPage(savedSourceUrl, activeTabUrl);
    if (saved?.updatedAt && samePage && !uiBusy) {
      setStatus("已恢复此标签页上次的 {0} 条分析结果。", "success", displayedResults.length);
    }
    await renderPageResults(activeTabId, displayedResults);
    if (refreshId !== pageRefreshId) return;
    if (getPageMode(activeTabUrl) === "search" && samePage && displayedResults.length &&
        savedRequirements === requirementsInput.value.trim()) {
      const known = new Set(displayedResults.map((item) => String(item.asin || "").toUpperCase()));
      if (tab.asins?.some((asin) => !known.has(String(asin).toUpperCase()))) {
        queueAutoIncrementalAnalysis();
      }
    }
  }
}

function updatePageContext() {
  const mode = getPageMode(activeTabUrl);
  if (mode === "search") {
    const page = Math.max(1, parseInt(new URL(activeTabUrl).searchParams.get("page"), 10) || 1);
    pageContextNode.textContent = translateUiText("Amazon 搜索结果 · 第 {0} 页", page);
    resultsButton.hidden = false;
    resultsButton.disabled = uiBusy;
    currentButton.hidden = true;
    return;
  }
  if (mode === "current") {
    pageContextNode.textContent = translateUiText("Amazon 商品详情页 · 分析当前选项、详情与图库");
    resultsButton.hidden = true;
    currentButton.hidden = false;
    currentButton.disabled = uiBusy;
    return;
  }

  pageContextNode.textContent = translateUiText("请打开 Amazon 搜索结果页或商品详情页");
  resultsButton.hidden = false;
  resultsButton.disabled = uiBusy;
  currentButton.hidden = true;
}

async function runCheck({ incremental = false } = {}) {
  const requirements = requirementsInput.value.trim();
  if (!requirements) {
    setStatus("先写下你的筛选要求。", "error");
    requirementsInput.focus();
    return;
  }

  const tab = await getActivePage();
  const mode = getPageMode(tab?.url);
  if (!tab?.id || mode === "unsupported") {
    setStatus("请先打开 Amazon 搜索结果页或商品详情页。", "error");
    return;
  }
  if (!tab.connected) {
    setStatus("页面尚未连接，请刷新 Amazon 标签页后重试。", "warning");
    return;
  }
  if (incremental && (mode !== "search" || tab.id !== activeTabId ||
      !sameAmazonPage(savedSourceUrl, tab.url) || savedRequirements !== requirements)) return;
  if (uiBusy || !(await hasAnalysisAccess()) || uiBusy) return;

  ++pageRefreshId;
  activeTabId = tab.id;
  activeTabUrl = tab.url;
  const scope = mode === "current" ? "current" : "results";
  updatePageContext();
  activeRunId = crypto.randomUUID();
  const runId = activeRunId;
  activeRunRequirements = requirements;
  analysisBatchErrors = 0;
  const existingResults = displayedResults.filter((item) =>
    sameAmazonPage(savedSourceUrl, tab.url) &&
    savedRequirements === requirements &&
    item.asin
  );
  if (!incremental) {
    displayedResults = [];
    renderResults([]);
    displayedUsage = createEmptyUsage();
  }
  renderUsage(displayedUsage);
  savedSourceUrl = tab.url;
  savedRequirements = requirements;
  updatePreviousPageNote();
  pageCoverageNode.textContent = "";
  lastPageRenderReport = null;
  setBusy(true);
  setStatus(scope === "results"
    ? incremental
      ? "发现新商品，正在读取新增商品详情…"
      : "正在读取当前页商品及详情页内容…"
    : "正在读取当前商品详情与图库…", "loading");

  try {
    await chrome.storage.local.set({
      [resultStorageKey(tab.id)]: {
        sourceUrl: tab.url,
        requirements,
        activeRunId: runId,
        updatedAt: Date.now(),
        results: displayedResults,
        usage: displayedUsage
      }
    });
    if (activeRunId !== runId) return;
    const extracted = await chrome.tabs.sendMessage(tab.id, {
      type: "EXTRACT_PRODUCTS",
      scope,
      runId,
      knownAsins: incremental ? existingResults.map((item) => item.asin) : [],
      analysisContext: {
        requirements,
        marketplace: new URL(tab.url).hostname,
        sourceUrl: tab.url,
        tabId: tab.id,
        incremental
      }
    });
    if (activeRunId !== runId) return;
    if (!extracted?.ok) {
      throw new Error(extracted?.error || translateUiText("读取 Amazon 页面失败。"));
    }
    const products = extracted?.products || [];
    if (!products.length) {
      if (incremental && extracted.skippedKnownCount) {
        setStatus("当前页没有新的商品，已有结果已保留。", "success");
        return;
      }
      throw new Error(scope === "current"
        ? translateUiText("没有识别到商品详情页，请确认商品内容已加载完成。")
        : translateUiText("没有找到搜索结果商品卡片，请确认页面已加载完成。"));
    }

    savedSourceUrl = tab.url;
    if (!displayedResults.length && scope === "current") {
      setStatus("正在等待当前商品判断结果…", "loading");
    }

    const matches = displayedResults.filter((item) => item.verdict === "yes").length;
    const unavailable = displayedResults.filter((item) => item.detailUnavailable).length;
    setStatus("已完成处理，共 {0} 件结果，高度符合 {1} 件，详情未读取 {2} 件，失败 {3} 批。",
      analysisBatchErrors ? "warning" : "success",
      displayedResults.length, matches, unavailable, analysisBatchErrors);
  } catch (error) {
    if (activeRunId === runId) setStatus(error?.message || "判断失败，请重试。", "error");
  } finally {
    if (activeRunId === runId) {
      activeRunId = "";
      setBusy(false);
      if (pendingAutoIncremental && activeTabUrl === tab.url) {
        pendingAutoIncremental = false;
        queueAutoIncrementalAnalysis();
      }
    }
  }
}

function queueAutoIncrementalAnalysis() {
  if (getPageMode(activeTabUrl) !== "search") return;
  if (activeRunId) {
    if (activeRunRequirements === requirementsInput.value.trim()) {
      pendingAutoIncremental = true;
      setStatus("已发现新商品，当前分析完成后会自动加入。", "loading");
    }
    return;
  }
  if (!sameAmazonPage(savedSourceUrl, activeTabUrl) || !displayedResults.length) return;
  if (savedRequirements !== requirementsInput.value.trim()) {
    setStatus("筛选要求已变化，请重新开始分析。", "warning");
    return;
  }
  if (!requirementsInput.value.trim()) {
    setStatus("发现新商品，请先填写筛选要求。", "warning");
    return;
  }
  clearTimeout(autoIncrementalTimer);
  autoIncrementalTimer = setTimeout(() => {
    runCheck({ incremental: true });
  }, 700);
}

function mergeResults(items) {
  const byKey = new Map(displayedResults.map((item) => [resultKey(item), item]));
  for (const item of items) {
    const compact = toDisplayResult(item);
    if (!compact.asin && !compact.url) continue;
    byKey.set(resultKey(compact), compact);
  }
  displayedResults = sortResultsByRelevance([...byKey.values()]);
}

function resultKey(item) {
  return item.asin || item.url || item.title;
}

function renderStreamedResults() {
  persistChain = persistChain
    .catch(() => {})
    .then(() => renderStreamedResultsNow());
  return persistChain;
}

async function renderStreamedResultsNow() {
  displayedResults = sortResultsByRelevance(displayedResults);
  renderResults(displayedResults);
  updatePreviousPageNote();
  if (activeTabId === null) return;
  await renderPageResults(activeTabId, displayedResults, savedSourceUrl);
}

async function renderPageResults(tabId, results, sourceUrl = savedSourceUrl) {
  const refreshId = pageRefreshId;
  try {
    const report = await sendPageRendererMessage(tabId, {
      type: "RENDER_RESULTS",
      results: pageMarkerResults(results),
      language: currentUiLanguage,
      sourceUrl
    });
    if (refreshId === pageRefreshId) renderPageCoverage(report);
    return report;
  } catch (error) {
    if (refreshId !== pageRefreshId) return null;
    renderPageCoverage({
      url: activeTabUrl,
      sourceMatches: sameAmazonPage(sourceUrl, activeTabUrl),
      loadedAsins: [],
      markedAsins: [],
      renderedCount: 0,
      expectedCount: 0,
      missingAsins: [],
      error: error?.message || "页面无法访问。"
    });
    return null;
  }
}

function pageMarkerResults(results) {
  return results.map(({ asin, verdict, confidence, probability, detailUnavailable }) => ({
    asin, verdict, confidence, probability, detailUnavailable
  }));
}

async function sendPageRendererMessage(tabId, message) {
  let response;
  try {
    response = await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // Tabs opened before an extension reload may not have a connected content script.
  }
  if (response) {
    const missingRenderer = response.reason === "renderer-missing" ||
      response.error?.startsWith("页面标记模块尚未加载");
    if (!missingRenderer) {
      if (response.ok === false && response.error) throw new Error(response.error);
      return response;
    }
  }

  // The worker owns recovery, including when this UI has no scripting API.
  const result = await chrome.runtime.sendMessage({
    type: "RESTORE_PAGE_RENDERER",
    tabId,
    request: message
  });
  if (!result) {
    throw new Error(translateUiText(
      "扩展仍在使用旧版加载配置，请在 edge://extensions 点击 Amazon Fit Checker 的“重新加载”，再打开侧栏。"
    ));
  }
  if (result.ok === false && result.error) throw new Error(result.error);
  return result;
}

function renderPageCoverage(report) {
  lastPageRenderReport = report;
  pageCoverageNode.className = "page-coverage";
  if (report.error) {
    pageCoverageNode.className = "page-coverage page-coverage--warning";
    pageCoverageNode.textContent = translateUiText("页面标记失败：{0}", report.error);
    return;
  }
  if (!report.sourceMatches) {
    pageCoverageNode.className = "page-coverage page-coverage--warning";
    pageCoverageNode.textContent = translateUiText("本页尚未分析。下方用量和结果来自上次分析。");
    return;
  }
  if (!report.loadedAsins?.length) {
    pageCoverageNode.className = "page-coverage page-coverage--warning";
    pageCoverageNode.textContent = translateUiText("当前页面还没有识别到已加载的商品卡片。");
    return;
  }
  const coverageText = translateUiText(
    "已标记 {0} / {1} 件当前已加载且有分析结果的商品（页面已加载 {2} 件）",
    report.renderedCount,
    report.expectedCount,
    report.loadedAsins.length
  );
  if (report.missingAsins?.length) {
    pageCoverageNode.className = "page-coverage page-coverage--warning";
    pageCoverageNode.textContent = `${coverageText} · ${translateUiText("未标记 ASIN")} ${report.missingAsins.join(", ")}`;
    return;
  }
  pageCoverageNode.className = "page-coverage page-coverage--success";
  pageCoverageNode.textContent = coverageText;
}

function toDisplayResult(item) {
  return {
    asin: item.asin || "",
    title: String(item.title || translateUiText("未识别的商品")).slice(0, 700),
    url: item.url || "",
    verdict: item.verdict || "uncertain",
    probability: Number.isFinite(item.probability) ? item.probability : null,
    confidence: Number.isFinite(item.confidence) ? item.confidence : null,
    imageCount: Number.isFinite(item.imageCount) ? item.imageCount : 0,
    imageFetchFailed: Number.isFinite(item.imageFetchFailed) ? item.imageFetchFailed : 0,
    priceUnverified: Boolean(item.priceUnverified),
    selectedOfferPrice: item.selectedOfferPrice || "",
    detailUnavailable: Boolean(item.detailUnavailable),
    detailFetchError: String(item.detailFetchError || ""),
    detailsTruncated: Boolean(item.detailsTruncated)
  };
}

function renderUsage(usage) {
  const normalized = normalizeUsage(usage);
  usageRequestsNode.textContent = translateUiText("API 请求 {0} 次", normalized.requestCount) +
    (normalized.failedRequestCount
      ? translateUiText(" · 失败 {0}", normalized.failedRequestCount)
      : "");
  usageProductsNode.textContent = translateUiText("AI 已判断 {0} 件商品", normalized.analyzedProductCount);
  usageInputTokensNode.textContent = formatCount(normalized.inputTokens);
  usageOutputTokensNode.textContent = formatCount(normalized.outputTokens);

  const modalityNames = {
    text: translateUiText("文本"),
    image: translateUiText("图片"),
    audio: translateUiText("音频"),
    video: translateUiText("视频"),
    document: translateUiText("文档")
  };
  const modalityEntries = Object.entries(normalized.tokensByModality)
    .filter(([, count]) => count > 0)
    .map(([modality, count]) => `${modalityNames[modality] || modality} ${formatCount(count)}`);
  usageModalitiesNode.textContent = modalityEntries.length
    ? modalityEntries.join(" · ")
    : normalized.requestCount
      ? translateUiText("API 未返回模态拆分")
      : translateUiText("文本与图片拆分将在请求返回后显示");

  usageCostNode.textContent = normalized.pricedRequestCount
    ? translateUiText("估算 ${0}", normalized.estimatedCostUsd.toFixed(6))
    : translateUiText("费用估算暂不可用");
  const costNotes = [];
  if (normalized.providerPricedRequestCount) costNotes.push(translateUiText("含 Google 响应中的费用估算"));
  if (normalized.ratePricedRequestCount) costNotes.push(translateUiText("部分按公开输入单价估算"));
  if (normalized.missingUsageRequestCount) costNotes.push(translateUiText("部分请求未返回用量"));
  if (normalized.failedRequestCount) costNotes.push(translateUiText("失败请求仅计入 API 实际返回的用量"));
  if (normalized.incompleteHistory) costNotes.unshift(translateUiText("旧版记录仅保留最后一批，历史用量不完整，重新分析后可记录整轮用量"));
  usageNoteNode.textContent = normalized.requestCount
    ? `${costNotes.length ? `${costNotes.join(" · ")} · ` : ""}${translateUiText("估算不等于 Google 账单，也不代表账号剩余额度。")}`
    : translateUiText("显示本次筛选已成功返回的 Gemini 用量。费用为估算值，不代表账号剩余额度。");
}

function formatCount(value) {
  return Number(value || 0).toLocaleString();
}

function renderResults(results) {
  results = sortResultsByRelevance(results);
  resultsNode.replaceChildren();
  const counts = results.reduce((summary, item) => {
    const category = item.detailUnavailable ? "unavailable" : item.verdict;
    summary[category in summary ? category : "uncertain"] += 1;
    return summary;
  }, { yes: 0, no: 0, uncertain: 0, unavailable: 0 });
  resultSummaryNode.textContent = results.length
    ? translateUiText(
        "已保存 {0} 件 · 高度符合 {1} · 可能符合 {2} · 不太符合 {3} · 待核实 {4}",
        results.length,
        counts.yes,
        counts.uncertain,
        counts.no,
        counts.unavailable
      )
    : "";
  for (const item of results) {
    const confidenceLevel = getConfidenceLevel(item.confidence);
    const card = document.createElement("article");
    card.className = `result-card result-card--${item.verdict} result-card--confidence-${confidenceLevel}`;

    const topline = document.createElement("div");
    topline.className = "result-topline";
    const verdict = document.createElement("span");
    verdict.className = "result-verdict";
    verdict.textContent = item.detailUnavailable
      ? `${translateUiText("待核实")} · ${translateUiText("详情未读取")}`
      : verdictLabel(item.verdict);
    const confidence = document.createElement("span");
    confidence.className = `confidence-pill confidence-pill--${confidenceLevel}`;
    confidence.textContent = item.detailUnavailable
      ? translateUiText("未分析")
      : confidenceLevel === "unknown"
        ? translateUiText("置信度未知")
        : `${confidenceLabel(confidenceLevel)} ${Math.round(item.confidence * 100)}%`;
    topline.append(verdict, confidence);

    const title = document.createElement("a");
    title.className = "result-title";
    title.href = item.url || "#";
    title.target = "_blank";
    title.rel = "noreferrer";
    title.textContent = item.title || translateUiText("未识别的商品");

    const meter = document.createElement("div");
    meter.className = `confidence-meter confidence-meter--${confidenceLevel}`;
    meter.setAttribute("aria-label", item.confidence === null
      ? translateUiText("没有可用的置信度")
      : translateUiText("模型置信度 {0}%", Math.round(item.confidence * 100)));
    const meterFill = document.createElement("span");
    meterFill.style.width = item.confidence === null
      ? "0%"
      : `${Math.max(0, Math.min(100, item.confidence * 100))}%`;
    meter.append(meterFill);

    const probability = document.createElement("p");
    probability.textContent = Number.isFinite(item.probability)
      ? translateUiText("符合概率 {0}%", Math.round(item.probability * 100))
      : item.detailUnavailable
        ? translateUiText("没有把搜索列表信息当作详情判断依据")
        : translateUiText("没有返回符合概率");

    const evidence = document.createElement("p");
    if (item.detailUnavailable) {
      evidence.textContent = translateUiText(item.detailFetchError || "Amazon 没有返回可读取的商品详情页。");
      evidence.className = "source-note";
    } else {
      const imageNote = translateUiText("Gemini 收到图库 {0} 张", item.imageCount);
      const imageFailure = item.imageFetchFailed
        ? translateUiText("，{0} 张图片未能附加", item.imageFetchFailed)
        : "";
      const price = item.selectedOfferPrice
        ? translateUiText("详情页当前选项 {0}", item.selectedOfferPrice)
        : translateUiText("详情页未识别到当前选项价格");
      evidence.textContent = `${price} · ${imageNote}${imageFailure}${item.detailsTruncated ? translateUiText(" · 详情文字已达到提取上限") : ""}${item.priceUnverified ? translateUiText(" · 预算条件待核实") : ""}`;
      evidence.className = "source-note";
    }

    card.append(topline, title, meter, probability, evidence);
    resultsNode.append(card);
  }
  renderCandidateNavigation(results);
}

function renderCandidateNavigation(results) {
  matchCandidates = results.filter((item) =>
    !item.detailUnavailable && (item.verdict === "yes" || item.verdict === "uncertain")
  );
  if (!matchCandidates.some((item) => item.asin === selectedCandidateAsin)) {
    selectedCandidateAsin = "";
  }
  const currentIndex = matchCandidates.findIndex((item) => item.asin === selectedCandidateAsin);
  matchNavigatorNode.hidden = !matchCandidates.length || !sameAmazonPage(savedSourceUrl, activeTabUrl);
  candidateCountNode.textContent = translateUiText("{0} 件", matchCandidates.length);
  candidatePositionNode.textContent = currentIndex < 0
    ? translateUiText("选择一件商品定位")
    : `${currentIndex + 1} / ${matchCandidates.length}`;
  candidatePreviousButton.disabled = matchCandidates.length < 2;
  candidateNextButton.disabled = matchCandidates.length < 2;
  candidateListNode.replaceChildren();

  matchCandidates.forEach((item, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `candidate-item${item.verdict === "yes" ? " candidate-item--yes" : ""}`;
    row.setAttribute("aria-pressed", item.asin === selectedCandidateAsin ? "true" : "false");
    const title = document.createElement("span");
    title.className = "candidate-item-title";
    title.textContent = item.title || translateUiText("未识别的商品");
    const meta = document.createElement("span");
    meta.className = "candidate-item-meta";
    const confidence = Number.isFinite(item.confidence)
      ? ` · ${confidenceLabel(getConfidenceLevel(item.confidence))} ${Math.round(item.confidence * 100)}%`
      : "";
    meta.textContent = `${index + 1}. ${verdictLabel(item.verdict)}${confidence}`;
    row.append(title, meta);
    row.addEventListener("click", () => focusCandidate(index));
    candidateListNode.append(row);
  });
}

function moveCandidate(direction) {
  if (!matchCandidates.length) return;
  const currentIndex = matchCandidates.findIndex((item) => item.asin === selectedCandidateAsin);
  const nextIndex = currentIndex < 0
    ? direction > 0 ? 0 : matchCandidates.length - 1
    : (currentIndex + direction + matchCandidates.length) % matchCandidates.length;
  focusCandidate(nextIndex);
}

async function focusCandidate(index) {
  const item = matchCandidates[index];
  if (!item) return;
  selectedCandidateAsin = item.asin;
  candidatePositionNode.textContent = `${index + 1} / ${matchCandidates.length}`;
  candidateListNode.querySelectorAll(".candidate-item").forEach((row, rowIndex) => {
    row.setAttribute("aria-pressed", rowIndex === index ? "true" : "false");
    if (rowIndex === index) row.scrollIntoView({ block: "nearest" });
  });

  if (!sameAmazonPage(savedSourceUrl, activeTabUrl) || activeTabId === null) {
    setStatus("这些匹配结果属于之前的页面，切回对应页面后才能定位。", "warning");
    return;
  }
  const result = await focusPageResult(activeTabId, item.asin, savedSourceUrl);
  if (result?.ok) {
    setStatus("已定位到第 {0} 件匹配商品。", "success", index + 1);
  } else if (result?.reason === "not-loaded") {
    setStatus("当前页面没有找到这件商品，请检查搜索结果是否已加载完整。", "warning");
  } else if (result?.reason === "different-page") {
    setStatus("这些匹配结果属于之前的页面，切回原搜索结果页后才能定位。", "warning");
  } else if (result?.reason === "injection-failed") {
    setStatus("无法连接 Amazon 页面脚本：{0}", "warning", result.error || "请刷新 Amazon 页面后重试。");
  } else if (result?.reason === "renderer-missing") {
    setStatus("页面定位模块未响应，请刷新 Amazon 页面并重新打开侧栏。", "warning");
  } else {
    setStatus("定位商品失败：{0}", "warning", result?.error || result?.reason || "未知原因");
  }
}

async function focusPageResult(tabId, asin, sourceUrl) {
  try {
    return await sendPageRendererMessage(tabId, {
      type: "FOCUS_RESULT",
      asin,
      sourceUrl,
      results: pageMarkerResults(displayedResults),
      language: currentUiLanguage
    });
  } catch (error) {
    return {
      ok: false,
      reason: "injection-failed",
      error: error?.message || "未知注入错误"
    };
  }
}

function updatePreviousPageNote() {
  const isDifferentPage = savedSourceUrl && activeTabUrl && !sameAmazonPage(savedSourceUrl, activeTabUrl);
  previousPageNode.hidden = !isDifferentPage;
  previousPageNode.textContent = isDifferentPage
    ? translateUiText("保留的是此标签页之前分析页面的结果。当前网页已变化，重新分析后会更新结果。")
    : "";
}

function setBusy(isBusy) {
  uiBusy = isBusy;
  resultsButton.disabled = isBusy;
  currentButton.disabled = isBusy;
  if (isBusy) {
    resultsButton.textContent = translateUiText("正在读取详情并分析…");
    currentButton.textContent = translateUiText("正在分析当前商品…");
  } else {
    resultsButton.textContent = translateUiText("开始分析本页");
    currentButton.textContent = translateUiText("开始分析当前商品");
    updatePageContext();
  }
}

function setStatus(text, kind, ...values) {
  currentStatus = { text, kind, values };
  statusNode.textContent = translateUiText(text, ...values);
  statusNode.className = `status status--${kind}`;
}

function verdictLabel(verdict) {
  if (verdict === "yes") return translateUiText("高度符合");
  if (verdict === "no") return translateUiText("不太符合");
  return translateUiText("可能符合");
}

function getConfidenceLevel(confidence) {
  if (!Number.isFinite(confidence)) return "unknown";
  if (confidence >= 0.8) return "high";
  if (confidence >= 0.6) return "medium";
  return "low";
}

function confidenceLabel(level) {
  if (level === "high") return translateUiText("高置信");
  if (level === "medium") return translateUiText("中置信");
  if (level === "low") return translateUiText("低置信");
  return translateUiText("置信度未知");
}

function getPageMode(value = "") {
  if (!isAmazonUrl(value)) return "unsupported";
  const url = new URL(value);
  if (/\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(url.pathname)) return "current";
  if (/^\/s\/?$/i.test(url.pathname) || url.searchParams.has("k") || url.searchParams.has("rh")) return "search";
  return "unsupported";
}

function isAmazonUrl(value = "") {
  try {
    return /\.amazon\.[a-z.]+$/i.test(new URL(value).hostname);
  } catch {
    return false;
  }
}

function sameAmazonPage(left, right) {
  if (globalThis.AmazonFitPageIdentity?.sameAmazonPage) {
    return globalThis.AmazonFitPageIdentity.sameAmazonPage(left, right);
  }
  try {
    const normalize = (value) => {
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
    };
    return normalize(left) === normalize(right);
  } catch {
    return false;
  }
}

function resultStorageKey(tabId) {
  return `amazonFitResults_tab_${tabId}`;
}

onUiLanguageChange(() => {
  languageInput.value = currentUiLanguage;
  if (currentStatus) setStatus(currentStatus.text, currentStatus.kind, ...currentStatus.values);
  updatePageContext();
  updatePreviousPageNote();
  renderUsage(displayedUsage);
  renderResults(displayedResults);
  if (lastPageRenderReport) renderPageCoverage(lastPageRenderReport);
  setBusy(uiBusy);
});
