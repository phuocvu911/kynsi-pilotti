# Tasks

Each task is one branch, one PR and one review. Divide the next job when this one is done.

## Project setup

- [x] `docs`: project overview files
- [x] `chore(api)`: Go server, linter, formatter and CI in `.github/workflows/api.yml`
- [x] `chore(web)`: Vite+ React app, linter, formatter and CI in `.github/workflows/web.yml`

The API and web tasks share no files, so they can be written at the same time.

## Login and daily sales entry

- [x] `feat(auth)`: the API logs the owner in and out, and refuses everyone else. The owner account is created from the command line; there is no sign-up page. This changed later, see [Registration](#registration)
- [x] `feat(auth)`: phone-sized login screen
- [x] `test(auth)`: a browser run that logs in, reloads and logs out
- [x] `feat(auth)`: the API replaces the session with a 15-minute JWT and a one-time refresh token
- [x] `feat(auth)`: the app refreshes the login by itself, one tab at a time
- [x] `feat(workers)`: the API adds and lists workers, each an employee or a chair renter
- [x] `feat(workers)`: phone-sized screen for adding and listing workers, added to the browser run
- [x] `feat(sales)`: the API saves, corrects and lists one total per employee per day
- [x] `feat(sales)`: phone-sized screen for entering a day's sales, added to the browser run

## Split percentages, days 1 and 2

The database and money tasks go to Hoang for review, about one or two a day.

- [x] `feat(splits)`: the API keeps each employee's percentage with a start date
- [x] `feat(splits)`: the owner sets an employee's percentage on the workers screen
- [x] `feat(splits)`: the API keeps VAT rates with start dates and calculates each employee's share for a month
- [x] `feat(splits)`: phone-sized screen for the monthly split
- [x] `feat(vat)`: the owner changes the VAT rate from a date in the app

## Closed months, day 3

- [x] `feat(splits)`: the API closes a month and refuses changes to it
- [x] `feat(splits)`: the owner closes a month on the split screen, and closed days are read-only
- [x] `feat(splits)`: the API keeps corrections to a closed month, paid in the next one
- [x] `feat(splits)`: the owner enters a correction

## Rent invoices, day 4

- [x] `feat(invoices)`: the API keeps the salon's and each renter's details
- [x] `feat(invoices)`: the API makes a numbered invoice for a renter and month as a Finnish PDF, and cancels one with a credit note
- [x] `feat(invoices)`: phone-sized screens for the details and the invoices

## VAT, day 5

- [x] `feat(vat)`: the API estimates the VAT of a month
- [x] `feat(vat)`: a phone-sized screen with the estimate, where the owner can also change the VAT rate

## Costs and profit, day 6

- [x] `feat(costs)`: the API keeps what the salon spends
- [x] `feat(profit)`: the API estimates the profit of a month, with the employer costs as a setting
- [x] `feat(profit)`: phone-sized screens for costs and profit

## Inventory, day 7

- [x] `feat(inventory)`: the API keeps the inventory and says what is low
- [x] `feat(inventory)`: phone-sized screen for the inventory

## Trying it out

- [x] `feat(api)`: a command that fills an empty database with demo data

## Desktop layout

- [x] `feat(web)`: from 1024 px wide, a sidebar lists every screen and cards sit side by side

## Workers who leave

- [x] `feat(workers)`: the API renames a worker, removes one from the app while keeping everything about them, and gives their record
- [x] `feat(workers)`: the owner renames and removes workers on the workers screen
- [x] `feat(workers)`: the archive screen, by the year of each last day

## Registration

- [x] `feat(auth)`: the API registers the owner with their own email, only while there is no owner
- [x] `feat(auth)`: phone-sized screen for creating the login, added to the browser run

## A fixed VAT rate

On 30 December Hoang decided that the VAT rate is not a setting, because the salon is in Finland.

- [x] `feat(vat)`: the VAT rate is always 25.5%, and is no longer a setting

## Receipt scans

- [x] `feat(costs)`: the API reads a photo of a receipt with a vision model
- [x] `feat(costs)`: the owner scans a receipt on the add cost form, added to the browser run

## Themes and landing page

- [x] `feat(theme)`: the owner chooses between the Pinky and Aesthetic themes
- [x] `feat(landing)`: the front page of the app before logging in
- [x] `feat(theme)`: the theme is chosen from a menu of the names

## Putting it online, waiting for Hoang

On 29 December Hoang decided to test locally first and deploy later. Divide this job once Hoang has chosen the EU host. It must include a limit on login attempts, which depends on how that host passes on the visitor's address. The proxy in front of the API must keep the original `Host`, or logging in fails in older browsers. Before the app is reachable by others, the owner's login must be made, or registration must be protected, because whoever registers first becomes the owner. The same applies to running it on your own computer: the API also answers other computers on the network, so until the login is made, anyone there could register first. Emails are not verified until there is a mail server.

## Actions behind three dots

- [x] `feat(web)`: the actions on a cost and on a worker are in a menu behind three dots
- [x] `feat(web)`: the owner's profile, with Log out behind three dots

## Change in a pop-up window

- [x] `feat(web)`: Change on a cost, a worker's name and an inventory item opens its form in a pop-up window
- [x] `feat(web)`: changing a percentage and the rent details opens a pop-up window

## Quicker, clearer feedback

- [x] `feat(web)`: a saved cost and a changed name are confirmed in a pop-up for 1 second
- [x] `fix(inventory)`: plus and minus change the number without a "Saving…" line, which shows only when a save is slow
- [x] `feat(web)`: removals and inventory changes are confirmed in the same pop-up

## Low stock, phase 1: stock

The decisions are in [the plan](plan.md#low-stock-and-restock-bundles). Each later phase is divided when the one before it is reviewed: alerts, recipes, bundles and orders, notifications.

- [x] `docs`: the decisions, terms and test seams
- [x] `feat(inventory)`: the API changes what is on hand only through stock movements
- [x] `feat(inventory)`: the API keeps suppliers and each item's order details
- [x] `feat(inventory)`: an item is low at or below its alert point
- [x] `feat(inventory)`: the owner recounts items on the inventory screen
  - It must also treat a 404 on saving an item as removed elsewhere and take the item off the list, instead of showing "Not saved" or "Could not confirm".
  - Plus on an item below zero must not save a count of 0 that nobody counted.
- [x] `feat(inventory)`: a screen for suppliers
- [x] `feat(inventory)`: order details for each item
  - The API's `warnAt` is the reorder point. Rename it in the API's JSON and the web app together.
- [ ] `feat(inventory)`: the low-stock list
- [x] `feat(inventory)`: the API suggests what to order from each supplier
- [ ] `feat(inventory)`: the low-stock list shows the suggested orders
