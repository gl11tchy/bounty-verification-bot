# RustChain Bounty Verification Bot

This repository contains a dependency-free GitHub Action that verifies RustChain bounty claim comments and posts a human-reviewable report.

It is built for [rustchain-bounties#747](https://github.com/Scottcjn/rustchain-bounties/issues/747): the bot reads new issue comments, detects claim language, checks public GitHub/RustChain evidence, and summarizes the suggested payout. It never executes payment.

## Features

- Detects bounty claim comments from keywords such as `Claiming`, `Wallet:`, `Stars:`, and `GitHub:`
- Checks whether the claimant follows `@Scottcjn`
- Counts how many `Scottcjn/*` repositories the claimant has starred
- Verifies a RustChain wallet or `miner_id` through the node balance API
- Checks article or proof URLs for live HTTP status
- Counts words for Dev.to and Medium links when content is available
- Scans prior issue comments for paid duplicate claims
- Posts a markdown verification table back to the issue
- Supports dry-run mode for safe testing
- Uses a JSON config file for payout rules

## Usage

Add this workflow to the repository that hosts bounty issues:

```yaml
name: Verify bounty claim

on:
  issue_comment:
    types: [created]

permissions:
  issues: write
  contents: read

jobs:
  verify:
    if: contains(github.event.comment.body, 'Wallet:') || contains(github.event.comment.body, 'Claim')
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: gl11tchy/bounty-verification-bot@v1
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          rustchain-node-url: https://50.28.86.131
```

Optional config can live at `.github/bounty-rules.json`:

```json
{
  "targetOwner": "Scottcjn",
  "followRewardRtc": 1,
  "starRewardRtc": 1,
  "maxStarRewardRtc": 50,
  "walletRewardRtc": 0,
  "articleLiveRewardRtc": 0,
  "minimumArticleWords": 500,
  "duplicateLookbackComments": 100
}
```

## Example Output

```markdown
## Automated Verification for @alice

| Check | Result |
|-------|--------|
| Follows @Scottcjn | Yes |
| Scottcjn repos starred | 12 |
| Wallet `alice-wallet` exists | Yes - Balance: 4.25 RTC |
| Article / URL link | Live (200, 612 words) |
| Previous paid/duplicate claims | None found |

**Suggested payout**: 13 RTC

_Human review still required before payment._
```

## Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `github-token` | yes | | Token used to read GitHub data and post comments |
| `rustchain-node-url` | no | `https://50.28.86.131` | RustChain node base URL |
| `config-path` | no | `.github/bounty-rules.json` | Payout rules file |
| `dry-run` | no | `false` | Print report without posting |

## Local Verification

```bash
npm test
npm run verify
```

## Safety

The bot only verifies evidence and suggests a payout. It does not transfer RTC, mutate wallets, or approve claims. A human maintainer remains the final payment authority.
