<?php

/**
 * The site generator: `php build.php` writes the site to public/.
 *
 * content/**.md (front matter + markdown)   the pages
 * symbols.php + the installed packages       the reference: source docblocks and reflection (lib/Symbols.php)
 * templates/*.php                            plain PHP templates
 * theme/                                     copied as it is
 *
 * Anything inconsistent fails the build: a broken internal link, a see-also that does not
 * exist, two pages with one URL, two classes with one short name, a page about a symbol that
 * is not there.
 */

declare(strict_types=1);

chdir(__DIR__);
require __DIR__ . '/vendor/autoload.php';
require __DIR__ . '/lib/Symbols.php';
require __DIR__ . '/lib/Markdown.php';
require __DIR__ . '/lib/Model.php';
require __DIR__ . '/lib/Render.php';

final class BuildFailure extends RuntimeException
{
}

const STATUSES = ['placeholder', 'draft', 'stable'];
/** Swerve's docs/<name>.md, pulled in from the installed package: where each one goes, and its front matter. */
const SWERVE_DOCS = [
    'getting-started'        => ['get-started/install', ['project' => 'swerve', 'order' => 1]],
    'applications'           => ['get-started/run-your-app', ['project' => 'swerve', 'order' => 2]],
    'command-line'           => ['get-started/command-line', ['project' => 'swerve', 'order' => 3]],
    'production'             => ['get-started/deploy', ['project' => 'swerve', 'order' => 4]],
    'troubleshooting'        => ['get-started/troubleshooting', ['project' => 'swerve', 'order' => 5]],
    'bootstrap'              => ['guides/bootstrap', ['project' => 'swerve', 'topic' => 'request-handlers', 'role' => 'guide', 'order' => 1]],
    'requests-and-responses' => ['guides/requests-and-responses', ['project' => 'swerve', 'topic' => 'request-handlers', 'role' => 'guide', 'order' => 2]],
    'how-it-runs'            => ['guides/how-it-runs', ['project' => 'swerve', 'topic' => 'request-handlers', 'role' => 'concept', 'order' => 3]],
    'realtime'               => ['guides/realtime', ['project' => 'swerve', 'topic' => 'websockets-and-sse', 'role' => 'guide', 'order' => 1]],
    'websocket'              => ['guides/websocket', ['project' => 'swerve', 'topic' => 'websockets-and-sse', 'role' => 'guide', 'order' => 2]],
    'publish-subscribe'      => ['guides/publish-subscribe', ['project' => 'swerve', 'topic' => 'coordination-across-workers', 'role' => 'guide', 'order' => 1]],
    'embedding'              => ['guides/embedding', ['project' => 'swerve', 'topic' => 'embedding', 'role' => 'guide', 'order' => 1]],
];
/** The header: what a newcomer needs. Advanced is linked from the footer and the reference index. */
const NAV = ['/get-started/' => 'Get started', '/guides/' => 'Guides', '/learn/' => 'Learn', '/library/' => 'Library', '/reference/' => 'Reference'];

$siteUrl = \rtrim(\getenv('SITE_URL') ?: 'https://phasync.github.io', '/');

function e(?string $s): string
{
    return \htmlspecialchars((string) $s, \ENT_QUOTES);
}

function render(string $template, array $vars): string
{
    \extract($vars);
    \ob_start();
    require __DIR__ . "/templates/$template.php";

    return \ob_get_clean();
}

/** A code block for templates: the same markup as a fenced block in markdown. */
function code(string $code, string $lang = 'php', bool $run = false): string
{
    return Markdown::code(\trim($code, "\n"), $lang, $run);
}

/** Inline markdown, for a docblock's sentence: no wrapping paragraph. */
function inline(string $text): string
{
    $html = Markdown::html($text);

    return 1 === \substr_count($html, '<p>') ? \preg_replace('~^<p>(.*)</p>\s*$~s', '$1', $html) : $html;
}

/** A redirect page, for the aliases: GitHub Pages cannot redirect, so a directory with a meta refresh. */
function stub(string $title, string $from, string $to, string $siteUrl): string
{
    return '<!doctype html><html lang="en"><meta charset="utf-8"><title>' . e($title) . '</title>'
        . '<link rel="canonical" href="' . e($siteUrl . $to) . '"><meta http-equiv="refresh" content="0; url=' . e($to) . '">'
        . '<script>location.replace(' . \json_encode($to) . ')</script><a href="' . e($to) . '">' . e($title) . '</a>';
}

function main(string $siteUrl, array $argv): void
{
    $start   = \microtime(true);
    $lint    = \in_array('--lint', $argv, true);
    $json    = $lint && \in_array('--json', $argv, true);
    $json && \ob_start();
    $gaps    = 0;
    $strict  = \in_array('--strict', $argv, true);
    $symbols = new Symbols(require __DIR__ . '/symbols.php');
    $notices = []; // things the build did on its own, printed at the end

    // An unresolved @see is an error; with --lint it is listed with the other gaps instead
    $unresolved = \array_filter($symbols->problems, static fn ($p) => 'see' === $p[1]);
    if ($unresolved && !$lint) {
        throw new BuildFailure(\count($unresolved) . " @see tag(s) that name no symbol:\n  " . \implode("\n  ", \array_map(static fn ($p) => $p[3], $unresolved)) . "\n(php build.php --lint lists every docblock gap)");
    }

    // 1. The markdown files
    $pages = [];   // url => page
    $files = [];   // url => the file that made it, to name both when two want one URL
    $claim = static function (string $url, string $by) use (&$files): void {
        if (isset($files[$url])) {
            throw new BuildFailure("Duplicate URL $url: $by and {$files[$url]}");
        }
        $files[$url] = $by;
    };
    $parsed = [];
    $it     = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(__DIR__ . '/content', FilesystemIterator::SKIP_DOTS));
    foreach ($it as $file) {
        if ('md' !== $file->getExtension()) {
            continue;
        }
        $rel = \substr($file->getPathname(), \strlen(__DIR__ . '/content/'), -3);
        if (\preg_match('~^(?:phasync|swerve)/topics/~', $rel)) {
            continue; // a topic definition (lib/Model.php), not a page
        }
        $raw            = \file_get_contents($file->getPathname());
        [$front, $html] = Markdown::file($raw);
        $parsed[$rel]   = [$front, $html, $raw];
        if (!empty($front['symbol'])) { // a page about something that is not in the source of the packages
            $symbols->addTopic($front['symbol'], (string) ($front['description'] ?? throw new BuildFailure("content/$rel.md: a topic needs a description")));
        }
    }

    // Swerve's own docs: from SWERVE_DOCS (the Pages workflow checks out swerve's main branch, so a
    // fix to the docs need not wait for a release), else from the installed package
    $docsDir = \getenv('SWERVE_DOCS') ?: __DIR__ . '/vendor/phasync/swerve/docs';
    $version = \getenv('SWERVE_DOCS') ? 'main' : \Composer\InstalledVersions::getPrettyVersion('phasync/swerve');
    $page    = [];
    foreach (SWERVE_DOCS as $doc => [$rel]) {
        $page[$doc] = '/' . $rel . '/';
    }
    foreach (SWERVE_DOCS as $doc => [$rel, $extra]) {
        $md = (string) \file_get_contents("$docsDir/$doc.md");
        \preg_match('~^# (.+)\n~', $md, $h1) || throw new BuildFailure("swerve docs/$doc.md: no title");
        $md = \substr($md, \strlen($h1[0]));
        \preg_match('~^\s*([^\n#`|<-][^\n]*(?:\n[^\n]+)*)~', $md, $para);
        $lead = \trim(\preg_replace('~\s+~', ' ', \preg_replace('~\[([^\]]*)\]\([^)]*\)~', '$1', $para[1] ?? '')));
        $md   = \preg_replace_callback('~\]\((?![a-z]+:|#)([^)#\s]+)(#[^)\s]*)?\)~', static function ($m) use ($page, $version, $doc) {
            $name = \basename($m[1], '.md');
            if (\str_ends_with($m[1], '.md') && !\str_contains($m[1], '/') && isset($page[$name])) {
                return '](' . $page[$name] . ($m[2] ?? '') . ')';
            }
            return "](https://github.com/phasync/swerve/blob/$version/docs/{$m[1]}" . ($m[2] ?? '') . ')';
        }, $md);
        $front = ['title' => $h1[1], 'description' => \preg_replace('~(?<=[.:])\s.*$~', '', $lead) ?: $h1[1], 'status' => 'stable', ...$extra];
        [, $html] = Markdown::file($md);
        $parsed[$rel] = [$front, $html, $md];
    }

    foreach ($parsed as $rel => [$front, $html, $raw]) {
        $src      = "content/$rel.md";
        $segments = \explode('/', $rel);
        $leaf     = \array_pop($segments);
        $dir      = $segments;                // the directories above the file
        $url      = '/' . \implode('/', 'index' === $leaf ? $dir : [...$dir, $leaf]);
        $url      = '/' === $url ? '/' : $url . '/';
        $symbol   = null;
        $kind     = 'page';

        // content/reference/ is the legacy overlay: hand-written parts for a symbol that the docblock does not cover
        if ('reference' === ($dir[0] ?? null)) {
            if (1 === \count($dir) && 'index' === $leaf) {
                $kind = 'section';
            } elseif (2 === \count($dir) && 'index' === $leaf) {
                $symbol = $symbols->find($front['symbol'] ?? $dir[1]);
                $symbol ?? throw new BuildFailure("$src is about $dir[1], which is not a documented class");
            } elseif (2 === \count($dir)) {
                $symbol = $symbols->find("$dir[1]::$leaf");
                $symbol ?? throw new BuildFailure("$src is about $dir[1]::$leaf, which is not a public method of $dir[1]");
            } else {
                throw new BuildFailure("$src: the reference has only Class/ and Class/method pages");
            }
            if ($symbol) {
                if ('' === $symbol['desc'] && isset($front['description'])) {
                    $symbols->all[$symbol['full']]['desc']  = $front['description'];
                    $symbols->all[$symbol['full']]['plain'] = Symbols::plain($front['description']);
                    $symbol = $symbols->all[$symbol['full']];
                }
                $url  = $symbol['url'];
                $kind = $symbol['kind'];
            }
        } elseif ('index' === $leaf) {
            $kind = '/' === $url ? 'landing' : 'section';
        }

        $page = [
            'url' => $url, 'source' => $src, 'kind' => $kind, 'symbol' => $symbol, 'html' => $html, 'front' => $front, 'raw' => $raw,
            'status' => $front['status'] ?? 'draft', 'see_also' => $front['see_also'] ?? [],
            'order' => (int) ($front['order'] ?? 50), 'template' => $front['template'] ?? null,
            'title' => $symbol['name'] ?? ($front['title'] ?? throw new BuildFailure("$src: front matter needs a title")),
            'description' => $symbol ? ($symbol['plain'] ?: \ucfirst($symbol['kind']) . ' ' . $symbol['name'] . '.') : ($front['description'] ?? throw new BuildFailure("$src: front matter needs a description")),
        ];
        if (!\in_array($page['status'], STATUSES, true)) {
            throw new BuildFailure("$src: status must be one of " . \implode(', ', STATUSES) . ", not '{$page['status']}'");
        }
        $claim($url, $src);
        $pages[$url] = $page;
    }

    // 2. Every public symbol gets a page, from its docblock; a short name two symbols share gets a page that lists them
    foreach ($symbols->all as $symbol) {
        if (($pages[$symbol['url']]['symbol']['full'] ?? null) === $symbol['full']) {
            continue;
        }
        $claim($symbol['url'], 'the reflected ' . $symbol['full']);
        $pages[$symbol['url']] = [
            'url' => $symbol['url'], 'source' => null, 'kind' => $symbol['kind'], 'symbol' => $symbol, 'html' => '', 'front' => [], 'raw' => '',
            'status' => 'stable', 'see_also' => [], 'order' => 50, 'template' => null,
            'title' => $symbol['name'], 'description' => $symbol['plain'] ?: \ucfirst($symbol['kind']) . ' ' . $symbol['name'] . '.',
        ];
    }
    foreach ($symbols->short as $short => $fulls) {
        if (\count($fulls) > 1) {
            $claim("/$short/", "the page that tells the $short symbols apart");
            $list = '';
            foreach ($fulls as $full) {
                $s     = $symbols->all[$full];
                $list .= '<li><a href="' . $s['url'] . '"><code>' . e($full) . '</code></a> ' . inline($s['desc']) . "</li>\n";
            }
            $pages["/$short/"] = [
                'url' => "/$short/", 'source' => null, 'kind' => 'page', 'symbol' => null, 'front' => [], 'raw' => '', 'status' => 'stable', 'see_also' => [], 'order' => 50, 'template' => null,
                'html' => "<ul class=\"index\">\n$list</ul>\n", 'title' => $short, 'description' => "Several symbols are called $short.",
            ];
        }
    }
    \uasort($pages, static fn ($a, $b) => [$a['order'], $a['title']] <=> [$b['order'], $b['title']]);

    // 3. A hand-written page and a docblock that both give examples, or See also: the docblock wins
    foreach ($pages as &$page) {
        $s = $page['symbol'];
        if (null === $s || !$page['source'] || 'topic' === $s['kind']) {
            continue;
        }
        $dup = [];
        if (($s['examples'] || \str_contains($s['rest'], '```php')) && \str_contains($page['html'], 'id="examples"')) {
            $dup[]        = 'examples (the page body is ignored)';
            $page['html'] = '';
        }
        if ($s['see'] && $page['see_also']) {
            $dup[]            = 'See also (see_also is ignored)';
            $page['see_also'] = [];
        }
        if ($dup) {
            $notices[] = "duplicate source: {$page['source']} and the docblock of {$s['full']} both give " . \implode(' and ', $dup) . '; the docblock wins';
        }
    }
    unset($page);

    // 4. See-also targets (the docblock's @see first), and [[Symbol]] links in the text
    foreach ($pages as &$page) {
        $page['see'] = $page['symbol']['see'] ?? [];
        foreach ($page['see_also'] as $name) {
            $target = \str_starts_with($name, '/') ? ($pages[$name] ?? null) : $symbols->find($name);
            if (null === $target) {
                throw new BuildFailure(($page['source'] ?? $page['url']) . ": see_also '$name' is neither a documented symbol nor a page");
            }
            $page['see'][] = \str_starts_with($name, '/') ? ['name' => $target['title'], 'url' => $name, 'desc' => $target['description'], 'code' => false] : ['name' => $target['name'], 'url' => $target['url'], 'desc' => $target['desc'], 'code' => true];
        }
        $page['html'] = \preg_replace_callback('~(<pre.*?</pre>)|\[\[([\w\\\\]+(?:::\w+)?)\]\]~s', static function ($m) use ($symbols, $page) {
            if (!isset($m[2])) {
                return $m[1];
            }
            $target = $symbols->find($m[2]) ?? throw new BuildFailure(($page['source'] ?? $page['url']) . ": [[{$m[2]}]] is not a documented symbol");

            return '<a href="' . $target['url'] . '"><code>' . e($target['name']) . '</code></a>';
        }, $page['html']);
    }
    unset($page);

    // 4b. The model: topics, Manual, Index, breadcrumbs, See also, examples with output (MODEL.md)
    $model = new Model($symbols, $pages, !\in_array('--skip-examples', $argv, true));
    \is_dir(__DIR__ . '/build') || \mkdir(__DIR__ . '/build');
    \file_put_contents(__DIR__ . '/build/model.json', \json_encode($model->data, \JSON_PRETTY_PRINT | \JSON_UNESCAPED_SLASHES | \JSON_UNESCAPED_UNICODE | \JSON_INVALID_UTF8_SUBSTITUTE));

    // 5. Render (lib/Render.php, templates/layout.php)
    $out = __DIR__ . '/public';
    \is_dir($out) && \exec('rm -rf ' . \escapeshellarg($out));
    \mkdir($out, 0777, true);
    $render = new Render($symbols, $pages, $model->data, $out, $siteUrl);
    $render->build();
    \printf("Pages written: %s\n", \json_encode($render->counts));
    // 6. Every internal link and #anchor resolves (tools/linkcheck.php)
    \exec(\escapeshellarg(\PHP_BINARY) . ' ' . \escapeshellarg(__DIR__ . '/tools/linkcheck.php') . ' ' . \escapeshellarg($out), $report, $broken);
    echo \implode("\n", $report), "\n";
    if ($broken) {
        throw new BuildFailure('broken links in public/ (above)');
    }
    $placeholders = $withoutExamples = 0;
    $files = [];

    \printf("Built %d pages (%d reference symbols) in %.1f s -> public/\n", \count($render->written), \count($symbols->all), \microtime(true) - $start);
    \printf("  placeholder pages:                    %d\n", $placeholders);
    \printf("  reference pages without examples:     %d\n", $withoutExamples);
    foreach ($notices as $notice) {
        \printf("  note: %s\n", $notice);
    }

    // The lint: every problem, per package. `no example` is advisory (hundreds): counted, never fails.
    $problems = [...$symbols->problems, ...$model->problems];
    $packages = [...\array_unique(\array_column($symbols->all, 'package')), 'site'];
    $advisory = ['example', 'see-plain'];
    $kinds    = ['summary' => 'without summary', 'example' => 'without example', 'param' => '@param mismatch', 'see' => '@see unresolved', 'see-plain' => '@see shown as plain text', 'example-file' => '@example file missing',
        'unmapped' => 'unmapped (no topic)', 'untagged' => 'untagged (topic from topics-map.php only)', 'topic-unknown' => 'unknown @topic', 'example-run' => 'example failed',
        'map' => 'topics-map.php', 'topic-file' => 'topic file', 'page-topic' => 'page topic'];
    $wrong = \count(\array_filter($problems, static fn ($p) => !\in_array($p[1], $advisory, true)));
    foreach ($packages as $package) {
        $count = ['class' => 0, 'method' => 0, 'function' => 0];
        foreach ($symbols->all as $s) {
            if (($s['package'] ?? null) === $package) {
                $count['method' === $s['kind'] ? 'method' : ('function' === $s['kind'] ? 'function' : 'class')]++;
            }
        }
        $by = [];
        foreach ($problems as $p) {
            if ($p[0] === $package) {
                $by[$p[1]][] = $p;
            }
        }
        $gaps += \array_sum(\array_map('count', \array_diff_key($by, ['example' => 1])));
        if ($json) {
            continue;
        }
        \printf("  %s: %d classes, %d methods, %d functions; %s\n", $package, $count['class'], $count['method'], $count['function'],
            \implode(', ', \array_map(static fn ($k) => $kinds[$k] . ' ' . \count($by[$k]), \array_keys($by))) ?: 'no problems');
        if ($lint) {
            foreach ($by as $kind => $list) {
                if ('example' === $kind) {
                    continue; // hundreds of them: the count above, and the symbols below
                }
                \printf("\n%s, %s (%d):\n", $package, $kinds[$kind] ?? $kind, \count($list));
                foreach ($list as $p) {
                    \printf("  %s\n", $p[3]);
                }
            }
            if ($by['example'] ?? []) {
                \printf("\n%s, no example (%d), classes and functions only:\n  %s\n", $package, \count($by['example']),
                    \implode(' ', \array_map(static fn ($p) => $p[2], \array_filter($by['example'], static fn ($p) => 'method' !== $symbols->all[$p[2]]['kind']))));
            }
        }
    }
    $stats = $model->stats();
    if ($lint && !$json) {
        if ($model->info) {
            \printf("\nINFO, one-way @see (%d; advisory, not a failure):\n", \count($model->info));
            foreach ($model->info as $line) {
                echo "  INFO $line\n";
            }
        }
        \printf("\nSummary: %d symbols (%d need a topic: %d @topic in source, %d via topics-map.php, %d unmapped); examples %d run, %d passed, %d failed; %d See also entries; %d problem(s)\n",
            \count($symbols->all), $stats['responsible'], $stats['source'], $stats['map'], $stats['none'], $stats['examples'], $stats['passed'], $stats['failed'], $stats['seeAlso'], $wrong);
    }
    if ($json) {
        \ob_end_clean();
        echo \json_encode(['summary' => $stats + ['symbols' => \count($symbols->all), 'problems' => $wrong], 'problems' => \array_map(static fn ($p) => ['package' => $p[0], 'kind' => $p[1], 'symbol' => $p[2], 'message' => $p[3], 'advisory' => \in_array($p[1], $advisory, true)], $problems)], \JSON_PRETTY_PRINT | \JSON_UNESCAPED_SLASHES), "\n";
    }
    if ($lint && $wrong) {
        exit(1);
    }
    if (\in_array('--todo', $argv, true)) {
        $files = new RegexIterator(new RecursiveIteratorIterator(new RecursiveDirectoryIterator(__DIR__, FilesystemIterator::SKIP_DOTS)), '~/(content|templates)/.*\.(md|php)$~');
        foreach ($files as $file) {
            foreach (\file($file->getPathname()) as $n => $line) {
                if (\str_contains($line, 'TODO')) {
                    \printf("TODO %s:%d\n", \substr($file->getPathname(), \strlen(__DIR__) + 1), $n + 1);
                }
            }
        }
    }
    if ($strict && $gaps) {
        \fwrite(\STDERR, "--strict: $gaps docblock gap(s)\n");
        exit(1);
    }
}

try {
    main($siteUrl, $argv);
} catch (BuildFailure $e) {
    \fwrite(\STDERR, "BUILD FAILED: " . $e->getMessage() . "\n");
    exit(1);
}
