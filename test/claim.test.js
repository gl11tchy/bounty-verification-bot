const assert = require("node:assert/strict");
const test = require("node:test");
const {
  countWords,
  extractClaim,
  formatReport,
  isClaimComment,
  suggestedPayoutRtc
} = require("../src/claim");

test("detects bounty claim keywords", () => {
  assert.equal(isClaimComment("Wallet: RTCabc"), true);
  assert.equal(isClaimComment("Claiming star bounty"), true);
  assert.equal(isClaimComment("just chatting"), false);
});

test("extracts GitHub user, wallet, and URLs", () => {
  const claim = extractClaim(
    "GitHub: @alice\nWallet: RTC0123456789abcdef0123456789abcdef01234567\nArticle: https://dev.to/a/post",
    "fallback"
  );
  assert.equal(claim.githubUser, "alice");
  assert.equal(claim.wallet, "RTC0123456789abcdef0123456789abcdef01234567");
  assert.deepEqual(claim.urls, ["https://dev.to/a/post"]);
});

test("falls back to comment author when no GitHub user is present", () => {
  const claim = extractClaim("Wallet: alice-wallet", "commenter");
  assert.equal(claim.githubUser, "commenter");
  assert.equal(claim.wallet, "alice-wallet");
});

test("counts words after simple tokenization", () => {
  assert.equal(countWords("one two three"), 3);
  assert.equal(countWords("hello-world can't stop"), 3);
});

test("computes payout from follow and capped stars", () => {
  const result = {
    followsTarget: true,
    targetRepoStars: 99,
    wallet: { exists: true },
    urls: []
  };
  assert.equal(suggestedPayoutRtc(result), 51);
});

test("formats markdown verification report", () => {
  const report = formatReport({
    githubUser: "alice",
    followsTarget: true,
    targetRepoStars: 4,
    wallet: { id: "alice-wallet", exists: true, balanceRtc: 2 },
    urls: [{ live: true, status: 200, wordCount: 612 }],
    duplicates: []
  });
  assert.match(report, /Automated Verification for @alice/);
  assert.match(report, /Suggested payout/);
  assert.match(report, /alice-wallet/);
});
