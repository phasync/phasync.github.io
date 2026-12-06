---
title: "Install phasync and run a first program"
description: "composer require phasync/phasync, a first program with run() and go(), and the optional extension."
status: stable
project: phasync
order: 1
---

## Install

```bash
composer require phasync/phasync
```

PHP 8.3 to 8.6. That is all the library needs: it runs without the phasync extension and behaves the same.
(PHP 8.2 works too, without the extension.) It runs under PHP-FPM, Apache's mod_php, the CLI and
long-running servers; nothing else to install, no server to run.

## A first program

Two downloads at once, with the curl extension (`ext-curl`; Debian and Ubuntu: `apt install php8.3-curl`,
for your PHP version; the official Docker images have it):

```php
<?php
require __DIR__ . '/vendor/autoload.php';

use phasync\Services\CurlAwaiter;

function fetch(string $url): string
{
    $ch = curl_init($url);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);

    // Inside a coroutine this waits without blocking the others; outside, it just runs
    return CurlAwaiter::await($ch);
}

$pages = phasync::run(function () {
    $a = phasync::go(fn () => fetch('https://www.php.net/'));
    $b = phasync::go(fn () => fetch('https://getcomposer.org/'));

    return [phasync::await($a), phasync::await($b)];
});

echo strlen($pages[0]), ' and ', strlen($pages[1]), " bytes\n";
```

- `phasync::run($fn)` runs `$fn` as a coroutine and returns its result once it and every coroutine it
  started have finished.
- `phasync::go($fn)` starts a coroutine and returns it at once; `phasync::await($coroutine)` waits for its
  result, or throws its exception.
- `phasync::sleep($seconds)` pauses only the current coroutine.

## The extension (optional)

With the phasync extension loaded, code you did not write (PDO, mysqli, curl, `file_get_contents()`,
`sleep()`, DNS lookups) waits cooperatively inside coroutines too, and waiting uses epoll. Without it,
only code that asks phasync (`CurlAwaiter`, `phasync::readable()`) waits cooperatively.

| Where the code runs | How the extension gets loaded |
|---|---|
| A CLI script in your project | `vendor/bin/phasync script.php` instead of `php script.php`: it loads the binary that ships in phasync's package. Or call `phasync\ext\ensure_loaded();` first thing in the script: it restarts the script with the extension, through `pcntl_exec()` or FFI. Without either, as on the official Docker images, phasync 2.1.0 throws there (the next release runs the script as a child process instead): use `vendor/bin/phasync` meanwhile. |
| PHP-FPM, Apache mod_php, or every CLI run | `pie install phasync/ext-phasync` ([PIE](https://github.com/php/pie)) installs a prebuilt binary and enables it in `php.ini`. |
| [Swerve](/swerve/) | Nothing to do: Swerve installs it into the project on its first start. |

PIE itself is one file, `pie.phar` (it needs PHP, and git and unzip on the official Docker images):

```bash
curl -fsSL -o /usr/local/bin/pie https://github.com/php/pie/releases/latest/download/pie.phar
chmod +x /usr/local/bin/pie
pie install phasync/ext-phasync
```

`php --ri phasync` (or `vendor/bin/phasync --ri phasync`) prints its version when it is loaded; in code,
`extension_loaded('phasync')`. The extension's major.minor version must be phasync's (phasync 2.1.x needs
extension 2.1.x). More in [The phasync extension](/library/ext-phasync/).

## Next

- [Use phasync in a library](/library/use-phasync-in-a-library/): concurrent code that runs anywhere PHP runs.
- [Troubleshooting](/get-started/troubleshoot-phasync/): when something does not work.
- [Swerve](/swerve/): a whole application on phasync, with connections that stay open.
