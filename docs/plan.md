# Version 1 plan

Condensed from the plan Hoang approved on 2026-12-28: https://claude.ai/artifact/Tv7KAakaZycwvfbgodo4oQ

## The salon

3 to 6 workers, some employees and some chair renters.

## Build order

Login and daily sales entry come first, because everything else needs them.

| Week | Result |
| --- | --- |
| 1 | Login, workers and daily sales entry work online |
| 2 | Percentages and the monthly split |
| 3 | Split matches one past month; months can be closed |
| 4 | Rent invoices as PDF |
| 5 | Monthly VAT estimate; owner starts using the tool |
| 6 | Costs and profit |
| 7 | Inventory |
| 8 | Fixes from the owner's real use |

Cut features rather than move the date. Inventory waits first.

## Open questions for the owner

1. Why not use Timma's salary reports and rent invoices? The answer could remove the split and invoices, so check for it before building either.
2. Is one percentage per employee enough, or does a split change by treatment or after material costs?
3. Do card and Timma fees come off before the split? Until answered, calculate the split before fees.
4. Can we have one past month of the owner's numbers to test against?

5. Are shares rounded once a month or every day? The two can differ by a cent, so check it against their past month.
6. When a closed month is corrected, do the original date's VAT rate and percentage apply?

## Open questions for the accountant

1. Does the 25.5% standard VAT rate apply to the salon's sales?
2. Does the VAT estimate deduct VAT on purchases, and does chair rent carry VAT?
3. Are costs entered with or without VAT when calculating profit?

## Open question for Hoang

1. Which EU host should it run on? Needed before anything goes online.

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
