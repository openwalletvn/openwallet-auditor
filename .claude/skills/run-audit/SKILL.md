---
name: run-audit
description: Run Owalski's audit by hand from this repo - the weekly sample, the tiebreak, findings and the scorecard - through the same scripts as GitHub Actions, without clashing with an automatic run. Use when the owner says "run Owalski", "run the audit now", "audit this week", "tiebreak", or "update the scorecard".
---

# Run Owalski by hand

1. Check nothing automatic is running: `gh run list --status in_progress`. If something is, wait. `src/run.ts` refuses to start anyway.
2. Make sure `ANTHROPIC_API_KEY` is set (Owalski's own key). Never print it.
3. Run the steps the workflow runs, in order:
   - `npm run audit:week -- --cards 8` (`--date YYYY-MM-DD` uses that date's seed; a date that already has a run gets the next run's seed, date × 100 + run number, so it samples other cards)
   - `npm run audit:tiebreak`
   - `npm run audit:report` (files issues with `gh`; ask the owner first when running by hand)
   - `npm run audit:scorecard`
4. Read `results/SCORECARD.md` and report it to the owner: accuracy with its margin, planted errors caught, findings filed.
5. Commit `runs/` and `results/` ("audit: <date> (manual)") and push, after the owner's go.

Keep to the outsider rule in `AGENTS.md`: read nothing from OpenWallet's repositories.
