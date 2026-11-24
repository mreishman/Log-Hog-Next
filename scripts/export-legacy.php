<?php
// Usage: php scripts/export-legacy.php /path/to/old/local/profiles/<name>/conf/config.php > profile.json
// Dumps the legacy `$config` array (settings + watchList) as JSON for import-legacy.ts.
$file = $argv[1] ?? null;
if (!$file || !is_file($file)) { fwrite(STDERR, "config.php path required\n"); exit(1); }
$config = array();
include $file;
echo json_encode(array("profile" => basename(dirname(dirname($file))), "config" => $config), JSON_PRETTY_PRINT);
