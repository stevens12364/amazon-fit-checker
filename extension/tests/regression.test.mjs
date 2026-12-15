import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const extensionDirectory = new URL("../", import.meta.url);

async function loadClassicScript(fileName) {
  const source = await readFile(new URL(fileName, extensionDirectory), "utf8");
  const context = vm.createContext({});
  vm.runInContext(source, context, { filename: fileName });
  return context;
}

test("usage totals add every completed API request across batches", async () => {
  const context = await loadClassicScript("usage-utils.js");
  const usage = context.createEmptyUsage();
  for (const inputTokens of [27_848, 24_100, 21_050, 19_700]) {
    usage.requestCount += 1;
    context.recordResponseUsage(usage, {
      total_input_tokens: inputTokens,
      total_output_tokens: 0,
      input_tokens_by_modality: [
        { modality: "text", tokens: inputTokens - 3_000 },
        { modality: "image", tokens: 3_000 }
      ]
    }, 0.10);
  }
  assert.equal(usage.requestCount, 4);
  assert.equal(usage.inputTokens, 92_698);
  assert.equal(usage.outputTokens, 0);
  assert.equal(usage.tokensByModality.text, 80_698);
  assert.equal(usage.tokensByModality.image, 12_000);
  assert.ok(Math.abs(usage.estimatedCostUsd - 0.0092698) < 1e-12);
});

test("older saved totals are identified as incomplete", async () => {
  const context = await loadClassicScript("usage-utils.js");
  assert.equal(context.normalizeUsage({ requestCount: 1 }).incompleteHistory, true);
  assert.equal(
    context.normalizeUsage({ requestCount: 8, trackingVersion: 2 }).incompleteHistory,
    false
  );
});

async function createDecisionHarness(
  answerFor = () => ({ type: "noul", noul: 0.85, confidence: 0.9 }),
  pageApis = {}
) {
  const saved = new Map([["apiKey", "unit-test-placeholder"], ["geminiConsent", true]]);
  const outgoingRequests = [];
  const sentMessages = [];
  let receiveMessage;
  const chrome = {
    ...pageApis,
    runtime: {
      onMessage: { addListener(listener) { receiveMessage = listener; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      getManifest: () => JSON.parse(readFileSync(new URL("manifest.json", extensionDirectory), "utf8")),
      sendMessage: async (message) => sentMessages.push(message)
    },
    sidePanel: { setPanelBehavior: async () => {} },
    storage: {
      onChanged: { addListener() {} },
      local: {
        get: async (keys) => {
          const requestedKeys = typeof keys === "string" ? [keys] : Array.isArray(keys) ? keys : [];
          const result = {};
          for (const key of requestedKeys) {
            if (saved.has(key)) result[key] = saved.get(key);
          }
          if (!requestedKeys.length) {
            for (const [key, value] of saved) result[key] = value;
          }
          return result;
        },
        set: async (values) => {
          for (const [key, value] of Object.entries(values)) saved.set(key, value);
        }
      }
    }
  };
  const context = vm.createContext({
    chrome,
    URL,
    AbortController,
    fetch: async (_url, options) => {
      const body = JSON.parse(options.body);
      outgoingRequests.push(body);
      const answers = Object.fromEntries(
        Object.keys(body.questions).reverse()
          .map((id) => [id, answerFor(id)])
          .filter(([, answer]) => answer !== undefined)
      );
      return {
        ok: true,
        json: async () => ({
          answers,
          usage: { total_input_tokens: 10_000, total_output_tokens: 0 }
        })
      };
    }
  });
  context.importScripts = (...names) => {
    for (const name of names) {
      vm.runInContext(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"), context, {
        filename: name
      });
    }
  };
  vm.runInContext(await readFile(new URL("background.js", extensionDirectory), "utf8"), context, {
    filename: "background.js"
  });
  const sendWorkerMessage = (message) => new Promise((resolve) =>
    receiveMessage(message, {}, resolve)
  );
  return { context, saved, outgoingRequests, sentMessages, sendWorkerMessage };
}

test("analysis stays local without opt-in, including if consent is withdrawn while preparing a request", async () => {
  const { context, saved, outgoingRequests } = await createDecisionHarness();
  const message = { requirements: "foam", products: [{ asin: "B000000001", sourceType: "product_detail", images: [] }] };
  saved.delete("geminiConsent");
  await assert.rejects(context.decideProducts(message), /未授权/);
  saved.set("geminiConsent", true);
  const prepare = context.attachCandidateImages;
  context.attachCandidateImages = async (...args) => {
    const result = await prepare(...args);
    saved.set("geminiConsent", false);
    return result;
  };
  await assert.rejects(context.decideProducts(message), /未授权/);
  assert.equal(outgoingRequests.length, 0);
});

test("one Decisions request can evaluate all loaded products with shared rules", async () => {
  const { context, saved, outgoingRequests, sentMessages } = await createDecisionHarness();
  const products = Array.from({ length: 48 }, (_, index) => ({
    asin: `B0000000${String(index).padStart(2, "0")}`,
    title: `Sofa ${index}`,
    details: `Product detail ${index} ${"d".repeat(12_000)}`,
    detailsTruncated: index === 0,
    sourceType: "product_detail",
    selectedOfferPrice: "$500",
    images: []
  }));
  const results = await context.decideProducts({
    requirements: "2.5米三人位沙发",
    products,
    marketplace: "amazon.com",
    sourceUrl: "https://www.amazon.com/s?k=sofa",
    tabId: 7,
    runId: "unit-test-run"
  });

  assert.equal(outgoingRequests.length, 1);
  assert.equal(Object.keys(outgoingRequests[0].questions).length, 48);
  assert.equal(
    outgoingRequests[0].input.filter((item) =>
      item.type === "text" && item.text.includes("Amazon 商品筛选")
    ).length,
    1
  );
  const firstCandidateEvidence = outgoingRequests[0].input.find((item) =>
    item.type === "text" && item.text.includes("候选商品 product_1 的页面证据")
  )?.text || "";
  const firstCandidateDetails = firstCandidateEvidence.match(/"details":"([^"]*)"/)?.[1] || "";
  assert.equal(firstCandidateDetails.length, 12_017);
  assert.ok(firstCandidateDetails.startsWith("Product detail 0 "));
  assert.ok(firstCandidateDetails.endsWith("d".repeat(12_000)));
  assert.equal(firstCandidateEvidence.includes('"details_truncated":true'), true);
  assert.equal(results.length, 48);
  assert.equal(results.filter((item) => item.verdict === "yes").length, 48);
  assert.equal(results[0].detailsTruncated, true);
  assert.equal(saved.get("amazonFitResults_tab_7").usage.requestCount, 1);
  assert.ok(sentMessages.some((message) => message.type === "ANALYSIS_BATCH_RESULT"));
});

test("reordered answers stay attached to the original ASIN across missing detail pages", async () => {
  const { context, outgoingRequests } = await createDecisionHarness((id) => ({
    type: "noul",
    noul: id === "product_1" ? 0.91 : id === "product_2" ? 0.15 : 0.53,
    confidence: 0.9
  }));
  const products = [0, 1, 2, 3].map((index) => ({
    asin: `B00000000${index}`,
    title: `Sofa ${index}`,
    details: `Details ${index}`,
    sourceType: index === 1 ? "search_result" : "product_detail",
    images: []
  }));
  const results = await context.decideProducts({
    requirements: "三人位沙发",
    products,
    sourceUrl: "https://www.amazon.com/s?k=sofa",
    tabId: 8
  });
  assert.equal(outgoingRequests.length, 1);
  assert.deepEqual(Array.from(results, ({ asin, probability, verdict }) => ({
    asin, probability, verdict
  })), [
    { asin: "B000000000", probability: 0.91, verdict: "yes" },
    { asin: "B000000001", probability: null, verdict: "uncertain" },
    { asin: "B000000002", probability: 0.15, verdict: "no" },
    { asin: "B000000003", probability: 0.53, verdict: "uncertain" }
  ]);
  const secondEvidence = outgoingRequests[0].input.find((part) =>
    part.type === "text" && part.text.includes("候选商品 product_2 的页面证据")
  ).text;
  assert.ok(secondEvidence.includes('"asin":"B000000002"'));
});

test("a missing answer ID reports an incomplete response without shifting other answers", async () => {
  const { context, sentMessages } = await createDecisionHarness((id) =>
    id === "product_2" ? undefined : { type: "noul", noul: 0.9 }
  );
  await assert.rejects(context.decideProducts({
    requirements: "三人位沙发",
    products: [0, 1].map((index) => ({
      asin: `B00000000${index}`,
      title: `Sofa ${index}`,
      sourceType: "product_detail",
      images: []
    })),
    tabId: 9
  }), /判断结果格式不完整/);
  assert.equal(sentMessages.filter((message) => message.type === "ANALYSIS_BATCH_RESULT").length, 0);
});

async function createPopupHarness(
  sendMessage,
  sendWorkerMessage = async () => undefined,
  { query = async () => [], saved = new Map() } = {}
) {
  const nodes = new Map();
  const runtimeListeners = [];
  const updatedListeners = [];
  const timers = [];
  const createNode = () => ({
    textContent: "",
    className: "",
    value: "",
    style: {},
    addEventListener() {},
    before() {},
    append() {},
    replaceChildren() {},
    setAttribute() {},
    querySelectorAll() { return []; }
  });
  const document = {
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, createNode());
      return nodes.get(id);
    },
    createElement: createNode
  };
  const context = vm.createContext({
    document,
    URL,
    crypto: { randomUUID: () => "test-page-run" },
    setTimeout: (callback) => { timers.push(callback); return timers.length; },
    clearTimeout() {},
    uiLanguageReady: new Promise(() => {}),
    currentUiLanguage: "zh",
    onUiLanguageChange() {},
    translateUiText: (text, ...values) =>
      text.replace(/\{(\d+)\}/g, (_, index) => String(values[index])),
    chrome: {
      runtime: {
        onMessage: { addListener(listener) { runtimeListeners.push(listener); } },
        sendMessage: sendWorkerMessage
      },
      storage: { local: {
        async get(key) {
          if (Array.isArray(key)) return { apiKey: "unit-test-placeholder", geminiConsent: true };
          return { [key]: saved.get(key) };
        },
        async set(values) {
          for (const [key, value] of Object.entries(values)) saved.set(key, value);
        }
      } },
      tabs: {
        sendMessage,
        query,
        onActivated: { addListener() {} },
        onUpdated: { addListener(listener) { updatedListeners.push(listener); } }
      }
    }
  });
  for (const fileName of ["usage-utils.js", "page-identity.js", "result-utils.js", "popup.js"]) {
    vm.runInContext(await readFile(new URL(fileName, extensionDirectory), "utf8"), context, {
      filename: fileName
    });
  }
  return { context, nodes, saved, timers, runtimeListeners, updatedListeners };
}

test("a page-two content script restores the start button when Tab.url is unavailable", async () => {
  const pageUrl = "https://www.amazon.com/s?k=sofa&page=2";
  const messages = [];
  const saved = new Map([["amazonFitResults_tab_7", {
    sourceUrl: "https://www.amazon.com/s?k=sofa",
    requirements: "三人位沙发",
    results: [{ asin: "B000000000", verdict: "yes", confidence: .9 }],
    updatedAt: 123
  }]]);
  const { context, nodes, timers } = await createPopupHarness(async (_tabId, message) => {
    messages.push(message);
    if (message.type === "GET_LOADED_ASINS") return { ok: true, url: pageUrl, asins: ["B000000001"] };
    if (message.type === "RENDER_RESULTS") return { ok: true, url: pageUrl, sourceMatches: false };
    assert.fail(`Unexpected message ${message.type}`);
  }, undefined, { query: async () => [{ id: 7 }], saved });
  nodes.get("requirements").value = "三人位沙发";
  await context.refreshActiveTab(true);
  assert.equal(nodes.get("checkResults").hidden, false);
  assert.equal(nodes.get("checkResults").disabled, false);
  assert.equal(nodes.get("checkCurrent").hidden, true);
  assert.match(nodes.get("pageContext").textContent, /第 2 页/);
  assert.match(nodes.get("pageCoverage").textContent, /上次分析/);
  assert.doesNotMatch(nodes.get("status").textContent, /已恢复/);
  assert.equal(timers.length, 0, "Another page must not trigger incremental analysis using old results");
  assert.deepEqual(messages.map((message) => message.type), ["GET_LOADED_ASINS", "RENDER_RESULTS"]);
});

test("starting after navigation uses the current page and handles absent Tab.url", async () => {
  const pageUrl = "https://www.amazon.com/s?k=sofa&page=2";
  const messages = [];
  const { context, nodes, saved } = await createPopupHarness(async (_tabId, message) => {
    messages.push(message);
    if (message.type === "GET_LOADED_ASINS") return { ok: true, url: pageUrl, asins: ["B000000001"] };
    if (message.type === "EXTRACT_PRODUCTS") return { ok: true, products: [{ asin: "B000000001" }] };
    assert.fail(`Unexpected message ${message.type}`);
  }, undefined, { query: async () => [{ id: 7 }] });
  nodes.get("requirements").value = "三人位沙发";
  await context.runCheck();
  const request = messages.find((message) => message.type === "EXTRACT_PRODUCTS");
  assert.equal(request.scope, "results");
  assert.equal(request.analysisContext.sourceUrl, pageUrl);
  assert.equal(request.analysisContext.marketplace, "www.amazon.com");
  assert.equal(nodes.get("checkResults").hidden, false);
  assert.equal(nodes.get("checkResults").disabled, false);
  assert.equal(nodes.get("checkResults").textContent, "开始分析本页");
  assert.equal(saved.get("amazonFitResults_tab_7").sourceUrl, pageUrl);
});

test("the current product uses a single start action and unsupported pages keep the action visible", async () => {
  const { context, nodes } = await createPopupHarness(async () => undefined);
  vm.runInContext("activeTabUrl = 'https://www.amazon.com/dp/B000000000'; updatePageContext()", context);
  assert.equal(nodes.get("checkCurrent").hidden, false);
  assert.equal(nodes.get("checkResults").hidden, true);
  vm.runInContext("activeTabUrl = ''; updatePageContext()", context);
  assert.equal(nodes.get("checkResults").hidden, false);
  assert.equal(nodes.get("checkCurrent").hidden, true);
});

test("an older navigation response cannot hide the start button after a newer refresh", async () => {
  let calls = 0;
  let resolveOldTab;
  const { context, nodes } = await createPopupHarness(async (_tabId, message) =>
    message.type === "GET_LOADED_ASINS"
      ? { ok: true, url: "https://www.amazon.com/s?k=sofa&page=2", asins: [] }
      : { ok: true, sourceMatches: false },
  undefined, { query: () => ++calls === 1
    ? new Promise((resolve) => { resolveOldTab = resolve; })
    : Promise.resolve([{ id: 7 }])
  });
  const staleRefresh = context.refreshActiveTab(true);
  await context.refreshActiveTab(true);
  resolveOldTab([{ id: 3, url: "https://example.com/" }]);
  await staleRefresh;
  assert.equal(nodes.get("checkResults").hidden, false);
  assert.match(nodes.get("pageContext").textContent, /第 2 页/);
  assert.equal(vm.runInContext("activeTabId", context), 7);
});

test("same-page incremental analysis still skips saved ASINs", async () => {
  const pageUrl = "https://www.amazon.com/s?k=sofa";
  const requests = [];
  const saved = new Map([["amazonFitResults_tab_7", {
    sourceUrl: pageUrl, requirements: "三人位沙发",
    results: [{ asin: "B000000000", verdict: "yes", confidence: .9 }]
  }]]);
  const { context, nodes, timers } = await createPopupHarness(async (_tabId, message) => {
    if (message.type === "GET_LOADED_ASINS") {
      return { ok: true, url: pageUrl, asins: ["B000000000", "B000000001"] };
    }
    if (message.type === "RENDER_RESULTS") {
      return { ok: true, sourceMatches: true, loadedAsins: ["B000000000", "B000000001"] };
    }
    if (message.type === "EXTRACT_PRODUCTS") {
      requests.push(message);
      return { ok: true, products: [{ asin: "B000000001" }] };
    }
    assert.fail(`Unexpected message ${message.type}`);
  }, undefined, { query: async () => [{ id: 7 }], saved });
  nodes.get("requirements").value = "三人位沙发";
  await context.refreshActiveTab(true);
  assert.equal(timers.length, 1);
  await context.runCheck({ incremental: true });
  assert.equal(requests.length, 1);
  assert.deepEqual(Array.from(requests[0].knownAsins), ["B000000000"]);
  assert.equal(requests[0].analysisContext.incremental, true);
});

test("an old worker without recovery support shows the extension reload step", async () => {
  const { context, nodes } = await createPopupHarness(async () => {
    throw new Error("Receiving end does not exist.");
  });
  const report = await context.renderPageResults(7, [], "https://www.amazon.com/s?k=sofa");
  assert.equal(report, null);
  assert.match(nodes.get("pageCoverage").textContent, /edge:\/\/extensions/);
  assert.doesNotMatch(nodes.get("pageCoverage").textContent, /Cannot read properties/);
  const focused = await context.focusPageResult(7, "B000000000", "https://www.amazon.com/s?k=sofa");
  assert.equal(focused.reason, "injection-failed");
  assert.match(focused.error, /重新加载/);
});

test("dynamic recovery initializes page results before focusing a product", async () => {
  const calls = [];
  const scripting = {
    async insertCSS(options) { calls.push({ type: "css", options }); },
    async executeScript(options) {
      if (options.files) {
        calls.push({ type: "files", options });
        return [];
      }
      calls.push({ type: "execute", message: options.args[0] });
      const renderer = {
        update(results, language, sourceUrl) {
          calls.push({ type: "update", results, language, sourceUrl });
          return {};
        },
        focus(asin, sourceUrl) {
          calls.push({ type: "focus", asin, sourceUrl });
          return { ok: true, asin };
        }
      };
      const result = await vm.runInNewContext(`(${options.func.toString()})(request)`, {
        request: options.args[0],
        AmazonFitPage: renderer
      });
      return [{ result }];
    }
  };
  const worker = await createDecisionHarness(undefined, {
    scripting,
    tabs: { get: async () => ({ url: "https://www.amazon.com/s?k=sofa" }) }
  });
  const { context } = await createPopupHarness(async () => undefined, worker.sendWorkerMessage);
  vm.runInContext("displayedResults = [{ asin: 'B000000000', verdict: 'yes', confidence: 0.9 }]", context);
  const result = await context.focusPageResult(7, "B000000000", "https://www.amazon.com/s?k=sofa");
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(calls.map((call) => call.type), ["css", "files", "execute", "update", "focus"]);
  assert.equal(calls[3].results[0].asin, "B000000000");
});

test("the previous missing-renderer response also triggers recovery", async () => {
  let repairs = 0;
  const { context } = await createPopupHarness(
    async () => ({ ok: false, error: "页面标记模块尚未加载，请刷新 Amazon 页面后重试。" }),
    async (message) => {
      assert.equal(message.type, "RESTORE_PAGE_RENDERER");
      repairs += 1;
      return { ok: true, renderedCount: 48, sourceMatches: true, loadedAsins: ["B000000000"] };
    }
  );
  const report = await context.renderPageResults(7, [], "https://www.amazon.com/s?k=sofa");
  assert.equal(report.renderedCount, 48);
  assert.equal(repairs, 1);
});

test("unrelated page errors are reported without reinjection", async () => {
  const { context, nodes } = await createPopupHarness(
    async () => ({ ok: false, error: "Unexpected page error" }),
    async () => { assert.fail("An unrelated error must not trigger reinjection"); }
  );
  assert.equal(await context.renderPageResults(7, [], "https://www.amazon.com/s?k=sofa"), null);
  assert.match(nodes.get("pageCoverage").textContent, /Unexpected page error/);
});

test("worker recovery rejects non-Amazon tabs before injecting", async () => {
  const worker = await createDecisionHarness(undefined, {
    scripting: {
      insertCSS: async () => assert.fail("Unexpected CSS injection"),
      executeScript: async () => assert.fail("Unexpected script injection")
    },
    tabs: { get: async () => ({ url: "https://example.com/" }) }
  });
  const result = await worker.sendWorkerMessage({
    type: "RESTORE_PAGE_RENDERER", tabId: 7, request: { type: "RENDER_RESULTS" }
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /Amazon/);
});

test("results are grouped strong, possible, unlikely, then detail failures", async () => {
  const context = await loadClassicScript("result-utils.js");
  const sorted = context.sortResultsByRelevance([
    { asin: "no", verdict: "no", probability: 0.1 },
    { asin: "possible", verdict: "uncertain", probability: 0.55 },
    { asin: "unavailable", verdict: "uncertain", detailUnavailable: true },
    { asin: "strong-low", verdict: "yes", probability: 0.74 },
    { asin: "strong-high", verdict: "yes", probability: 0.91 }
  ]);
  assert.deepEqual(Array.from(sorted, (item) => item.asin), [
    "strong-high", "strong-low", "possible", "no", "unavailable"
  ]);
});

for (const initialState of ["loaded", "missing-renderer", "disconnected"]) {
  test(`the side panel marks all 48 ASINs and scrolls with page state ${initialState}`, async () => {
    const cardClasses = [];
    const cards = Array.from({ length: 48 }, (_, index) => {
      const classes = new Set();
      const card = {
        asin: `B0000000${String(index).padStart(2, "0")}`,
        badges: [],
        scrolled: false,
        classList: {
          contains(name) { return classes.has(name); },
          add(name) { classes.add(name); },
          remove(name) { classes.delete(name); },
          toggle(name, enabled) {
            if (enabled) classes.add(name);
            else classes.delete(name);
          }
        },
        getAttribute(name) { return name === "data-asin" ? this.asin : ""; },
        getClientRects() { return [1]; },
        scrollIntoView() { this.scrolled = true; },
        querySelector(selector) {
          return selector.includes("amazon-fit-checker-badge")
            ? this.badges[0] || null
            : null;
        },
        querySelectorAll(selector) {
          return selector.includes("amazon-fit-checker-badge") ? this.badges : [];
        },
        prepend(marker) { this.badges.unshift(marker); }
      };
      cardClasses.push(classes);
      return card;
    });
    const document = {
      documentElement: {},
      querySelectorAll(selector) {
        if (selector.includes("data-component-type")) return cards;
        if (selector.includes("amazon-fit-checker-focused")) {
          return cards.filter((card) => card.classList.contains("amazon-fit-checker-focused"));
        }
        return [];
      },
      querySelector() { return null; },
      createElement() {
        return {
          dataset: {},
          attributes: {},
          setAttribute(name, value) { this.attributes[name] = value; },
          remove() {
            for (const card of cards) {
              card.badges = card.badges.filter((badge) => badge !== this);
            }
          }
        };
      }
    };
    let receiveMessage;
    const context = vm.createContext({
      chrome: { runtime: {
        sendMessage: async () => {},
        onMessage: { addListener(listener) { receiveMessage = listener; } }
      } },
      document,
      URL,
      location: { href: "https://www.amazon.com/s?k=sofa&ref=sr_pg_2", pathname: "/s", search: "?k=sofa" },
      currentUiLanguage: "zh",
      onUiLanguageChange() {},
      uiLanguageReady: new Promise(() => {}),
      window: {
        innerHeight: 1000,
        scrollY: 0,
        scrollTo() {},
        scrollBy() {}
      },
      MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
      setTimeout: () => 1,
      clearTimeout() {},
      matchMedia: () => ({ matches: false })
    });
    if (initialState === "loaded") {
      vm.runInContext(await readFile(new URL("page-renderer.js", extensionDirectory), "utf8"), context, {
        filename: "page-renderer.js"
      });
    }
    if (initialState !== "disconnected") {
      vm.runInContext(await readFile(new URL("content.js", extensionDirectory), "utf8"), context, {
        filename: "content.js"
      });
    }
    const injections = [];
    const worker = await createDecisionHarness(undefined, {
      tabs: { get: async () => ({ url: context.location.href }) },
      scripting: {
        async insertCSS(options) { injections.push(options); },
        async executeScript(options) {
          if (options.files) {
            for (const file of options.files) {
              vm.runInContext(readFileSync(new URL(file, extensionDirectory), "utf8"), context, {
                filename: file
              });
            }
            return [];
          }
          context.injectedRequest = options.args[0];
          const result = await vm.runInContext(`(${options.func.toString()})(injectedRequest)`, context);
          return [{ result }];
        }
      }
    });
    const messages = [];
    const { context: popup } = await createPopupHarness(async (tabId, message) => {
      assert.equal(tabId, 7);
      messages.push(message);
      if (!receiveMessage) throw new Error("Receiving end does not exist.");
      return new Promise((resolve) => receiveMessage(message, {}, resolve));
    }, worker.sendWorkerMessage);
    context.pageResults = cards.map((card, index) => ({
      asin: card.asin.toLowerCase(),
      verdict: index === 0 ? "yes" : index % 2 ? "uncertain" : "no",
      confidence: 0.88
    }));
    context.sourceUrl = "https://www.amazon.com/s?k=sofa";

    const report = await popup.renderPageResults(7, context.pageResults, context.sourceUrl);
    assert.equal(report.loadedAsins.length, 48);
    assert.equal(report.expectedCount, 48);
    assert.equal(report.renderedCount, 48);
    assert.equal(report.missingAsins.length, 0);
    assert.ok(cardClasses.every((classes, index) =>
      classes.has(index === 0
        ? "amazon-fit-checker-match"
        : index % 2 ? "amazon-fit-checker-uncertain" : "amazon-fit-checker-no")
    ));
    assert.ok(cards.every((card) => card.badges.length === 1));
    assert.equal(injections.length, initialState === "loaded" ? 0 : 1);

    // A fresh renderer has no stored source URL. Focusing must restore it with the results.
    vm.runInContext("AmazonFitPage.update([], 'zh', 'https://www.amazon.com/s?k=chairs')", context);
    popup.resultsForTest = context.pageResults;
    vm.runInContext("displayedResults = resultsForTest", popup);
    const focused = await popup.focusPageResult(7, "B000000024", context.sourceUrl);
    assert.equal(focused.ok, true);
    assert.equal(cards[24].scrolled, true);
    assert.ok(cardClasses[24].has("amazon-fit-checker-focused"));
    assert.deepEqual(messages.map((message) => message.type), ["RENDER_RESULTS", "FOCUS_RESULT"]);
    assert.equal(messages[1].results.length, 48);
    assert.equal(worker.outgoingRequests.length, 0);

    // Losing the renderer after restoring the page must also recover on a focus request.
    vm.runInContext("delete globalThis.AmazonFitPage", context);
    const recoveredFocus = await popup.focusPageResult(7, "B000000035", context.sourceUrl);
    assert.equal(recoveredFocus.ok, true);
    assert.equal(cards[35].scrolled, true);
    assert.ok(cardClasses[35].has("amazon-fit-checker-focused"));
    assert.ok(cards.every((card) => card.badges.length === 1));
    assert.equal(worker.outgoingRequests.length, 0);
  });
}

test("page renderer finds ASIN-linked cards when Amazon omits its primary card marker", async () => {
  const classNames = new Set();
  const badges = [];
  const fallbackCard = {
    classList: {
      contains(name) { return classNames.has(name); },
      add(name) { classNames.add(name); },
      remove(name) { classNames.delete(name); },
      toggle(name, enabled) {
        if (enabled) classNames.add(name);
        else classNames.delete(name);
      }
    },
    getAttribute(name) { return name === "data-asin" ? "B012345678" : ""; },
    closest() { return null; },
    querySelector(selector) {
      if (selector.includes("img, h2")) return {};
      return badges[0] || null;
    },
    querySelectorAll(selector) {
      if (selector === "a[href]") return [{ href: "https://www.amazon.com/dp/B012345678" }];
      return selector.includes("amazon-fit-checker-badge") ? badges : [];
    },
    prepend(badge) { badges.unshift(badge); }
  };
  const document = {
    documentElement: {},
    querySelectorAll(selector) {
      if (selector.includes("data-component-type")) return [];
      if (selector === "#search [data-asin]") return [fallbackCard];
      return [];
    },
    querySelector() { return null; },
    createElement() {
      return {
        dataset: {},
        setAttribute() {},
        remove() {
          const index = badges.indexOf(this);
          if (index >= 0) badges.splice(index, 1);
        }
      };
    }
  };
  const context = vm.createContext({
    chrome: { runtime: { sendMessage: async () => {} } },
    document,
    location: {
      href: "https://www.amazon.com/s?k=sofa&ref=sr_pg_2",
      pathname: "/s",
      origin: "https://www.amazon.com"
    },
    URL,
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    setTimeout: () => 1,
    clearTimeout() {},
    matchMedia: () => ({ matches: false })
  });
  vm.runInContext(await readFile(new URL("page-renderer.js", extensionDirectory), "utf8"), context, {
    filename: "page-renderer.js"
  });
  context.pageResults = [{ asin: "B012345678", verdict: "yes", confidence: 0.9 }];
  context.sourceUrl = "https://www.amazon.com/s?k=sofa";

  const report = vm.runInContext(
    "AmazonFitPage.update(pageResults, 'zh', sourceUrl)",
    context
  );
  assert.equal(report.sourceMatches, true);
  assert.deepEqual(Array.from(report.loadedAsins), ["B012345678"]);
  assert.deepEqual(Array.from(report.markedAsins), ["B012345678"]);
  assert.equal(badges.length, 1);
  assert.ok(classNames.has("amazon-fit-checker-match"));
});

test("page renderer scrolls to a product after lazy-loading more search results", async () => {
  const classes = new Set();
  const badges = [];
  const card = {
    scrolled: false,
    getAttribute(name) { return name === "data-asin" ? "B012345678" : ""; },
    getClientRects() { return [1]; },
    classList: {
      contains(name) { return classes.has(name); },
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      toggle(name, enabled) {
        if (enabled) classes.add(name);
        else classes.delete(name);
      }
    },
    scrollIntoView() { this.scrolled = true; },
    getBoundingClientRect() { return { top: 120, bottom: 300, height: 180 }; },
    querySelector(selector) {
      return selector.includes("amazon-fit-checker-badge") ? badges[0] || null : null;
    },
    querySelectorAll(selector) {
      return selector.includes("amazon-fit-checker-badge") ? badges : [];
    },
    prepend(badge) { badges.unshift(badge); }
  };
  let loaded = false;
  const scrollRoot = { scrollTop: 0, scrollHeight: 3000 };
  const document = {
    documentElement: scrollRoot,
    scrollingElement: scrollRoot,
    querySelectorAll(selector) {
      if (selector.includes("data-component-type")) return loaded ? [card] : [];
      if (selector === "#search [data-asin]") return loaded ? [card] : [];
      if (selector.includes("amazon-fit-checker-focused")) {
        return classes.has("amazon-fit-checker-focused") ? [card] : [];
      }
      return [];
    },
    querySelector() { return null; },
    createElement() {
      return {
        dataset: {},
        setAttribute() {},
        remove() {
          const index = badges.indexOf(this);
          if (index >= 0) badges.splice(index, 1);
        }
      };
    }
  };
  let timerId = 0;
  const context = vm.createContext({
    chrome: { runtime: { sendMessage: async () => {} } },
    document,
    URL,
    location: { href: "https://www.amazon.com/s?k=sofa", pathname: "/s" },
    window: {
      innerHeight: 800,
      scrollY: 0,
      scrollTo({ top }) {
        this.scrollY = top;
        scrollRoot.scrollTop = top;
        if (top >= 800) loaded = true;
      },
      scrollBy() {}
    },
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return []; } },
    setTimeout(callback, milliseconds) {
      const id = ++timerId;
      if (milliseconds === 220 || milliseconds === 300) queueMicrotask(callback);
      return id;
    },
    clearTimeout() {},
    matchMedia: () => ({ matches: false })
  });
  vm.runInContext(await readFile(new URL("page-renderer.js", extensionDirectory), "utf8"), context);
  vm.runInContext(
    "AmazonFitPage.update([], 'zh', 'https://www.amazon.com/s?k=sofa')",
    context
  );

  const focused = await vm.runInContext(
    "AmazonFitPage.focus('B012345678', 'https://www.amazon.com/s?k=sofa')",
    context
  );
  assert.equal(focused.ok, true);
  assert.equal(loaded, true);
  assert.equal(card.scrolled, true);
  assert.ok(classes.has("amazon-fit-checker-focused"));
});

test("all static extension interface labels have English translations", async () => {
  const directory = new URL("../", import.meta.url);
  const chrome = {
    storage: {
      local: { get: async () => ({ language: "en" }) },
      onChanged: { addListener() {} }
    }
  };
  const document = {
    documentElement: { lang: "" },
    querySelectorAll: () => []
  };
  const context = vm.createContext({ chrome, document });
  vm.runInContext(await readFile(new URL("i18n.js", directory), "utf8"), context);
  const translations = new Set(vm.runInContext("Object.keys(englishTranslations)", context));
  const missing = [];

  for (const name of await readdir(directory)) {
    if (!/\.(?:js|html)$/.test(name) || name === "i18n.js") continue;
    const source = await readFile(new URL(name, directory), "utf8");
    const keys = [
      ...source.matchAll(/translateUiText\(\s*"((?:[^"\\]|\\.)*)"/g),
      ...source.matchAll(/data-i18n(?:-placeholder|-aria-label|-title)?="((?:[^"\\]|\\.)*)"/g)
    ];
    for (const match of keys) {
      const key = JSON.parse(`"${match[1]}"`);
      if (!translations.has(key)) missing.push(`${name}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});
