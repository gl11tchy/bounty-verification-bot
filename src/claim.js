const DEFAULT_CONFIG = {
  targetOwner: "Scottcjn",
  followRewardRtc: 1,
  starRewardRtc: 1,
  maxStarRewardRtc: 50,
  walletRewardRtc: 0,
  articleLiveRewardRtc: 0,
  minimumArticleWords: 500,
  duplicateLookbackComments: 100,
  claimKeywords: ["claim", "claiming", "wallet:", "stars:", "github:"]
};

function normalizeConfig(config = {}) {
  return { ...DEFAULT_CONFIG, ...config };
}

function isClaimComment(body, config = DEFAULT_CONFIG) {
  const text = String(body || "").toLowerCase();
  return normalizeConfig(config).claimKeywords.some((keyword) =>
    text.includes(String(keyword).toLowerCase())
  );
}

function firstMatch(body, patterns) {
  for (const pattern of patterns) {
    const match = String(body || "").match(pattern);
    if (match && match[1]) return match[1].trim().replace(/^@/, "");
  }
  return "";
}

function extractClaim(body, fallbackUser) {
  const text = String(body || "");
  const githubUser =
    firstMatch(text, [
      /(?:github|user|username)\s*:\s*@?([A-Za-z0-9-]+)/i,
      /@([A-Za-z0-9-]+)/
    ]) || fallbackUser || "";

  const wallet = firstMatch(text, [
    /(?:rtc\s*)?wallet(?:\s+address)?\s*:\s*`?([A-Za-z0-9_.:-]+)`?/i,
    /miner[_\s-]?id\s*:\s*`?([A-Za-z0-9_.:-]+)`?/i,
    /\b(RTC[a-fA-F0-9]{40})\b/
  ]);

  const urls = [...text.matchAll(/https?:\/\/[^\s)>\]]+/g)].map((match) =>
    match[0].replace(/[.,;]+$/, "")
  );

  return { githubUser, wallet, urls };
}

function stripHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z0-9#]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text) {
  const words = String(text || "").match(/[A-Za-z0-9][A-Za-z0-9'-]*/g);
  return words ? words.length : 0;
}

function formatBool(value, yes = "Yes", no = "No") {
  if (yes === "Yes" && no === "No") return value ? "Yes" : "No";
  return value ? `Yes - ${yes}` : `No - ${no}`;
}

function duplicateSummary(duplicates) {
  if (!duplicates || duplicates.length === 0) return "None found";
  return duplicates
    .slice(0, 3)
    .map((item) => `#${item.issueNumber || "?"} by ${item.author || "unknown"}`)
    .join(", ");
}

function suggestedPayoutRtc(result, config = DEFAULT_CONFIG) {
  const rules = normalizeConfig(config);
  let total = 0;
  if (result.followsTarget) total += Number(rules.followRewardRtc || 0);
  total += Math.min(
    Number(result.targetRepoStars || 0) * Number(rules.starRewardRtc || 0),
    Number(rules.maxStarRewardRtc || 0)
  );
  if (result.wallet && result.wallet.exists) {
    total += Number(rules.walletRewardRtc || 0);
  }
  if ((result.urls || []).some((url) => url.live)) {
    total += Number(rules.articleLiveRewardRtc || 0);
  }
  return total;
}

function formatReport(result, config = DEFAULT_CONFIG) {
  const payout = suggestedPayoutRtc(result, config);
  const walletStatus = result.wallet && result.wallet.id
    ? formatBool(result.wallet.exists, `Balance: ${result.wallet.balanceRtc ?? "unknown"} RTC`, "Not found")
    : "Not provided";
  const urlStatus = (result.urls || []).length
    ? result.urls
        .map((url) => {
          const words = typeof url.wordCount === "number" ? `, ${url.wordCount} words` : "";
          return `${url.live ? "Live" : "Unavailable"} (${url.status || "n/a"}${words})`;
        })
        .join("; ")
    : "No URL found";

  return [
    `## Automated Verification for @${result.githubUser}`,
    "",
    "| Check | Result |",
    "|-------|--------|",
    `| Follows @${normalizeConfig(config).targetOwner} | ${formatBool(result.followsTarget)} |`,
    `| ${normalizeConfig(config).targetOwner} repos starred | ${result.targetRepoStars || 0} |`,
    `| Wallet \`${result.wallet?.id || ""}\` exists | ${walletStatus} |`,
    `| Article / URL link | ${urlStatus} |`,
    `| Previous paid/duplicate claims | ${duplicateSummary(result.duplicates)} |`,
    "",
    `**Suggested payout**: ${payout} RTC`,
    "",
    "_Human review still required before payment._"
  ].join("\n");
}

module.exports = {
  DEFAULT_CONFIG,
  normalizeConfig,
  isClaimComment,
  extractClaim,
  stripHtml,
  countWords,
  suggestedPayoutRtc,
  formatReport
};
