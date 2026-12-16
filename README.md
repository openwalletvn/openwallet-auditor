<img src="assets/owalski.svg" alt="" width="64" height="64">

# Owalski, OpenWallet's outside auditor

Owalski checks what [openwallet.vn](https://openwallet.vn) shows about Vietnamese bank cards against the banks' own pages. It's a strict reader: it never rounds a number and counts nothing without a quote ("Không có trích dẫn thì không tính").

## What it can see

Only what anyone can see:

- openwallet.vn's sitemap and its public MCP (`mcp.openwallet.vn`), to list cards and read what OpenWallet shows;
- the banks' own websites, which it searches and reads itself.

It never reads OpenWallet's repositories, and nothing in them exists for Owalski. One exception (2026-12-15): its MCP calls carry OpenWallet's internal tag, so its weekly run is not counted as a bulk pull (the MCP caps and flags callers who read many cards in a day). The data it gets is the same, though the MCP skips its per-caller output fingerprint on tagged calls. The OpenWallet team built it and runs it, but it sees only what you see. Its code and every check it makes are public, so you can run it yourself.

## How a check works

The method follows standard data-audit practice: double data entry, source data verification, acceptance sampling (ISO 2859), separation of duties and planted test errors.

1. **Sample.** Each week, 8 cards are picked at random from the public card list: 5 from cards with cashback and 3 from all the others (stratified sampling: cashback numbers drive rankings and are the hardest to read, so they get more checks; the scorecard reports each group and an overall figure weighted by group size). Every key number of each card is checked: annual fees, foreign and cash fees, interest, interest-free days, flat cashback rates (cluster sampling: whole cards, so each sampled card gets a full result). The seed is the date, so anyone can repeat the pick; a second run on the same day uses the date × 100 + its run number (2026-12-04, run 2 → 2026120402), so it checks other cards.
2. **Blind answer.** For each card, one fresh Claude call (Claude Haiku 5.5) gets only the questions and the bank's website, such as "the annual fee of the main card of card X, in VND". It never gets OpenWallet's value, quote or source, and openwallet.vn is blocked for its search and fetch tools. It answers with the number, the exact quote and the page. A question carries only the unit: an interest rate is asked per month or per year as the card's public data states it (most Vietnamese banks quote %/tháng), and a business card is named as one (thẻ doanh nghiệp). It may run up to 5 searches and read up to 8 pages per card. When it ends without that answer, it is asked once more for it from what it read. Numbers still missing get a second look at any image document it fetched from the bank's own site (some banks publish the fee schedule as a picture, which the fetch tool can't read): the images are downloaded and shown to a fresh call with only those questions.
3. **Compare.** The answer is compared with what the public MCP shows. About 5 times a month, the shown value is swapped for a wrong one before comparing. The swap is picked after the answers are in, among the numbers Owalski found (a planted error on a number it couldn't find can't be caught; before 2026-12-12, 4 of the first 10 landed there, and the scorecard lists them apart). The answering step never sees what openwallet.vn shows, so it can't know which checks these are, and they measure whether Owalski catches errors.
4. **Tiebreak.** Each disagreement goes to a fresh Claude Sonnet 5.5 call. It gets both answers as "A" and "B", is not told which one is OpenWallet's, reads the pages itself, and decides.
5. **Finding.** When the bank's page is right and openwallet.vn is wrong, Owalski opens an issue here with the label `de-xuat-sua`. The issue contains the quote, the page and a ```json block. OpenWallet's own bot (Owie) reads these issues like anyone could, fixes the data and replies once. Owalski closes the issue when OpenWallet's public change feed shows the correction.

Every real check, per card and latest first, is in [`results/checks.json`](results/checks.json) (openwallet.vn shows it on each card's page). Every run's trace is in [`runs/`](runs): the seed, the model, every question, every page fetched, the answer and quote, the comparison, and which checks were planted.

## Audit criteria

When the bank's own documents disagree, Owalski counts them in this order (the answering step and the tiebreak both use these rules word for word, `src/criteria.ts`):

1. The fee schedule ("biểu phí") wins over the card page.
2. When a fee depends on the customer group (for example priority customers "KHUT" against everyone else), the fee is the standard customer's.
3. A promotion or a waiver condition ("miễn phí năm đầu", fee refunded after some spending) doesn't change the fee itself.
4. The foreign-currency transaction fee is the total of every percentage fee the bank charges on a purchase in a foreign currency (for example "phí xử lý giao dịch ngoại tệ" + "phí chênh lệch tỷ giá"), before VAT. Added on 2026-12-16 after three false alarms ([#3](https://github.com/openwalletvn/openwallet-auditor/issues/3), [#10](https://github.com/openwalletvn/openwallet-auditor/issues/10), [#11](https://github.com/openwalletvn/openwallet-auditor/issues/11)) each read only one of the two fees.

These were added on 2026-12-01, after Owalski's first two findings ([#1](https://github.com/openwalletvn/openwallet-auditor/issues/1), [#2](https://github.com/openwalletvn/openwallet-auditor/issues/2)) trusted a card page's "Miễn phí thường niên" over the fee schedule's "KHUT: Miễn phí | KH khác: 200.000 VND/năm". Both were decided again under these criteria; the earlier decision stays in the trace.

## Scorecards

[`results/SCORECARD.md`](results/SCORECARD.md) (data in `results/scorecard.json`) has two parts:

- **OpenWallet's data:** the accuracy of what openwallet.vn shows, with its 95% margin, per type of fact and per month.
- **Owalski itself:** planted errors caught, false alarms, facts not found on the bank's pages, coverage and cost.

## Run it yourself

```bash
npm ci
export ANTHROPIC_API_KEY=...
npm run audit:week -- --cards 3  # a small sample
npm run audit:tiebreak
npm run audit:scorecard
```

`npm run audit:report` files issues in the repo of whoever runs it, through `gh`.
