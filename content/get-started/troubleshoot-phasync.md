---
title: "Troubleshooting phasync"
description: "What the common errors mean: the extension, its version, coroutines and blocking calls."
status: stable
project: phasync
order: 2
---

## The extension

**`pie install phasync/ext-phasync` builds from source, or fails with "The zip extension and unzip/7z
commands are both missing".** The 2.1.0 binaries are `.zip` files, which PIE opens only with `unzip` or
ext-zip; the official Docker images have neither, and PIE 1.6 then builds from source instead. Install
`unzip` first (`apt-get install -y unzip`). PIE's warning that build tools are missing does not matter
when it uses a prebuilt binary.

**PIE says "Could not authenticate against github.com".** PIE looks binaries up through GitHub's API,
which allows 60 requests an hour per IP address without a token; an office, CI or cloud address shares
that limit. Give it a token (any GitHub token, no scopes needed): `composer config -g
github-oauth.github.com <token>`, or `COMPOSER_AUTH='{"github-oauth":{"github.com":"<token>"}}'`.

**`phasync\ext\ensure_loaded()`: "no phasync binary found for this platform".** Release packages of
`phasync/phasync` carry the binaries under `ext/`; a development checkout (`dev-main`) has none. Install
the extension with PIE, or point `PHASYNC_EXT_SO` at a binary.

**A `RuntimeException` naming two versions.** The loaded extension's major.minor version is not
phasync's: an extension installed with PIE is updated apart from phasync, which Composer updates. Run
`pie install phasync/ext-phasync` again (or `vendor/bin/pie install` in a Swerve project), or update
phasync, as the message says.

**`ensure_loaded()` on PHP-FPM or Apache.** It restarts only a CLI process; under a web server the
extension has to be in `php.ini`: install it with PIE.

## Coroutines

**`Can't create a coroutine outside of a coroutine`.** `phasync::go()` was called outside an event loop.
Wrap the code in `phasync::run(function () { ... })`.

**Everything runs one after another.** Without the extension, a blocking call (PDO, `file_get_contents()`,
`sleep()`) blocks the whole process, coroutines included. Load the extension, or use what asks phasync
first: `phasync::sleep()`, `CurlAwaiter::await()`, `phasync::readable()` and `phasync::writable()`.

**`run()` throws an exception from a coroutine you never awaited.** That is by design: `run()` returns
only once every coroutine it started has ended, and a failure nobody awaited surfaces there (several as a
`phasync\AggregateException`). Await the coroutine and handle its exception where it belongs.

## Reporting a bug

Open an issue at [github.com/phasync/phasync](https://github.com/phasync/phasync/issues) with the PHP
version (`php -v`), `php --ri phasync`, and the smallest script that shows it.
