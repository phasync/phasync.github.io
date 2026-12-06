<?php
// php tools/reaper.php <list>: started by the build with a pipe on stdin that only the build holds,
// in a session of its own (setsid). When the build is gone, however it went (Ctrl+C, a kill, a
// crash), stdin reaches EOF and every process group listed in <list> is killed: the examples that
// were running, and the servers they started.
$list = $argv[1];
while (!\feof(\STDIN)) {
    \fread(\STDIN, 8192);
}
foreach (@\file($list, \FILE_IGNORE_NEW_LINES | \FILE_SKIP_EMPTY_LINES) ?: [] as $pgid) {
    @\posix_kill(-(int) $pgid, \SIGKILL);
}
@\unlink($list);
