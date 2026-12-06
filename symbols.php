<?php

/**
 * The packages whose source is documented. Every public, non-@internal class, interface, trait,
 * enum and function under their autoload paths gets a reference page (lib/Symbols.php), and every
 * public method a page under it. Mark a symbol @internal in its docblock to leave it out.
 */
return [
    'phasync/phasync',
    'phasync/swerve',
    'phasync/http-client',
    // sections of their own (Symbols::SECTIONS): their short names do not compete with the ones above
    'phasync/tui',
    'phasync/hooked',
];
