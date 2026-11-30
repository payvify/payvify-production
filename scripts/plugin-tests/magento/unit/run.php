<?php
/**
 * php run.php   (with PAYVIFY_MODULE_DIR pointing at app/code/Payvify/Payment)
 *
 * Runs every unit test of the Payvify Magento module; exit code 1 on failure.
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/harness.php';
require __DIR__ . '/test-pure.php';
require __DIR__ . '/test-flow.php';
require __DIR__ . '/test-files.php';

exit(TestRun::run());
