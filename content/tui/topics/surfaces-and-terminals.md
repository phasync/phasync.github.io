---
title: "Surfaces and terminals"
summary: "The model underneath: a surface is a terminal in memory, hosting other surfaces, shown on a real terminal."
order: 3
status: stable
---

Every window is a terminal emulator without a screen. A surface hosts other surfaces, anything that writes bytes into one is its producer (a shell in a pty, a component, a PHP coroutine's output), and the real terminal is a device attached to the root.
