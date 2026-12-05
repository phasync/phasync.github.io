---
title: "Coordination across workers"
summary: "Publish and subscribe: requests that coordinate across worker processes."
order: 4
status: draft
---

A Swerve server runs several worker processes, and a request in one worker sometimes needs to reach a request in another. [[Swerve::publish]] sends a message to a named channel; [[Swerve::subscribe]] receives the messages on that channel in every worker ([[Subscription]]). See [Publish and subscribe](/guides/publish-subscribe/) for what it promises and its limits.
