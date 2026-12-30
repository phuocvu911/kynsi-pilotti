# Runs the app on your own computer. The work is in scripts/local.sh.
.DEFAULT_GOAL := help
.PHONY: help dev owner demo stop

help:
	@echo 'make dev    start the database, the API and the web app (Ctrl+C stops the API and the web app)'
	@echo 'make owner  make the login, or set a new password (the email you give replaces the old one)'
	@echo 'make demo   add invented data to an empty database, never one that will hold real data'
	@echo 'make stop   stop the Docker database (its data is kept)'
	@echo
	@echo 'To use your own PostgreSQL instead of Docker, set DATABASE_URL.'

dev owner demo stop:
	@sh scripts/local.sh $@
