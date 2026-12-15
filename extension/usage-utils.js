function createEmptyUsage() {
  return {
    trackingVersion: 2,
    incompleteHistory: false,
    requestCount: 0,
    analyzedProductCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    tokensByModality: {},
    estimatedCostUsd: 0,
    pricedRequestCount: 0,
    providerPricedRequestCount: 0,
    ratePricedRequestCount: 0,
    missingUsageRequestCount: 0,
    failedRequestCount: 0
  };
}

function normalizeUsage(value) {
  const usage = createEmptyUsage();
  if (!value || typeof value !== "object") return usage;
  for (const key of [
    "requestCount", "analyzedProductCount", "inputTokens", "outputTokens",
    "estimatedCostUsd", "pricedRequestCount", "providerPricedRequestCount",
    "ratePricedRequestCount", "missingUsageRequestCount", "failedRequestCount"
  ]) {
    const number = Number(value[key]);
    if (Number.isFinite(number) && number >= 0) usage[key] = number;
  }
  usage.incompleteHistory = Boolean(
    value.incompleteHistory || (usage.requestCount > 0 && value.trackingVersion !== 2)
  );
  if (value.tokensByModality && typeof value.tokensByModality === "object") {
    for (const [modality, count] of Object.entries(value.tokensByModality)) {
      const number = Number(count);
      if (Number.isFinite(number) && number >= 0) usage.tokensByModality[modality] = number;
    }
  }
  return usage;
}

function recordResponseUsage(totalUsage, responseUsage, inputPricePerMillionUsd) {
  const inputTokens = responseUsage?.total_input_tokens;
  const outputTokens = responseUsage?.total_output_tokens;
  const hasInputTokens = Number.isFinite(inputTokens) && inputTokens >= 0;
  const hasOutputTokens = Number.isFinite(outputTokens) && outputTokens >= 0;

  if (hasInputTokens) totalUsage.inputTokens += inputTokens;
  if (hasOutputTokens) totalUsage.outputTokens += outputTokens;

  const modalityUsage = Array.isArray(responseUsage?.input_tokens_by_modality)
    ? responseUsage.input_tokens_by_modality
    : [];
  for (const entry of modalityUsage) {
    const modality = String(entry?.modality || "").trim().toLowerCase();
    const number = entry?.tokens;
    if (modality && Number.isFinite(number) && number >= 0) {
      totalUsage.tokensByModality[modality] =
        (totalUsage.tokensByModality[modality] || 0) + number;
    }
  }

  const providerCost = responseUsage?.estimated_cost_usd;
  if (Number.isFinite(providerCost) && providerCost >= 0) {
    totalUsage.estimatedCostUsd += providerCost;
    totalUsage.pricedRequestCount += 1;
    totalUsage.providerPricedRequestCount += 1;
  } else if (hasInputTokens) {
    totalUsage.estimatedCostUsd += inputTokens * inputPricePerMillionUsd / 1_000_000;
    totalUsage.pricedRequestCount += 1;
    totalUsage.ratePricedRequestCount += 1;
  }

  if (!hasInputTokens || !hasOutputTokens) totalUsage.missingUsageRequestCount += 1;
}
