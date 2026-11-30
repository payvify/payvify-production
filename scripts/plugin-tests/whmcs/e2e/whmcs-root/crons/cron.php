<?php
// Fake WHMCS cron: runs the AfterCronJob hooks, as the end of a real cron run does.
require __DIR__ . '/../init.php';
harness_run_hook('AfterCronJob', []);
echo "cron done\n";
