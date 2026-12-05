---
title: "Production"
summary: "Sizing, reloads, logging and shutdown."
order: 10
status: draft
---

`--workers` sizes the worker processes, `--grace` how long a stop waits for requests in flight; `SIGHUP` reloads every worker on the current code. See [Production](/get-started/deploy/) for the extensions, sizing, systemd, Docker, nginx in front, and logs, and [Command line](/get-started/command-line/) for every option.
