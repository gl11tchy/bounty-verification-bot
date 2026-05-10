const fs = require("node:fs");
const path = require("node:path");
const {
  DEFAULT_CONFIG,
  extractClaim,
  formatReport,
  isClaimComment,
  normalizeConfig,
  stripHtml,
  countWords
} = require("./claim");

function input(name, fallback = "") {
  const key = `INPUT_${name.replace(/ /g, "_").replace(/-/g, "_").toUpperCase()}`;
  return process.env[key] || fallback;
}

function loadJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_) {
    return fallback;
  }
}

function repoApiBase(event) {
  const api = process.env.GITHUB_API_URL || "https://api.github.com";
  return `${api}/repos/${event.repository.full_name}`;
}

async function githubFetch(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "x-github-api-version": "2022-11-28",
      ...(options.headers || {})
    }
  });
  return response;
}

async function followsTarget(user, targetOwner, token) {
  const api = process.env.GITHUB_API_URL || "https://api.github.com";
  const response = await githubFetch(`${api}/users/${user}/following/${targetOwner}`, token);
  if (response.status === 204) return true;
  if (response.status === 404) return false;
  throw new Error(`follow check failed: HTTP ${response.status}`);
}

async function countTargetStars(user, targetOwner, token) {
  const api = process.env.GITHUB_API_URL || "https://api.github.com";
  let page = 1;
  let count = 0;
  while (page <= 10) {
    const response = await githubFetch(
      `${api}/users/${user}/starred?per_page=100&page=${page}`,
      token
    );
    if (!response.ok) throw new Error(`star check failed: HTTP ${response.status}`);
    const repos = await response.json();
    if (!Array.isArray(repos) || repos.length === 0) break;
    count += repos.filter((repo) => repo.owner && repo.owner.login === targetOwner).length;
    if (repos.length < 100) break;
    page += 1;
  }
  return count;
}

async function checkWallet(walletId, nodeUrl) {
  if (!walletId) return { id: "", exists: false };
  const url = `${nodeUrl.replace(/\/$/, "")}/wallet/balance?miner_id=${encodeURIComponent(walletId)}`;
  const response = await fetch(url);
  if (!response.ok) return { id: walletId, exists: false, status: response.status };
  const data = await response.json();
  return {
    id: walletId,
    exists: data && data.miner_id === walletId,
    balanceRtc: data ? data.amount_rtc : undefined,
    status: response.status
  };
}

async function checkUrl(url) {
  let response;
  try {
    response = await fetch(url, { method: "HEAD", redirect: "follow" });
    if (!response.ok || response.status === 405) {
      response = await fetch(url, { method: "GET", redirect: "follow" });
    }
  } catch (error) {
    return { url, live: false, error: error.message };
  }

  const result = {
    url,
    live: response.ok,
    status: response.status,
    contentType: response.headers.get("content-type") || ""
  };

  if (response.ok && /dev\.to|medium\.com/i.test(url) && response.body) {
    const html = await response.text();
    result.wordCount = countWords(stripHtml(html));
  }
  return result;
}

async function findDuplicateClaims(event, claim, token, config) {
  const limit = Number(config.duplicateLookbackComments || 100);
  const response = await githubFetch(
    `${repoApiBase(event)}/issues/${event.issue.number}/comments?per_page=${Math.min(limit, 100)}`,
    token
  );
  if (!response.ok) throw new Error(`comments check failed: HTTP ${response.status}`);
  const comments = await response.json();
  return comments
    .filter((comment) => comment.id !== event.comment.id)
    .filter((comment) => {
      const body = String(comment.body || "").toLowerCase();
      const sameUser = claim.githubUser && body.includes(claim.githubUser.toLowerCase());
      const sameWallet = claim.wallet && body.includes(claim.wallet.toLowerCase());
      const paid = /\b(paid|payout|transferred|tx\s*:|confirmed transfer)\b/i.test(body);
      return (sameUser || sameWallet) && paid;
    })
    .map((comment) => ({
      author: comment.user ? comment.user.login : "",
      issueNumber: event.issue.number,
      url: comment.html_url
    }));
}

async function buildVerification(event, token, nodeUrl, config) {
  const claim = extractClaim(event.comment.body, event.comment.user.login);
  const [follows, stars, wallet, urls, duplicates] = await Promise.all([
    followsTarget(claim.githubUser, config.targetOwner, token),
    countTargetStars(claim.githubUser, config.targetOwner, token),
    checkWallet(claim.wallet, nodeUrl),
    Promise.all(claim.urls.map(checkUrl)),
    findDuplicateClaims(event, claim, token, config)
  ]);

  return {
    githubUser: claim.githubUser,
    followsTarget: follows,
    targetRepoStars: stars,
    wallet,
    urls,
    duplicates
  };
}

async function postComment(event, token, body) {
  const response = await githubFetch(`${repoApiBase(event)}/issues/${event.issue.number}/comments`, token, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ body })
  });
  if (!response.ok) throw new Error(`comment post failed: HTTP ${response.status}`);
}

async function main() {
  const token = input("github-token", process.env.GITHUB_TOKEN || "");
  if (!token) throw new Error("github-token is required");

  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error("GITHUB_EVENT_PATH is required");

  const event = loadJson(eventPath, null);
  if (!event || !event.comment || !event.issue || !event.repository) {
    throw new Error("This action expects an issue_comment event");
  }

  const configPath = input("config-path", ".github/bounty-rules.json");
  const config = normalizeConfig(loadJson(path.resolve(configPath), DEFAULT_CONFIG));

  if (!isClaimComment(event.comment.body, config)) {
    console.log("No bounty claim keywords found; skipping.");
    return;
  }

  const nodeUrl = input("rustchain-node-url", "https://50.28.86.131");
  const result = await buildVerification(event, token, nodeUrl, config);
  const report = formatReport(result, config);
  console.log(report);

  if (input("dry-run", "false").toLowerCase() === "true") return;
  await postComment(event, token, report);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = {
  buildVerification,
  checkUrl,
  checkWallet,
  countTargetStars,
  findDuplicateClaims,
  followsTarget
};
