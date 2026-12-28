# Tasks

Each task is one branch, one PR and one review. Divide the next job when this one is done.

## Project setup

- [ ] `docs`: project overview files
- [ ] `chore(api)`: Go server, linter, formatter and CI
- [ ] `chore(web)`: Vite+ React app, linter, formatter and CI

The API and web tasks share no files, so they can be written at the same time.

## Login and daily sales entry

- [ ] `feat(auth)`: the API logs the owner in and out, and refuses everyone else. The owner account is created from the command line; there is no sign-up page
- [ ] `feat(auth)`: phone-sized login screen
- [ ] `feat(workers)`: the API adds and lists workers, each an employee or a chair renter
- [ ] `feat(workers)`: phone-sized screen for adding and listing workers
- [ ] `feat(sales)`: the API saves, corrects and lists one total per employee per day
- [ ] `feat(sales)`: phone-sized screen for entering a day's sales
- [ ] `test`: one browser run from login to saved sales

Putting it online is a separate job, because the EU host is not chosen yet.
