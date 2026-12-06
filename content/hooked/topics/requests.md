---
title: "Requests, sessions and timeouts"
summary: "Request-scoped state for code that serves requests in coroutines: sapi(), sessions, and time limits."
order: 2
status: stable
---

Code written for one request per process expects its own superglobals, session and time limit. These pages show what hooked gives such code when many requests share one process.
