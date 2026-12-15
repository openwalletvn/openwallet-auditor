# openwallet-auditor: notes for agents

This is Owalski, OpenWallet's outside auditor. Read `README.md` first.

## The outsider rule

- Read only what the public can: openwallet.vn (sitemap, pages), the public MCP at `mcp.openwallet.vn`, OpenWallet's public change feed, and the banks' own sites. MCP calls carry `X-OW-Internal` (secret `OW_INTERNAL_KEY`, local copy `~/.config/openwallet-security/internal.env`; owner, 2026-12-15) so a run is not counted toward the MCP's daily `get_card` cap and bulk-pull alerts; it changes no data.
- Never read OpenWallet's repositories (`openwallet-data`, `openwallet-web`, `openwallet-mcp-v2`), even when they sit next to this folder on the same Mac. Never copy anything from them here.
- The answering step (`src/answer.ts`) gets only the question and the bank's site. Never pass it OpenWallet's value, quote or source URL, and keep openwallet.vn in its blocked domains.

## Manual and automatic runs

GitHub Actions runs Owalski every Wednesday (`.github/workflows/owalski.yml`). It can also be run by hand from Claude Code on the owner's Mac, through the same scripts:

- Use the `run-audit` skill (`.claude/skills/run-audit/SKILL.md`). Your session only starts the scripts; it doesn't answer questions itself.
- `src/run.ts` keeps runs apart. A run takes `.lock`, and a manual run refuses to start while an automatic run is in progress (`gh run list`). Each run writes its own `runs/<date>-<task>.json`, marked `runner: manual` or `actions`.
- A manual run on a day that already has a run writes `runs/<date>-week-2.json` beside the first, with its own seed (date × 100 + 2), so it samples other cards. Checks you pick yourself are not random, so keep them out of `runs/` and the accuracy rate unless the owner says otherwise.
- Commit `runs/` and `results/` after a manual run, the same way the workflow does.

## Rules

- `npm test` and `npx tsc -p .` pass before every commit.
- Findings are issues in this repo with the label `de-xuat-sua` and the ```json block from `src/report.ts`. OpenWallet's Owie reads that format, so don't change it without a new `owalski` version number in the block.
