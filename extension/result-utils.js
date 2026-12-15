function sortResultsByRelevance(results) {
  const rank = (item) => {
    if (item.detailUnavailable) return 3;
    if (item.verdict === "yes") return 0;
    if (item.verdict === "uncertain") return 1;
    if (item.verdict === "no") return 2;
    return 3;
  };

  return [...results].sort((left, right) => {
    const rankDifference = rank(left) - rank(right);
    if (rankDifference) return rankDifference;

    const leftProbability = Number.isFinite(left.probability) ? left.probability : -1;
    const rightProbability = Number.isFinite(right.probability) ? right.probability : -1;
    return rightProbability - leftProbability;
  });
}
