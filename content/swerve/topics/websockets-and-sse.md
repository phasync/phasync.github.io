---
title: "WebSockets and SSE"
summary: "Push to the browser with Server-Sent Events or WebSockets."
order: 3
status: draft
---

A request upgraded with [[Swerve::upgrade]] keeps a [[WebSocket]] or a [[ServerSentEvents]] stream open; [[Swerve::publish]] and [[Swerve::subscribe]] carry messages between workers to it. See [Realtime](/guides/realtime/) and [WebSockets and Server-Sent Events](/guides/websocket/).
