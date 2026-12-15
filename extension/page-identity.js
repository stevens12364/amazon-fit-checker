(() => {
  const trackingParameters = new Set([
    "qid", "xpid", "crid", "sprefix", "ref", "ref_", "sr"
  ]);
  function isAmazonHost(hostname) {
    return /(?:^|\.)amazon\.[a-z.]+$/i.test(hostname);
  }

  function pageIdentity(value) {
    try {
      const url = new URL(value);
      if (!isAmazonHost(url.hostname)) return "";

      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      const origin = `${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`;
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const productMatch = path.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (productMatch) {
        return `${origin}/dp/${productMatch[1].toUpperCase()}`;
      }

      if (/^\/s$/i.test(path)) {
        const keyword = (
          url.searchParams.get("k") ||
          url.searchParams.get("field-keywords") ||
          url.searchParams.get("keywords") ||
          ""
        ).trim().replace(/\s+/g, " ").toLowerCase();
        const department = (url.searchParams.get("i") || "").trim().toLowerCase();
        const page = Math.max(1, Number.parseInt(url.searchParams.get("page") || "1", 10) || 1);
        return `${origin}${path}?k=${encodeURIComponent(keyword)}&i=${encodeURIComponent(department)}&page=${page}`;
      }

      const stableEntries = [];
      for (const [rawKey, rawValue] of url.searchParams) {
        const key = rawKey.toLowerCase();
        if (trackingParameters.has(key) || key.startsWith("pd_rd_")) continue;
        stableEntries.push([key, rawValue]);
      }
      stableEntries.sort(([leftKey, leftValue], [rightKey, rightValue]) =>
        leftKey.localeCompare(rightKey) || leftValue.localeCompare(rightValue)
      );
      const query = stableEntries
        .map(([key, entryValue]) => `${encodeURIComponent(key)}=${encodeURIComponent(entryValue)}`)
        .join("&");
      return `${origin}${path}${query ? `?${query}` : ""}`;
    } catch {
      return "";
    }
  }

  function sameAmazonPage(left, right) {
    const leftIdentity = pageIdentity(left);
    return Boolean(leftIdentity) && leftIdentity === pageIdentity(right);
  }

  const api = { pageIdentity, sameAmazonPage };
  globalThis.AmazonFitPageIdentity = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
