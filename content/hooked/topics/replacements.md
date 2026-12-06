---
title: "The replacements"
summary: "The blocking functions hooked replaces, and where a replacement differs from PHP's own."
order: 1
status: stable
---

Each replacement lives in the namespace `phasync\hooked` with the signature of the native function it replaces, and waits cooperatively inside a phasync coroutine.
