# Version 1 plan

Condensed from the plan Hoang approved on 2026-12-28: https://claude.ai/artifact/Tv7KAakaZycwvfbgodo4oQ

## The salon

3 to 6 workers, some employees and some chair renters.

## Build order

On 2026-12-28 Hoang shortened this from 8 weeks to 8 days, so version 1 is due on Tuesday 5 January 2027. Login, workers and daily sales entry are day 0, because everything else needs them.

| Day | Result |
| --- | --- |
| 1, Tue 29 Dec | Split percentages and VAT rates with start dates |
| 2, Wed 30 Dec | Monthly split |
| 3, Thu 31 Dec | Split checked against one past month; months can be closed |
| 4, Fri 1 Jan | Rent invoices as PDF |
| 5, Sat 2 Jan | Monthly VAT estimate; the app is online and the owner starts using it |
| 6, Sun 3 Jan | Costs and profit |
| 7, Mon 4 Jan | Inventory |
| 8, Tue 5 Jan | Fixes from the owner's first days |

Cut features rather than move the date: inventory first, then costs and profit. The check against a past month is never cut. Until it passes, the split is not used for real pay.

Work that waits for an answer or a review is set aside, and the next task that doesn't depend on it starts. Tasks that share no files run at the same time.

## Open questions for the owner

Each has the day its answer starts to hold up work. Where there is a default, build with it and correct it later.

1. Day 1: why not use Timma's salary reports and rent invoices? The answer could remove the split and invoices, so ask it first. Default: build both, because waiting would cost a day.
2. Day 1: is one percentage per employee enough, or does a split change by treatment or after material costs? Default: one percentage.
3. Day 2: do card and Timma fees come off before the split? Default: calculate the split before fees.
4. Day 2: are shares rounded once a month or every day? The two can differ by a cent, so check it against their past month. Default: once a month.
5. Day 3: can we have one past month of the owner's numbers to test against? No default.
6. Day 3: when a closed month is corrected, do the original date's VAT rate and percentage apply? Default: yes.
7. Day 4: what must a rent invoice show (business details, each renter's rent, due date, bank account), and must it be in Finnish? No default for the details.
8. Day 6: which costs does the owner want to enter, and what do employer costs add to pay? No default.

## Open questions for the accountant

Ask all of these by Thursday 31 December, before the public holiday and the weekend.

1. Day 2: does the 25.5% standard VAT rate apply to the salon's sales? The split needs it too. Default: yes.
2. Day 4: does chair rent carry VAT? No default.
3. Day 5: does the VAT estimate deduct VAT on purchases? Default: no.
4. Day 6: are costs entered with or without VAT when calculating profit? No default.

## Open question for Hoang

1. Day 3: which EU host should it run on? The app has to be online on day 5.

## Rules

- **Profit**: sales without VAT plus chair rent, minus employee pay with employer costs, supplies when bought, and other costs the owner types in. It is an estimate, not bookkeeping.
- **VAT**: a monthly estimate only.
- **Rent invoices**: one PDF per chair renter per month. They may need Finnish.
- **Proof**: the split must match one past month of the owner's numbers to the cent before it is used for real pay.

## Not in version 1

- Bookings, a customer page and Stripe
- Automatic import from Timma
- Tax filing and payroll
- Employee logins, or more than one salon
