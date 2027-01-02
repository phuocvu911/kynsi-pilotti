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
| 3, Thu 31 Dec | Split checked against the sample month; months can be closed |
| 4, Fri 1 Jan | Rent invoices as PDF |
| 5, Sat 2 Jan | Monthly VAT estimate |
| 6, Sun 3 Jan | Costs and profit |
| 7, Mon 4 Jan | Inventory |
| 8, Tue 5 Jan | Fixes from a full run through with demo data |

Cut features rather than move the date: inventory first, then costs and profit. The check against a real month is never cut, but it doesn't hold up the build.

Work that waits for a review is set aside, and the next task that doesn't depend on it starts. Tasks that share no files run at the same time.

## Assumptions

On 2026-12-28 Hoang decided not to wait for the owner or the accountant: make up the numbers, and look up the rules. So nothing here holds up the build, and the owner can enter the real numbers in the app at any time. The one exception, decided by Hoang on 2026-12-30, is the VAT rate on sales and chair rent: it is fixed, and only a migration changes it.

| Subject | We build with | Based on |
| --- | --- | --- |
| Split | One percentage per employee, from a start date. Samples use 40% to 60% | Made up |
| Card and Timma fees | The split is calculated before fees | Made up |
| Rounding | Shares are rounded once a month. Profit adds up the rounded amounts it shows, and the employer costs are calculated from the rounded pay, because that is what is paid | Made up |
| Correcting a closed month | The original date's VAT rate and percentage apply | Made up |
| VAT on sales | 25.5% since 1 September 2024, fixed and not a setting, decided by Hoang 2026-12-30. The tax office's page names hairdressing, not nails | [Tax office: rates of VAT](https://vero.fi/en/businesses-and-corporations/taxes-and-charges/vat/rates-of-vat/) |
| VAT on purchases | Not deducted in the VAT estimate | Made up |
| Rent invoice | Issue date, running number, names and addresses of both, the salon's VAT number, what the rent is for and its period, amount without VAT, VAT rate, VAT and total. An invoice without VAT must say that it is exempt | [Tax office: VAT invoice requirements](https://www.vero.fi/en/detailed-guidance/guidance/48090/vat-invoice-requirements/) |
| Invoice language | Finnish. The tax office accepts any language | Same page |
| Due date and bank account | Shown on the invoice, 14 days | Made up |
| VAT on chair rent | 25.5%, fixed and not a setting, decided by Hoang 2026-12-30. The owner can turn VAT off for each renter | Uncertain, see below |
| Chair rent | Samples use 500 € and 650 € a month without VAT | Made up |
| Employer costs on top of pay | 20%. The rate on the first day of a month counts for that month's pay | See below |
| Costs | The owner types any cost, with a name of their own. It is entered as on the receipt, with VAT and its rate. Profit uses the amount without VAT. Closing a month does not lock them, because receipts often arrive late | Made up |
| Receipt scan | The photo goes to Featherless AI, which reads it. The app keeps no photo | Hoang chose the service and model on 2026-12-30. Featherless says it [does not store what is sent through its API](https://featherless.ai/docs/privacy-and-logging). We found nothing that says whether it processes in the EU, so settle that before real use |

**VAT on chair rent.** The tax office's [VAT guide](https://www.vero.fi/syventavat-vero-ohjeet/ohje-hakusivu/335806/arvonlisäverovelvollisen-opas/) says that renting out property is generally exempt, and we found nothing there about renting a chair. Job ads from some salons quote chair rent plus VAT. The accountant has to decide this before a real invoice is sent.

**Employer costs.** The [2027 contributions](https://www.veronmaksajat.fi/neuvot/yritysverotus/henkilosto/tyonantajavelvoitteet-ja-ilmoittaminen/tyonantajamaksut-2027-2021/) are pension 24.4% on average, of which the employee pays 7.3, then health insurance 1.87%, unemployment 0.26%, group life about 0.06% and accident insurance 0.05 to 5%. That is about 19.3% plus accident insurance. Holiday pay is not included.

## Sample data

Sample workers, sales, percentages, rents and costs are for tests and demos. They have invented names, stay out of the migrations, and are loaded by a command of their own into a separate database. Real use starts with an empty one.

The sample month's expected results are worked out separately from the code that is tested.

## Before real use

The sample month shows that the sums are right, not that they match how this owner pays people.

1. Check one of the owner's real past months to the cent, outside the repository, before anyone is paid from the app. Settle the split, fees, rounding and correction assumptions with the owner at the same time.
2. Ask why the owner doesn't use Timma's salary reports and rent invoices.
3. Enter the salon's business details, bank account and each renter's real rent before a real invoice is sent.
4. Have the accountant confirm the VAT on nail services, chair rent and purchases, and the employer costs.
5. Before a real receipt is scanned, find out whether Featherless AI processes the photo in the EU, because everything is hosted there. A receipt can show personal data.

## Going online

On 29 December Hoang decided to test the app locally first and to deploy it later. So it is not online on day 5, and the EU host is chosen when Hoang wants to deploy.

The app is not deployed and the owner does not use it yet. So day 8 is fixes from a full run through with demo data, and deployment comes later.

## Rules

- **Profit**: sales without VAT plus chair rent, minus employee pay with employer costs, supplies when bought, and other costs the owner types in. It is an estimate, not bookkeeping.
- **VAT**: a monthly estimate only.
- **Rent invoices**: one PDF per chair renter per month. They are in Finnish.
- **Proof**: the split must match one past month of the owner's numbers to the cent before it is used for real pay.

## Low stock and restock bundles

Hoang approved this on 2027-01-01. It is not part of version 1, and the day 8 fixes go first if the two compete. The owner approves every order, and places it with the supplier outside the app.

A used up item is low when its position is at or below its alert point. `GLOSSARY.md` has the terms.

On 2027-01-02 Hoang brought a simple version of suggested orders forward from the later phases, which are left out for now: orders, bookings and the gel system filter. So nothing is on order, booked use is 0, days left are unknown, gel systems are shown but not filtered, and there are no optional top-ups. An ordered item therefore stays suggested until its delivery is counted in.

| Subject | We build with |
| --- | --- |
| Bookings | The owner types how many of each service are booked on a day, then marks the day done. Nothing comes from Timma, and no customer data is stored |
| Daily use | What services used in the last 28 days, divided by 28. Without any, it is unknown |
| Days left | On hand divided by daily use. A bundle lists the fewest first and the unknown last |
| Resolving an alert | On hand must be above the alert point, and at least the alert point plus 20% of it, rounded up |
| Emails | One digest a day after 07:00 in Helsinki, grouped by supplier, and one at once when an item runs out before delivery. Nothing is sent when there is nothing to report |
| Runs out before delivery | On hand is less than the booked use during the lead time, or the days left are fewer than the lead time |
| Received, but still too low to resolve | The alert opens again |
| Late order | It still counts in the position. Its alert opens again and asks the owner to receive or cancel the order |
| Prices | Pack prices and the free-shipping limit include VAT. Receiving an order adds no cost, because the owner enters the shop's receipt as a cost |
| Removing an item | It is hidden, and its movements are kept |

## Not in version 1

- Bookings with customers, a customer page and Stripe
- Automatic import from Timma
- Tax filing and payroll
- Employee logins, or more than one salon
