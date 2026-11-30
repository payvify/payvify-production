<?php
/**
 * A very small test runner: test('name', fn) registers a test, run() executes
 * them in order and prints one line each, then a summary. Exit code 1 on failure.
 */

declare(strict_types=1);

final class TestRun
{
    /** @var array<int, array{0: string, 1: callable}> */
    public static $tests = [];

    /** @var int */
    public static $assertions = 0;

    public static function run(): int
    {
        $passed = 0;
        $failed = [];
        foreach (self::$tests as [$name, $fn]) {
            $before = self::$assertions;
            try {
                $fn();
                ++$passed;
                echo '  ok   ' . $name . ' (' . (self::$assertions - $before) . ")\n";
            } catch (\Throwable $e) {
                $failed[] = $name;
                echo '  FAIL ' . $name . "\n       " . get_class($e) . ': ' . $e->getMessage()
                    . "\n       at " . $e->getFile() . ':' . $e->getLine() . "\n";
            }
        }
        echo "\n" . count(self::$tests) . ' tests, ' . $passed . ' passed, ' . count($failed) . ' failed, '
            . self::$assertions . " assertions (PHP " . PHP_VERSION . ")\n";

        return $failed ? 1 : 0;
    }
}

function test(string $name, callable $fn): void
{
    TestRun::$tests[] = [$name, $fn];
}

/**
 * @param mixed $condition
 */
function ok($condition, string $message): void
{
    ++TestRun::$assertions;
    if (!$condition) {
        throw new \RuntimeException('Assertion failed: ' . $message);
    }
}

/**
 * @param mixed $expected
 * @param mixed $actual
 */
function eq($expected, $actual, string $message): void
{
    ++TestRun::$assertions;
    if ($expected !== $actual) {
        throw new \RuntimeException($message . "\n       expected: " . var_export($expected, true) . "\n       actual:   " . var_export($actual, true));
    }
}

function has(string $haystack, string $needle, string $message): void
{
    ++TestRun::$assertions;
    if (strpos($haystack, $needle) === false) {
        throw new \RuntimeException($message . "\n       missing: " . $needle . "\n       in:      " . $haystack);
    }
}

function lacks(string $haystack, string $needle, string $message): void
{
    ++TestRun::$assertions;
    if (strpos($haystack, $needle) !== false) {
        throw new \RuntimeException($message . "\n       unexpected: " . $needle . "\n       in:         " . $haystack);
    }
}

/**
 * @return \Throwable the exception $fn threw
 */
function throws(callable $fn, string $class, string $message): \Throwable
{
    ++TestRun::$assertions;
    try {
        $fn();
    } catch (\Throwable $e) {
        if (!$e instanceof $class) {
            throw new \RuntimeException($message . ': expected ' . $class . ', got ' . get_class($e) . ' (' . $e->getMessage() . ')');
        }

        return $e;
    }
    throw new \RuntimeException($message . ': nothing was thrown');
}
