# API

Go server for kynsi-pilotti. Run every command from `api/`.

## Database

```sh
docker compose -f ../compose.yaml up -d --wait
```

This starts PostgreSQL 18 on `127.0.0.1:5432` with the databases `kynsi` and `kynsi_test`. The credentials are for local development only.

`kynsi_test` is created only when the data volume is new. If it is missing:

```sh
docker compose -f ../compose.yaml exec postgres createdb -U kynsi kynsi_test
```

Without Docker, use your own PostgreSQL. Make the databases with `createdb kynsi` and `createdb kynsi_test`, and change the user, password and port in `DATABASE_URL` and `TEST_DATABASE_URL` below to your server's.

## Run

```sh
export DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi?sslmode=disable'
JWT_SECRET=for-local-development-only-not-for-servers ALLOW_HTTP_COOKIES=true go run ./cmd/server
```

The server keeps the terminal busy until you stop it with Ctrl+C. To check that it answers, run this in a second terminal:

```sh
curl http://localhost:8080/healthz
```

The web app runs in that second terminal too, see [Run it locally](../README.md#run-it-locally).

The owner creates the login in the web app the first time, see [Login](#login). To make it from the terminal instead:

```sh
go run ./cmd/set-owner -email YOUR-EMAIL   # asks for a password of 12 to 72 bytes
```

If there is a login already, give its own email, because the one you give replaces it.

`set-owner` and `server` both bring the database schema up to date first.

To try the app with invented data, run `go run ./cmd/sample-data` on an empty database. It adds workers, sales for two full months and the current one up to yesterday, some costs, some inventory with two invented suppliers, and some rent invoices. It also closes the oldest of those months, which can't be opened again, and adds one correction to it, so there is a closed month to look at. It refuses a database on another computer. It makes no login, so create one in the app, or with `set-owner` before or after. **Never use it on a database that will hold the salon's real data.**

- `JWT_SECRET` signs the logins and must be at least 32 characters long. On a server, use a random one from `openssl rand -base64 32` and keep it secret: anyone who has it can log in as the owner. Changing it refuses every access token at once.
- `PORT` changes the port from 8080.
- `ALLOW_HTTP_COOKIES=true` lets login work without HTTPS. Use it only for local development.
- `FEATHERLESS_API_KEY` is the key of a [Featherless AI](https://featherless.ai) account, for [receipt scans](#receipt-scans). Without it the server starts, and scans answer 503.
- `FEATHERLESS_URL` changes where Featherless AI's API is from `https://api.featherless.ai/v1`. The key and the photos are sent there.
- `set-owner` also replaces a forgotten password. Give the login's own email, because the one you give replaces it. It ends every login, as described below.

## Login

| Request | Answer |
| --- | --- |
| `GET /api/registration` | 200 with `{"open"}`, `true` while there is no owner |
| `POST /api/register` with `{"email", "password"}` | 204 and two cookies, 400 if the email or password is invalid, or 409 if there is an owner already |
| `POST /api/login` with `{"email", "password"}` | 204 and two cookies, or 401 |
| `POST /api/refresh` | 204 and two new cookies, or 401 when the owner has to log in again |
| `POST /api/logout` | 204 |
| `GET /api/me` | 200 with `{"email"}`, or 401 |

Registering makes the owner's login and logs them in at once. It works only while there is no owner, so there is only ever one, and whoever registers first is it. The password is 12 to 72 bytes. The spaces around the email are dropped and capital letters don't count. No email is sent, so nothing shows that the address is right or belongs to the person. `set-owner` makes the login too, or replaces it, email and password both.

The two cookies are hidden from JavaScript:

- **`access_token`** is a JWT that lasts 15 minutes. Private paths check only this, without the database.
- **`refresh_token`** is a UUID that lasts 30 days and works once. Each refresh marks it as used and gives out the next one, with 30 new days. The database keeps only its hash.

A used refresh token that comes back may be stolen, so it ends that login: whoever holds the newest one has to log in again too. Logins on other devices go on.

An access token cannot be taken back. After a logout, a new password or a stolen refresh token, a copy of it still works until its 15 minutes are over.

Two refreshes at once with the same token look like theft. A client must send them one at a time.

Every other path under `/api/` answers 401 without a valid access token. Add new routes to the private mux in `internal/httpapi/httpapi.go`.

## Workers

| Request | Answer |
| --- | --- |
| `GET /api/workers` | 200 with `{"workers": [{"id", "name", "kind", "lastDay"}]}` in alphabetical order |
| `POST /api/workers` with `{"name", "kind"}` | 201 with the worker, 400 if the name or kind is invalid, or 409 if the name is taken |
| `PUT /api/workers/{id}` with `{"name"}` | 200 with the worker, 400 if the name is invalid, 404 if there is no such worker, or 409 if the name is taken |
| `PUT /api/workers/{id}/last-day` with `{"lastDay"}` | 204, also if already removed with that day, 400 if the day is invalid or after today, 404 if there is no such worker, or 409 with `latestSale` if they sold something later, with `invoicedMonth` if rent is invoiced for a later month, or with `lastDay` if they were removed with another day |
| `GET /api/workers/{id}/record` | 200 with everything kept about the worker, or 404 if there is no such worker |

Renaming follows the rules for a new name. It does not change invoices already made: they carry the renter's billing name, copied when they were made.

`kind` is `employee` or `chair_renter`. Two names that differ only in capital letters count as the same.

### Removed workers

Saving a `lastDay`, the worker's last day at the salon, removes them from the app, but **deletes nothing**: everything about them is kept for at least 6 years, and nothing purges it. No figure changes. It can't be undone or changed through the API.

A removed worker stays in `GET /api/workers`, with `lastDay`, because past months still show their name. The field is left out for the others. They can't be renamed, and their name is free for someone else.

What can still be done for them, so that no month is left unable to close: sales up to `lastDay` can be saved and corrected, a percentage can start on a day up to it, a renter's details can be saved, and rent can be invoiced for months up to its month. Deleting a percentage or a correction of theirs answers 409. Anything else answers 404, as for a worker who never existed.

The last day can't be before a day they sold something or had a correction for, where a total of nothing doesn't count, or before the month of their latest invoice that is not credited. Invoices for months after the current one don't count.

### A worker's record

`GET /api/workers/{id}/record` is what the archive shows, such as to a tax inspector: `{"worker", "sales", "months", "splits", "corrections", "renter", "invoices"}`. `sales` are the daily totals, `months` the shares as `GET /api/shares` calculates them, each with `month` and `closed`, and `corrections` also say their `paidMonth`. `renter` is `null` without details, and `invoices` includes the credit notes. A new table that refers to `workers` belongs in it too, and a test fails until it is there.

## Daily sales

| Request | Answer |
| --- | --- |
| `GET /api/sales/2026-12-28` | 200 with `{"sales": [{"workerId", "amountCents"}]}`, only for employees with a saved total, or 400 if the day is invalid |
| `PUT /api/sales/2026-12-28/{workerId}` with `{"amountCents"}` | 204, 400 if the day or amount is invalid, or 404 if there is no such employee |

Amounts include VAT, up to €100,000. Saving again replaces the total. A chair renter has no sales here, so answers 404.

## Split percentages

| Request | Answer |
| --- | --- |
| `GET /api/splits` | 200 with `{"splits": [{"workerId", "from", "basisPoints"}]}` |
| `PUT /api/splits/2027-01-01/{workerId}` with `{"basisPoints"}` | 204, 400 if the day or percentage is invalid, or 404 if there is no such employee |
| `DELETE /api/splits/2027-01-01/{workerId}` | 204, 400 if the day is invalid, or 404 if no percentage of that employee starts then, or 409 if they have been removed |

A percentage applies to sales without VAT, from its day until the employee's next one. It is written in basis points, hundredths of a percent: 5000 is 50%. Saving again for the same day replaces it.

## Shares

| Request | Answer |
| --- | --- |
| `GET /api/shares/2027-01` | 200 with `{"shares": [{"workerId", "salesCents", "correctionCents", "salesWithoutVatCents", "shareCents", "missing"}]}`, or 400 if the month is invalid |

The VAT rate on the salon's sales and on chair rent is always 25.5%, from 1 September 2024. It is not a setting, and no request reads or changes it. If the law changes it, a new migration adds a row to `vat_rates` with the day it starts, so earlier days keep their rate. The rate written on the VAT screen (`web/src/Vat.tsx`) must change with that migration.

Each day's sales use the VAT rate and percentage of that day. The fractions are added up exactly, and each result is rounded once, half a cent up. Only employees with sales or corrections in the month are listed. `salesWithoutVatCents` and `shareCents` include the corrections.

When a day with sales has no percentage or VAT rate, the share is `null` and `missing` says which: `{"what": "percentage" or "vatRate", "day"}`.

## VAT estimate

| Request | Answer |
| --- | --- |
| `GET /api/vat/2027-01` | 200 with `{"salesCents", "salesVatCents", "rentCents", "rentVatCents", "noRateOn"}`, or 400 if the month is invalid |

This is the VAT the salon owes for the month, before it deducts the VAT on what it bought. `salesCents` includes VAT, and `rentCents` doesn't. Chair renters' own sales are not in it.

- Sales use the VAT rate of their day. The fractions are added up exactly and rounded once. A correction counts in the month it is paid in.
- Rent counts once it is invoiced, in the month it is for. A credit note takes its invoice off.
- If a day with sales has no VAT rate, `salesVatCents` is `null` and `noRateOn` is the first such day.

## Closed months

| Request | Answer |
| --- | --- |
| `GET /api/closed-months` | 200 with `{"closedThrough"}`, the newest closed month such as `"2027-01"`, or `null` |
| `PUT /api/closed-months/2027-01` with `{"shares": [{"workerId", "shareCents"}]}` | 204, also if it is closed already, 400 if a value is invalid, or 409 if it can't be closed |

Closing a month also closes every month before it. `shares` are the ones that the owner saw. If anyone's share is different by now, the month stays open and the answer is 409. A month can't be closed before it is over in Finland, while one of its shares misses a number, or while an earlier month with sales is open. In the last case `closeFirst` names that month. A month can't be opened again.

Sales and percentages that start or fall in a closed month can't be saved or deleted, and answer 409. The database refuses them itself, with triggers, and also a VAT rate that a migration would start in a closed month.

## Corrections

| Request | Answer |
| --- | --- |
| `GET /api/corrections/2027-02` | 200 with `{"corrections": [{"id", "workerId", "day", "amountCents"}]}`, those paid in that month, or 400 if the month is invalid |
| `PUT /api/corrections/{id}` with `{"workerId", "day", "amountCents"}` | 204, 400 if a value is invalid, 404 if there is no such employee, or 409 if it can't be corrected |
| `DELETE /api/corrections/{id}` | 204, 404 if there is none, or 409 if its employee has been removed, if it is in a closed month or if the other corrections would take back more than was sold |

A correction adds `amountCents`, including VAT, to an employee's sales on a day in a closed month. A negative amount takes sales back, but never more than was sold that day. The VAT rate and percentage of that day apply, and the share is paid in the month after the newest closed one.

The id is a UUID that the app makes. Sending the same correction again answers 204 and changes nothing, so nothing is paid twice after a lost answer. A saved correction can only be deleted, not replaced.

## Details for rent invoices

| Request | Answer |
| --- | --- |
| `GET /api/business` | 200 with `{"business": {"name", "businessId", "street", "postalCode", "city", "iban"}}`, or `null` until the owner enters them |
| `PUT /api/business` with the same fields | 204, or 400 with `{"error", "field"}` if one is invalid |
| `GET /api/renters` | 200 with `{"renters": [{"workerId", "details"}]}`, every chair renter with `null` details until the owner enters them |
| `PUT /api/renters/{workerId}` with `{"name", "businessId", "street", "postalCode", "city", "rentCents", "chargesVat"}` | 204, 400 with `{"error", "field"}` if one is invalid, or 404 if there is no such chair renter |

`rentCents` is the rent for one month without VAT, and `chargesVat` says whether VAT is added to it. A renter's `businessId` can be empty. Names and addresses can only use Latin letters, because the invoice's font has no others. The check digits of business IDs and of the bank account are checked, but not whether they exist.

## Rent invoices

| Request | Answer |
| --- | --- |
| `GET /api/invoices` | 200 with `{"invoices": [...]}`, the newest first |
| `POST /api/invoices` with `{"workerId", "month"}` | 201 with the new invoice, 200 with the earlier one if the month is billed already, 400 if a value is invalid, 404 if there is no such chair renter, or 409 if it can't be made |
| `POST /api/invoices/{number}/credit` | 201 with a credit note, 200 if there is one already, 404 if there is no such invoice, or 409 if it is a credit note itself |
| `GET /api/invoices/{number}/pdf` | 200 with the PDF in Finnish, or 404 |

An invoice is `{"number", "workerId", "month", "issuedOn", "dueOn", "totalCents", "credits", "creditedBy"}`. On a credit note, `credits` is the invoice it cancels, `totalCents` is negative and `dueOn` is null.

An invoice bills one month's rent with the details, rent and VAT setting at the moment it is made, and the VAT rate on the last day of that month. It is due in 14 days. Rent can be billed one month ahead. If the salon's or the renter's details are missing, the 409 has `"missing": "business"` or `"missing": "renter"`.

Numbers start at 1001 and count up without gaps. An invoice can't be changed or deleted. A wrong one is cancelled with a credit note, and then the month can be billed again.

## Costs

| Request | Answer |
| --- | --- |
| `GET /api/costs/2027-01` | 200 with `{"costs": [{"id", "day", "name", "amountCents", "vatBasisPoints"}]}`, ordered by day, then name, or 400 if the month is invalid |
| `PUT /api/costs/{id}` with `{"day", "name", "amountCents", "vatBasisPoints"}` | 204, 400 if a value is invalid or missing, or 404 if the id is not a UUID |
| `DELETE /api/costs/{id}` | 204, or 404 if there is none |

A cost is something the salon paid for, such as gel, premises rent or a phone bill. `day` is the day on the receipt, `amountCents` includes VAT, up to €100,000, and `vatBasisPoints` is the receipt's VAT rate: 2550 is 25.5%. The name is 1 to 100 characters, without the spaces around it.

The id is a UUID that the app makes. Saving again with the same id replaces the cost, so the owner can correct it, and a repeat after a lost answer adds nothing twice.

Closing a month does not lock its costs: closing is about the pay, and receipts often arrive late. Costs don't change the VAT estimate, which doesn't take off the VAT on purchases.

## Receipt scans

| Request | Answer |
| --- | --- |
| `POST /api/receipt-scans` with the photo as the body | 200 with `{"name", "day", "amountCents", "vatBasisPoints"}`, 400 if the body did not arrive or is not a JPEG, PNG or WebP, 413 if it is over 4 MB, 422 if nothing could be read, 502 if Featherless AI could not be asked or its reply was cut off or unusable, or 503 if no key is configured |

The photo is sent to the model `meta-models/Muse-Glimmer-1.5-30B` on Featherless AI, and what it reads comes back, to fill in a cost. **Nothing is stored**: the owner checks the values and saves the cost with `PUT /api/costs/{id}`. The model can misread.

All four keys are always there. A value that was not read, or that a cost could not have, is `null`: so is a day after today in Finland or before 2000, and the VAT rate of a receipt with several rates. Without a name, a day and an amount, the answer is 422.

The photo has 30 seconds to arrive, and then Featherless AI is given 45 seconds, so a slow scan takes over a minute. For this request only, these replace the server's usual time limits. The log says why a call to it failed, but nothing about the receipt.

## Suppliers

| Request | Answer |
| --- | --- |
| `GET /api/suppliers` | 200 with `{"suppliers": [{"id", "name", "leadTimeDays", "freeShippingCents", "shippingFeeCents", "termsCheckedOn"}]}`, by name |
| `PUT /api/suppliers/{id}` with `{"name", "leadTimeDays", "freeShippingCents", "shippingFeeCents", "termsCheckedOn"}` | 204, 400 if a value is invalid or missing, 404 if the id is not a UUID, or 409 if the name is taken |
| `DELETE /api/suppliers/{id}` | 204, 404 if there is none, or 409 if an item is ordered from it |

A supplier is a shop the salon orders from. The name is 1 to 100 characters, without the spaces around it, and two names that differ only in capital letters count as the same. `leadTimeDays` is the days from placing an order to getting it, 0 to 365. `shippingFeeCents` is 0 to 10,000,000. `freeShippingCents` is the order from which shipping is free, 1 to 10,000,000, or `null` (or left out) if it never is. Both include VAT. `termsCheckedOn` is the day the owner checked these terms, from 2000-01-01 to today in Finland. The id is a UUID that the app makes, and a `PUT` stores the supplier or replaces the one with that id.

## Inventory

| Request | Answer |
| --- | --- |
| `GET /api/inventory` | 200 with `{"items": [{"id", "name", "kind", "unit", "count", "reorderPoint", "alertPoint", "low", "orderDetails"}]}`, the low ones first, then by name |
| `PUT /api/inventory/{id}` with `{"name", "kind", "unit", "count", "reorderPoint"}` | 200 with `{"alertPoint"}`, 400 if a value is invalid or missing, 404 if the id is not a UUID or the item is removed, or 409 if the name is taken |
| `PUT /api/inventory/{id}/movements/{key}` with `{"reason": "stocktake", "counted": 12}` or `{"reason": "waste", "quantity": 2}` | 204 when applied, now or before, 400 if a value is invalid, 404 if there is no such item or the id or key is no UUID, or 409 if the key was used for another movement |
| `PUT /api/inventory/{id}/order-details` with `{"supplierId", "safetyStock", "canOrderPoint", "targetLevel", "packSize", "packPriceCents", "gelSystem", "flammable"}` | 204, 400 if a value is invalid or missing, there is no such supplier or the item lasts, or 404 if there is no such item or the id is no UUID |
| `DELETE /api/inventory/{id}/order-details` | 204, also if there were none, or 404 if there is no such item or the id is no UUID |
| `DELETE /api/inventory/{id}` | 204, or 404 if there is none |

`kind` is `usedUp` for what runs out, such as gel and paper, and `lasts` for what is only counted, such as scissors. `unit` is `ml`, `pieces` or `bottles`. It may be left out: a new item is then counted in pieces, and an old one keeps its unit. `count` is what is on hand. A `PUT` takes a whole number from 0 to 100,000, but answers may be below zero. `reorderPoint` is the item's reorder point, 0 to 100,000, which what is used up must have, and what lasts must not (`null` or left out). `alertPoint` is the larger of `reorderPoint`, and booked use plus the safety stock of the order details, or `null` for what lasts. Booked use is 0 until there are bookings. `low` is true when a used-up item's position, what is on hand plus what is on order, is at or below `alertPoint`. Nothing is on order until there are orders. Both are worked out when asked for, and a `PUT` of the item answers the `alertPoint` it has after it, so a sent one is ignored. The name is 1 to 100 characters, without the spaces around it. Two names that differ only in capital letters count as the same.

The id is a UUID that the app makes. A `PUT` stores the whole item, or replaces the one with that id. The app sends the new count, not "one less", so a repeat after a lost answer changes nothing.

What is on hand changes only through stock movements, which are never changed or deleted. A new item's count, and a `PUT` with another count than what is on hand, are stored as a stocktake. A movement's key is a UUID that the app makes, and one key is applied once, so sending a movement again changes nothing. A stocktake takes `counted` (0 to 100,000), and waste takes `quantity` (1 to 100,000). Waste may take the count below zero, down to -1,000,000.

`orderDetails` is what ordering a used up item needs, or `null` for one without a supplier. A `PUT` of them replaces them all. `safetyStock` (what should be left when a delivery arrives), `canOrderPoint` and `targetLevel` (what an order should fill the item up to) are 0 to 100,000. `packSize` is 1 to 100,000 in the item's unit, and `packPriceCents`, with VAT, 0 to 10,000,000. `gelSystem` is 1 to 50 characters, or `null` (or left out) if the item fits every one. A `PUT` of the item leaves them alone, but changing it to `lasts`, or removing it, clears them. Clearing sets the safety stock to 0 and `flammable` to false. Saving or clearing them makes no stock movement.

A removed item is hidden and its name is free for another, but its movements are kept. No earlier prices are kept, and the inventory is not linked to the costs.

## Suggested orders

| Request | Answer |
| --- | --- |
| `GET /api/suggested-orders` | 200 with `{"suggestedOrders": [{"supplierId", "supplierName", "leadTimeDays", "neededNow", "worthAdding", "itemsCents", "shippingCents", "toFreeShippingCents", "totalCents"}]}`, by supplier name |

There is one suggested order for each supplier with something low. Nothing is stored, and the owner places the order outside the app. `neededNow` are the low items, and `worthAdding` those that are not low but whose position is at or below the larger of `canOrderPoint` and `alertPoint`. Both are by item name, and each line is `{"itemId", "name", "unit", "count", "packs", "packSize", "costCents", "gelSystem", "flammable"}`, where `count` is what is on hand.

`packs` fills the item up to `targetLevel`, or to one over `alertPoint` if that is more. An item that needs none is left out. So are used up items without order details, items that last, and removed items.

`itemsCents` is the lines' `costCents` added up. `shippingCents` is 0 when `itemsCents` is at least the supplier's `freeShippingCents`, and its `shippingFeeCents` otherwise. `toFreeShippingCents` is how much more makes shipping free, or `null` if it is free already or never is. `totalCents` is `itemsCents + shippingCents`.

Nothing is on order and booked use is 0 until there are orders and bookings, so an ordered item stays suggested until its delivery is counted in.

## Employer costs

| Request | Answer |
| --- | --- |
| `GET /api/employer-cost-rates` | 200 with `{"employerCostRates": [{"from", "basisPoints"}]}` in the order they start |
| `PUT /api/employer-cost-rates/2027-01-01` with `{"basisPoints"}` | 204, or 400 if the day or rate is invalid |
| `DELETE /api/employer-cost-rates/2027-01-01` | 204, 400 if the day is invalid, or 404 if no rate starts then |

This is what the salon pays on top of the employees' shares, such as pension and insurances, as a percentage of them: 2000 is 20%, which applies from 2000-01-01 until the owner changes it. The rate on the first day of a month counts for that whole month's pay. A closed month does not lock the rates, because they change only the profit estimate, not the pay.

## Profit

| Request | Answer |
| --- | --- |
| `GET /api/profit/2027-01` | 200 with `{"salesCents", "rentCents", "payCents", "employerCostsCents", "costsCents", "profitCents", "missing"}`, or 400 if the month is invalid |

This is an estimate of what a month leaves the salon, not bookkeeping.

- `salesCents` is the sales without VAT, with the corrections paid in the month: `salesCents - salesVatCents` of the VAT estimate. `rentCents` is the invoiced rent without VAT.
- `payCents` is the sum of the employees' shares, each rounded as it is paid. It can be negative after corrections.
- `employerCostsCents` is `payCents` times the employer cost rate, rounded once.
- `costsCents` is the month's costs without VAT, each at its own rate. The fractions are added up exactly and rounded once.
- `profitCents` is `salesCents + rentCents - payCents - employerCostsCents - costsCents`, the sum of the amounts shown, so the owner can add them up. It can be negative.

When a number is missing, `missing` is `{"what": "vatRate", "percentage" or "employerCostRate", "day"}`, and otherwise `null`. The amounts that need it, and `profitCents`, are `null`; the others are still given. `day` is the first day with sales but without the number, or the first day of the month for the employer cost rate. If several are missing, the first of these three is named.

## Schema

Add a numbered file to `internal/db/migrations/`. Never edit one that has been merged.

## Test

```sh
TEST_DATABASE_URL='postgres://kynsi:kynsi-local-only@localhost:5432/kynsi_test?sslmode=disable' go test -race ./...
```

## Lint and format

```sh
go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0 run ./...  # also fails on unformatted files
go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0 fmt        # rewrite files with gofumpt
```
