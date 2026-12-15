let currentUiLanguage = "zh";
const uiLanguageListeners = new Set();

const englishTranslations = {
  "允许使用 Google Gemini 分析商品": "Allow product analysis with Google Gemini",
  "开始分析后，你的筛选要求、站点、商品编号、标题、选项、价格、评分、详情文字和每件最多 6 张图片将连同 API 密钥直接发送给 Google。滚动加载的同页新商品也会自动分析，可能产生费用。请勿填写个人信息。取消勾选立即停止后续请求。": "When you start, your criteria, marketplace, product IDs, titles, options, prices, ratings, details and up to six images per item go directly to Google with your API key. Newly loaded items on the same page are checked automatically. API charges may apply. Do not enter personal information. Uncheck to stop further requests immediately.",
  "请到设置中允许 Gemini 分析并保存密钥。": "Open Settings to allow Gemini analysis and save your key.",
  "已停止 Gemini 分析。重新勾选后请保存设置。": "Gemini analysis stopped. To resume, check the box and save settings.",
  "请先阅读并勾选 Gemini 数据使用说明。": "Read and accept the Gemini data disclosure first.",
  "清除筛选要求和历史结果": "Clear criteria and saved results",
  "本机的筛选要求和结果已清除，请重新打开侧栏。": "Local criteria and results cleared. Reopen the sidebar.",
  "隐私与数据使用": "Privacy and data use",
  "未授权 Google Gemini 分析。": "Google Gemini analysis has not been authorized.",
  "设置与数据授权": "Settings and data sharing",
  "撤回授权会停止新请求，无法收回已发送的数据。你可以单独清除本机密钥或历史结果。": "Revoking access stops new requests. Data already sent cannot be recalled. You can clear the local key or history separately.",

  "Amazon Fit Checker": "Amazon Fit Checker",
  "Amazon Fit Checker 设置": "Amazon Fit Checker Settings",
  "AI 已判断 {0} 件商品": "AI analyzed {0} products",
  "每件商品最多提取 26,000 个详情文字字符。商品按编号分别判断。字符上限是插件设置，Gemini 限制按 token 计算，超出时自动分批。": "Up to 26,000 detail-text characters are extracted per product. Products are judged separately by ID. The character cap is set by the extension. Gemini limits are measured in tokens, and oversized requests are split automatically.",
  " · 失败 {0}": " · Failed {0}",
  "失败请求仅计入 API 实际返回的用量": "Failed requests include only usage returned by the API",
  "旧版记录仅保留最后一批，历史用量不完整，重新分析后可记录整轮用量": "Earlier versions saved only the last batch. Historical usage is incomplete. A fresh analysis will track the full total",
  "已完成处理，共 {0} 件结果，高度符合 {1} 件，详情未读取 {2} 件，失败 {3} 批。": "Finished with {0} results, {1} strong matches, {2} unreadable detail pages, and {3} failed batches.",
  "AMAZON 商品筛选": "AMAZON PRODUCT FINDER",
  "帮你挑对商品": "Find the right products",
  "设置": "Settings",
  "正在识别当前页面…": "Checking this page…",
  "你在找什么？": "What are you looking for?",
  "例如：适合 10 岁儿童，带 USB-C 充电，价格低于 50 美元": "Example: for a 10-year-old, USB-C charging, under $50",
  "尽量写清楚必须满足的条件": "List the requirements that matter most",
  "开始分析本页": "Analyze this page",
  "开始分析当前商品": "Analyze this product",
  "Amazon 搜索结果 · 第 {0} 页": "Amazon results · Page {0}",
  "筛选要求已变化，请重新开始分析。": "Your requirements changed. Start a new analysis.",
  "本页尚未分析。下方用量和结果来自上次分析。": "This page hasn't been analyzed yet. Usage and results below are from the previous analysis.",
  "页面尚未连接，请刷新 Amazon 标签页后重试。": "The page is not connected yet. Refresh the Amazon tab and try again.",
  "本次分析用量": "Usage for this analysis",
  "API 请求 {0} 次": "{0} API requests",
  "输入 token": "Input tokens",
  "输出 token": "Output tokens",
  "模态拆分": "Token breakdown",
  "文本与图片拆分将在请求返回后显示": "Text and image usage appears after a response",
  "费用": "Cost",
  "费用估算暂不可用": "Cost estimate unavailable",
  "显示本次筛选已成功返回的 Gemini 用量。费用为估算值，不代表账号剩余额度。": "Gemini usage returned for this search. Cost is an estimate and does not show your remaining account quota.",
  "判断结果": "Results",
  "匹配候选": "Matching candidates",
  "上一个": "Previous",
  "下一个": "Next",
  "{0} 件": "{0} products",
  "选择一件商品定位": "Choose a product to jump to",
  "已标记 {0} / {1} 件当前已加载且有分析结果的商品（页面已加载 {2} 件）": "Marked {0} of {1} loaded products with results ({2} products loaded)",
  "页面标记失败：{0}": "Could not mark the page: {0}",
  "页面脚本尚未连接，且扩展无法动态注入。请在 edge://extensions 重新加载扩展，再刷新 Amazon 页面并重新打开侧栏。": "The page script is disconnected and dynamic injection is unavailable. Reload the extension at edge://extensions, refresh the Amazon page, and reopen the side panel.",
  "扩展仍在使用旧版权限，请在 edge://extensions 点击 Amazon Fit Checker 的“重新加载”，再打开侧栏。": "The extension is still using its old permissions. Click Reload for Amazon Fit Checker at edge://extensions, then open the side panel.",
  "扩展仍在使用旧版加载配置，请在 edge://extensions 点击 Amazon Fit Checker 的“重新加载”，再打开侧栏。": "The extension is still using its old loading configuration. Click Reload for Amazon Fit Checker at edge://extensions, then open the side panel.",
  "页面标记请求无效。": "The page marking request is invalid.",
  "请在受支持的 Amazon 页面使用商品标记。": "Open a supported Amazon page to mark products.",
  "页面标记器没有返回覆盖报告。": "The page renderer did not return a coverage report.",
  "这些结果属于之前的页面，当前页面没有套用旧标记。": "These results are from a previous page. No old markers were applied here.",
  "当前页面还没有识别到已加载的商品卡片。": "No loaded product cards were found on this page.",
  "未标记 ASIN": "Unmarked ASINs",
  "已定位到第 {0} 件匹配商品。": "Jumped to matching product {0}.",
  "这件商品还没有加载在当前网页中，向下滚动加载后即可定位。": "This product is not loaded on the page yet. Scroll down to load it, then jump to it.",
  "这些匹配结果属于之前的页面，切回对应页面后才能定位。": "These matches belong to a previous page. Return to that page to jump to them.",
  "当前页面无法定位这件商品，请确认页面仍是原来的 Amazon 搜索结果。": "Could not find this product. Check that this is still the original Amazon results page.",
  "当前页面没有找到这件商品，请检查搜索结果是否已加载完整。": "This product was not found on the current page. Check whether the search results have finished loading.",
  "这些匹配结果属于之前的页面，切回原搜索结果页后才能定位。": "These matches belong to an earlier page. Return to the original search results to jump to them.",
  "无法连接 Amazon 页面脚本：{0}": "Could not connect to the Amazon page script: {0}",
  "页面定位模块未响应，请刷新 Amazon 页面并重新打开侧栏。": "The page locator did not respond. Refresh the Amazon page and reopen the side panel.",
  "定位商品失败：{0}": "Could not locate the product: {0}",
  "高置信": "High confidence",
  "中置信": "Medium confidence",
  "低置信": "Low confidence",
  "置信度表示模型对本次判断的把握，不代表准确率保证。": "Confidence reflects how certain the model is about its decision. Accuracy can vary.",
  "搜索页会读取当前已加载商品的 Amazon 详情页，再把提取出的文字和最多 6 张图片发送给 Gemini。结果会保存在当前标签页。向下滚动加载新商品后，只会自动分析新 ASIN，已有结果会直接复用。": "For loaded search results, the extension reads each Amazon product page and sends its extracted text and up to 6 images to Gemini. Results stay with this tab. Newly loaded products are analyzed automatically, while existing ASIN results are reused.",
  "Amazon 搜索结果页 · 新商品自动分析已开启": "Amazon search results · New products are analyzed automatically",
  "Amazon 商品详情页 · 分析当前选项、详情与图库": "Amazon product page · Analyze the selected option, details, and gallery",
  "请打开 Amazon 搜索结果页或商品详情页": "Open an Amazon search results or product page",
  "筛选要求已变化，新增商品会按新要求重新分析。": "Your requirements changed. New products will use the updated requirements.",
  "正在读取商品详情页 {0} / {1}…": "Reading product details {0} / {1}…",
  "正在比较详情与图片 {0} / {1}…": "Comparing details and images {0} / {1}…",
  "已返回一批结果，当前完成 {0} / {1}…": "A batch is ready. Completed {0} / {1}…",
  "有 {0} 批商品判断失败，其他批次仍会继续返回。": "{0} product batch(es) failed. Other batches will continue.",
  "请先打开设置，导入本地 Gemini 密钥文件。": "Open Settings and import your Gemini key file first.",
  "已恢复此标签页上次的 {0} 条分析结果。": "Restored {0} previous result(s) for this tab.",
  "先写下你的筛选要求。": "Enter your product requirements first.",
  "请先打开 Amazon 搜索结果页或商品详情页。": "Open an Amazon search results or product page first.",
  "发现新商品，正在读取新增商品详情…": "New products found. Reading their details…",
  "正在读取当前页商品及详情页内容…": "Reading products and their detail pages…",
  "正在读取当前商品详情与图库…": "Reading this product's details and image gallery…",
  "当前页没有新的商品，已有结果已保留。": "No new products on this page. Existing results are kept.",
  "没有识别到商品详情页，请确认商品内容已加载完成。": "No product details found. Make sure the product page has finished loading.",
  "没有找到搜索结果商品卡片，请确认页面已加载完成。": "No search result cards found. Make sure the page has finished loading.",
  "正在等待当前商品判断结果…": "Waiting for this product's result…",
  "；Amazon 搜索约 {0} 项": "; About {0} Amazon search results",
  "；{0} 件未能读取详情": "; Could not read details for {0} product(s)",
  "已完成{0}商品处理，但有 {1} 批失败。当前共 {2} 件结果，{3} 件高度符合{4}{5}。": "Finished processing {0} products, with {1} failed batch(es). {2} results: {3} strong matches{4}{5}.",
  "新增": "new",
  "当前页": "current-page",
  "已完成{0}商品读取与分批判断，共 {1} 件结果，{2} 件高度符合{3}{4}。": "Finished reading and analyzing {0} products in batches. {1} results: {2} strong matches{3}{4}.",
  "判断失败，请重试。": "Analysis failed. Please try again.",
  "已发现新商品，当前分析完成后会自动加入。": "New products found. They will be added when the current analysis finishes.",
  "筛选要求已变化，请点击“读取详情并分析本页商品”重新建立结果。": "Your requirements changed. Select “Read details and analyze this page” to start a fresh analysis.",
  "发现新商品，请先填写筛选要求。": "New products found. Enter your requirements first.",
  "未识别的商品": "Unidentified product",
  "API 请求": "API requests",
  "文本": "Text",
  "图片": "Images",
  "音频": "Audio",
  "视频": "Video",
  "文档": "Documents",
  "API 未返回模态拆分": "The API did not return a token breakdown",
  "估算 ${0}": "Estimated ${0}",
  "含 Google 响应中的费用估算": "Includes cost estimates returned by Google",
  "部分按公开输入单价估算": "Some costs use the published input rate",
  "部分请求未返回用量": "Some requests returned no usage data",
  "估算不等于 Google 账单，也不代表账号剩余额度。": "Estimates are not your Google bill or remaining account quota.",
  "费用是估算值，不代表账号剩余额度。": "Cost is an estimate and does not show your remaining account quota.",
  "已保存 {0} 件 · 高度符合 {1} · 可能符合 {2} · 不太符合 {3} · 待核实 {4}": "Saved {0} · Strong matches {1} · Possible matches {2} · Unlikely matches {3} · Need review {4}",
  "高度符合": "Strong match",
  "可能符合": "Possible match",
  "不太符合": "Unlikely match",
  "待核实": "Needs review",
  "详情未读取": "Details unavailable",
  "未分析": "Not analyzed",
  "置信度未知": "Confidence unavailable",
  "模型置信度 {0}%": "Model confidence {0}%",
  "没有可用的置信度": "No confidence score available",
  "符合概率 {0}%": "Match probability {0}%",
  "没有把搜索列表信息当作详情判断依据": "Search-list information was not used as product-detail evidence",
  "没有返回符合概率": "No match probability was returned",
  "Amazon 没有返回可读取的商品详情页。": "Amazon did not return readable product details.",
  "Gemini 收到图库 {0} 张": "{0} gallery images sent to Gemini",
  "，{0} 张图片未能附加": "; {0} image(s) could not be attached",
  "详情页当前选项 {0}": "Selected product-page option {0}",
  "详情页未识别到当前选项价格": "Could not identify the selected option's price",
  " · 预算条件待核实": " · Budget requirement needs review",
  " · 详情文字已达到提取上限": " · Detail text reached the extraction limit",
  "保留的是此标签页之前分析页面的结果。当前网页已变化，重新分析后会更新结果。": "These results are from an earlier page in this tab. A new analysis will replace them.",
  "正在读取详情并分析…": "Reading details and analyzing…",
  "正在分析当前商品…": "Analyzing this product…",
  "符合要求": "Strong match",
  "暂不符合": "Unlikely match",
  "还需核实": "Possible match",
  "界面语言": "Interface language",
  "中文": "Chinese",
  "English": "English",
  "连接 Gemini Decision": "Connect Gemini Decision",
  "选择本机保存的密钥文件，或直接粘贴密钥。密钥保存在 Edge 的扩展本地存储中，不会写入插件文件。": "Choose a local key file or paste your key. It is stored in Edge extension storage and is not written into the extension files.",
  "导入本地密钥文件": "Import a local key file",
  "只读取此文件内容并保存到当前 Edge 用户配置，不会上传密钥文件。": "Only the file contents are read and saved to this Edge profile. The key file itself is not uploaded.",
  "或粘贴密钥": "Or paste a key",
  "Gemini API 密钥": "Gemini API key",
  "粘贴 Gemini API 密钥": "Paste your Gemini API key",
  "判断为“高度符合”的概率阈值": "Probability threshold for a strong match",
  "判断为“不太符合”的概率阈值": "Probability threshold for an unlikely match",
  "保存设置": "Save settings",
  "清除本机密钥": "Clear the local key",
  "密钥由扩展后台在判断时发送到 Google Gemini Decisions API。你的筛选要求、商品页面文字和图片也会随判断请求发送给 Google。": "The extension sends the key to the Google Gemini Decisions API when analyzing products. Your requirements and product-page text and images are also sent with each request.",
  "文件内容为空。": "The file is empty.",
  "密钥文件已读取。点击“保存设置”完成保存。": "Key file loaded. Select “Save settings” to store it.",
  "无法读取密钥文件。": "Could not read the key file.",
  "请导入或粘贴 Gemini API 密钥。": "Import or paste a Gemini API key.",
  "“不太符合”阈值需要低于“高度符合”阈值。": "The unlikely-match threshold must be lower than the strong-match threshold.",
  "设置已保存在此 Edge 用户的扩展本地存储中。": "Settings are saved in this Edge profile's extension storage.",
  "本机保存的密钥已清除。": "The locally saved key was cleared.",
  "已保存本机密钥。": "A local key is saved.",
  "尚未设置密钥。": "No key has been set.",
  "界面语言已保存。": "Interface language saved.",
  "读取 Amazon 页面失败。": "Could not read the Amazon page.",
  "无法标记商品卡片。": "Could not mark product cards.",
  "无法扫描当前商品。": "Could not scan the current products.",
  "详情页暂时无法读取。": "Product details are temporarily unavailable.",
  "无法连接扩展后台，请重试。": "Could not connect to the extension background. Please try again.",
  "本批商品判断失败。": "This product batch could not be analyzed.",
  "商品链接无效，已跳过详情页读取。": "Invalid product link. Skipped reading this product page.",
  "商品链接无法安全确认，已跳过详情页读取。": "Could not verify this product link. Skipped reading this product page.",
  "详情页链接与搜索卡片商品编号不一致。": "The product page does not match the ASIN in the search result.",
  "详情页加载超时。": "Timed out while loading the product page.",
  "Amazon 暂时没有返回详情页。": "Amazon did not return the product page.",
  "Amazon 将详情页重定向到其他站点，已停止读取。": "Amazon redirected the product page to another site. Reading was stopped.",
  "Amazon 返回了人机验证页，详情暂时无法读取。": "Amazon returned a verification page. Product details are temporarily unavailable.",
  "详情页没有加载出商品信息，可能需要登录或遇到 Amazon 限流。": "Product information did not load. Sign-in or Amazon rate limiting may be involved.",
  "Amazon 返回的详情商品编号与搜索结果不一致。": "The ASIN returned by Amazon does not match the search result.",
  "高置信 · ": "High confidence · ",
  "中置信 · ": "Medium confidence · ",
  "低置信 · ": "Low confidence · ",
  "判断失败，请稍后重试。": "Analysis failed. Please try again later.",
  "请先填写筛选要求。": "Enter your product requirements first.",
  "当前页面没有找到可判断的商品。": "No products to analyze were found on this page.",
  "还没有设置 Gemini API 密钥，请打开设置页导入本地密钥文件。": "No Gemini API key is set. Open Settings to import a local key file.",
  "第 {0}–{1} 件商品判断失败：{2}": "Products {0}–{1} failed: {2}",
  "第 {0}–{1} 件商品的判断结果格式不完整。": "Results for products {0}–{1} were incomplete.",
  "无法连接 Gemini。请检查网络后重试。": "Could not connect to Gemini. Check your network and try again.",
  "图片地址不是 Amazon 图片 CDN。": "The image URL is not on an Amazon image CDN.",
  "图片下载失败，HTTP {0}。": "Image download failed with HTTP {0}.",
  "图片重定向到了非 Amazon 图片 CDN。": "The image redirected outside Amazon's image CDN.",
  "图片为空或超过 1 MB。": "The image is empty or larger than 1 MB.",
  "图片格式暂不支持。": "This image format is not supported."
};

function translateUiText(text, ...values) {
  const httpError = String(text).match(/^详情页返回 HTTP (\d+)。$/);
  if (httpError && currentUiLanguage === "en") return `Product page returned HTTP ${httpError[1]}.`;
  let translated = currentUiLanguage === "en"
    ? (englishTranslations[text] || text)
    : text;
  values.forEach((value, index) => {
    translated = translated.replaceAll(`{${index}}`, String(value));
  });
  return translated;
}

function applyUiTranslations(root) {
  if (typeof document === "undefined") return;
  root = root || document;
  document.documentElement.lang = currentUiLanguage === "en" ? "en" : "zh-CN";
  root.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = translateUiText(node.dataset.i18n);
  });
  root.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.setAttribute("placeholder", translateUiText(node.dataset.i18nPlaceholder));
  });
  root.querySelectorAll("[data-i18n-aria-label]").forEach((node) => {
    node.setAttribute("aria-label", translateUiText(node.dataset.i18nAriaLabel));
  });
  root.querySelectorAll("[data-i18n-title]").forEach((node) => {
    node.setAttribute("title", translateUiText(node.dataset.i18nTitle));
  });
}

function locationIsExtension() {
  return typeof location === "undefined" || location.protocol === "chrome-extension:";
}

function setUiLanguage(language) {
  currentUiLanguage = language === "en" ? "en" : "zh";
  if (locationIsExtension()) applyUiTranslations();
  for (const listener of uiLanguageListeners) listener(currentUiLanguage);
}

function onUiLanguageChange(listener) {
  uiLanguageListeners.add(listener);
  return () => uiLanguageListeners.delete(listener);
}

const uiLanguageReady = chrome.storage.local.get("language").then(({ language }) => {
  currentUiLanguage = language === "en" ? "en" : "zh";
  if (typeof document !== "undefined" && locationIsExtension()) applyUiTranslations();
  return currentUiLanguage;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes.language) {
    setUiLanguage(changes.language.newValue);
  }
});
