<?php
// php tools/linkcheck.php [public]: every internal href/src must resolve to a file in the output,
// and its #anchor (also a same-page "#anchor") to an id or name on that page. build.php runs it
// last: a broken link fails the build.
$out = \rtrim($argv[1] ?? __DIR__ . '/../public', '/');
$elsewhere = ['/', '/docs/', '/pricing/']; // managed outside this build
$bad = []; $n = 0; $ids = [];
$anchors = static function (string $file) use (&$ids): array {
    if (!isset($ids[$file])) {
        \preg_match_all('~\b(?:id|name)="([^"]*)"~', (string) \file_get_contents($file), $m);
        $ids[$file] = \array_flip(\array_map(static fn ($id) => \html_entity_decode($id), $m[1]));
    }

    return $ids[$file];
};
foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($out, FilesystemIterator::SKIP_DOTS)) as $f) {
    if ('html' !== $f->getExtension()) { continue; }
    $html = \file_get_contents($f->getPathname()); $page = \substr($f->getPathname(), \strlen($out));
    \preg_match_all('~\b(?:href|src)="([^"]*)"~', $html, $m);
    foreach (\array_unique($m[1]) as $l) {
        if ('' === $l || '#' === $l || \preg_match('~^(?:https?:|mailto:|data:|javascript:)~', $l)) { continue; }
        $n++;
        $l     = \html_entity_decode($l);
        $hash  = \strpos($l, '#');
        $frag  = false === $hash ? null : \rawurldecode(\substr($l, $hash + 1));
        $path  = \rawurldecode(\preg_replace('~[?#].*$~', '', $l));
        if ('' === $path) { // "#anchor" on this page
            $target = $f->getPathname();
        } else {
            if (\in_array($path, $elsewhere, true) || \str_starts_with($path, '/legal/')) { continue; }
            if (!\str_starts_with($path, '/')) { $bad[] = "$page: relative '$l'"; continue; }
            $target = \str_ends_with($path, '/') ? "$out{$path}index.html" : (\is_file($out . $path) ? $out . $path : "$out$path/index.html");
            if (!\is_file($target)) { $bad[$l][] = $page; continue; }
        }
        if (null !== $frag && '' !== $frag && \str_ends_with($target, '.html') && !isset($anchors($target)[$frag])) { $bad[$l][] = $page; }
    }
}
echo "$n links checked, ", \count($bad), " broken\n";
foreach ($bad as $l => $pages) { echo "  $l  (", \is_array($pages) ? \count($pages) . ' pages, e.g. ' . $pages[0] : $pages, ")\n"; }
exit($bad ? 1 : 0);
