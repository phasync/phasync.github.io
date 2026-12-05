---
title: "Request handlers"
summary: "What swerve.php does with each request."
order: 1
status: draft
---

A worker runs `swerve.php`, which takes requests with [[Swerve::accept]]: every request as it comes, one at a time with the application kept loaded, or one per run, starting over clean as under PHP-FPM. The handler is a script, a closure, or a PSR-7 closure; [[Swerve::upgrade]] takes a connection off a request for Server-Sent Events, a WebSocket or the raw [[ClientRequest]]. See [Running an existing application](/get-started/run-your-app/) and [Requests and responses](/guides/requests-and-responses/).
