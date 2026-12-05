---
title: "Context switching"
summary: "What belongs to one request and what belongs to the worker."
order: 6
status: draft
---

What `swerve.php` does before it takes requests with [[Swerve::accept]] runs once per worker: configuration, connections, coroutines that live as long as the worker. Each request then runs as under PHP-FPM, with its own superglobals, session, headers and output, while objects built at startup are shared by every request that worker serves. See [swerve.php is your application's bootstrap](/guides/bootstrap/) and [How swerve runs your application](/guides/how-it-runs/).
