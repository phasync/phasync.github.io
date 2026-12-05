---
title: "The phasync extension"
summary: "The phasync extension: what Swerve needs it for."
order: 8
status: draft
---

Swerve requires the phasync extension and installs it itself, as a prebuilt binary, the first time it runs; the extension makes plain `sleep()`, sockets, PDO, mysqli, curl and files wait cooperatively, so code written for PHP-FPM does not block a worker. phasync on its own, outside Swerve, works without it. See [Production](/get-started/deploy/) and [The phasync extension](/library/ext-phasync/).
