<?php
// Small stand-ins for the parts of WHMCS the Payvify module uses: the gateway
// callback functions, logs, localAPI('GetInvoice'), hooks, and Capsule (an
// in-memory table store with the query-builder calls the module makes).
//
// The store lives in memory; set PAYVIFY_HARNESS_DB to a file path to keep it
// in a JSON file instead, so several PHP processes (the e2e web server and the
// cron script) share one "database".

namespace PayvifyTest {

    /** Thrown where WHMCS would stop the script (checkCbInvoiceID, checkCbTransID). */
    final class HarnessExit extends \RuntimeException
    {
    }

    final class Db
    {
        /** @var array<string, array{rows: array<int, array>, auto: int, unique: string[]}> */
        public static $tables = [];

        /** @var string|null */
        public static $file = null;

        /** @var resource|null */
        private static $lock = null;

        public static function init(): void
        {
            $file = getenv('PAYVIFY_HARNESS_DB');
            self::$file = $file ? $file : null;
            if (self::$file !== null && !is_file(self::$file)) {
                file_put_contents(self::$file, json_encode([]));
            }
        }

        /** Runs $fn with the tables loaded (and saved again when $write). */
        public static function with(bool $write, callable $fn)
        {
            if (self::$file === null) {
                return $fn();
            }
            $lock = fopen(self::$file . '.lock', 'c');
            flock($lock, $write ? LOCK_EX : LOCK_SH);
            try {
                $raw = (string) file_get_contents(self::$file);
                $data = json_decode($raw, true);
                self::$tables = is_array($data) ? $data : [];
                $result = $fn();
                if ($write) {
                    file_put_contents(self::$file, json_encode(self::$tables), LOCK_EX);
                }

                return $result;
            } finally {
                flock($lock, LOCK_UN);
                fclose($lock);
            }
        }

        public static function reset(array $seed = []): void
        {
            self::with(true, function () use ($seed) {
                self::$tables = [];
                foreach ($seed as $table => $rows) {
                    self::ensure($table);
                    foreach ($rows as $row) {
                        self::insertRow($table, $row);
                    }
                }
            });
        }

        public static function ensure(string $table): void
        {
            if (!isset(self::$tables[$table])) {
                self::$tables[$table] = ['rows' => [], 'auto' => 0, 'unique' => [], 'columns' => []];
            }
        }

        public static function insertRow(string $table, array $row): int
        {
            self::ensure($table);
            // Like MySQL: a column the insert leaves out is NULL.
            foreach (self::$tables[$table]['columns'] ?? [] as $column) {
                if (!array_key_exists($column, $row)) {
                    $row[$column] = null;
                }
            }
            foreach (self::$tables[$table]['unique'] as $column) {
                foreach (self::$tables[$table]['rows'] as $existing) {
                    if (array_key_exists($column, $row) && ($existing[$column] ?? null) === $row[$column]) {
                        throw new \RuntimeException("SQLSTATE[23000]: Integrity constraint violation: duplicate entry for {$table}.{$column}");
                    }
                }
            }
            if (!isset($row['id'])) {
                $row['id'] = ++self::$tables[$table]['auto'];
            } else {
                self::$tables[$table]['auto'] = max(self::$tables[$table]['auto'], (int) $row['id']);
            }
            self::$tables[$table]['rows'][(int) $row['id']] = $row;

            return (int) $row['id'];
        }

        /** All rows of a table, for assertions. */
        public static function rows(string $table): array
        {
            return self::with(false, function () use ($table) {
                return isset(self::$tables[$table]) ? array_values(self::$tables[$table]['rows']) : [];
            });
        }
    }

    final class Collection implements \IteratorAggregate, \Countable
    {
        /** @var array */
        private $items;

        public function __construct(array $items)
        {
            $this->items = $items;
        }

        public function getIterator(): \ArrayIterator
        {
            return new \ArrayIterator($this->items);
        }

        public function count(): int
        {
            return count($this->items);
        }

        public function all(): array
        {
            return $this->items;
        }
    }

    final class Query
    {
        /** @var string */
        private $table;
        /** @var array */
        private $wheres = [];
        /** @var array */
        private $orders = [];
        /** @var int|null */
        private $limit = null;

        /** @var string[] every query made, as "table:operation" */
        public static $log = [];

        public function __construct(string $table)
        {
            $this->table = $table;
        }

        public function where($column, $operator = null, $value = null): self
        {
            if ($column instanceof \Closure) {
                throw new \LogicException('nested where() is not supported by the harness');
            }
            if (func_num_args() === 2) {
                $value = $operator;
                $operator = '=';
            }
            $this->wheres[] = [(string) $column, strtolower((string) $operator), $value];

            return $this;
        }

        public function whereIn($column, array $values): self
        {
            $this->wheres[] = [(string) $column, 'in', array_values($values)];

            return $this;
        }

        public function orderBy($column, $direction = 'asc'): self
        {
            $this->orders[] = [(string) $column, strtolower((string) $direction) === 'desc' ? 'desc' : 'asc'];

            return $this;
        }

        public function limit($limit): self
        {
            $this->limit = (int) $limit;

            return $this;
        }

        public function first()
        {
            $rows = $this->select();

            return $rows ? (object) $rows[0] : null;
        }

        public function get(): Collection
        {
            return new Collection(array_map(static function (array $row) {
                return (object) $row;
            }, $this->select()));
        }

        public function value($column)
        {
            $row = $this->first();

            return $row !== null && property_exists($row, $column) ? $row->{$column} : null;
        }

        public function count(): int
        {
            return count($this->select());
        }

        public function sum($column)
        {
            $total = 0.0;
            foreach ($this->select() as $row) {
                $total += (float) ($row[$column] ?? 0);
            }

            return $total;
        }

        public function insert(array $row): bool
        {
            $this->insertGetId($row);

            return true;
        }

        public function insertGetId(array $row): int
        {
            self::$log[] = $this->table . ':insert';
            $table = $this->table;

            return Db::with(true, static function () use ($table, $row) {
                return Db::insertRow($table, $row);
            });
        }

        public function update(array $changes): int
        {
            self::$log[] = $this->table . ':update';

            return Db::with(true, function () use ($changes) {
                $count = 0;
                foreach ($this->matching() as $id) {
                    $before = Db::$tables[$this->table]['rows'][$id];
                    $after = array_merge($before, $changes);
                    if ($after != $before) {
                        Db::$tables[$this->table]['rows'][$id] = $after;
                        $count++;
                    }
                }

                return $count;
            });
        }

        public function delete(): int
        {
            return Db::with(true, function () {
                $ids = $this->matching();
                foreach ($ids as $id) {
                    unset(Db::$tables[$this->table]['rows'][$id]);
                }

                return count($ids);
            });
        }

        private function select(): array
        {
            self::$log[] = $this->table . ':select';

            return Db::with(false, function () {
                $rows = [];
                foreach ($this->matching() as $id) {
                    $rows[] = Db::$tables[$this->table]['rows'][$id];
                }
                $orders = $this->orders;
                usort($rows, static function (array $a, array $b) use ($orders) {
                    foreach ($orders as [$column, $direction]) {
                        $x = $a[$column] ?? null;
                        $y = $b[$column] ?? null;
                        if ($x === $y) {
                            continue;
                        }
                        // MySQL: NULL sorts first ascending, last descending.
                        if ($x === null) {
                            return $direction === 'asc' ? -1 : 1;
                        }
                        if ($y === null) {
                            return $direction === 'asc' ? 1 : -1;
                        }
                        $cmp = Query::compare($x, $y);
                        if ($cmp !== 0) {
                            return $direction === 'asc' ? $cmp : -$cmp;
                        }
                    }

                    return 0;
                });
                if ($this->limit !== null) {
                    $rows = array_slice($rows, 0, $this->limit);
                }

                return $rows;
            });
        }

        /** @return int[] ids of matching rows */
        private function matching(): array
        {
            if (!isset(Db::$tables[$this->table])) {
                return [];
            }
            $ids = [];
            foreach (Db::$tables[$this->table]['rows'] as $id => $row) {
                $ok = true;
                foreach ($this->wheres as [$column, $operator, $value]) {
                    $actual = $row[$column] ?? null;
                    if ($operator === 'in') {
                        $hit = false;
                        foreach ($value as $candidate) {
                            if ($actual !== null && self::compare($actual, $candidate) === 0) {
                                $hit = true;
                                break;
                            }
                        }
                        $ok = $hit;
                    } elseif ($actual === null || $value === null) {
                        $ok = $operator === '=' ? $actual === $value : ($operator === '!=' ? $actual !== $value : false);
                    } else {
                        $cmp = self::compare($actual, $value);
                        switch ($operator) {
                            case '=':
                                $ok = $cmp === 0;
                                break;
                            case '!=':
                            case '<>':
                                $ok = $cmp !== 0;
                                break;
                            case '<':
                                $ok = $cmp < 0;
                                break;
                            case '<=':
                                $ok = $cmp <= 0;
                                break;
                            case '>':
                                $ok = $cmp > 0;
                                break;
                            case '>=':
                                $ok = $cmp >= 0;
                                break;
                            default:
                                throw new \LogicException('operator ' . $operator . ' is not supported by the harness');
                        }
                    }
                    if (!$ok) {
                        break;
                    }
                }
                if ($ok) {
                    $ids[] = $id;
                }
            }

            return $ids;
        }

        public static function compare($a, $b): int
        {
            if (is_numeric($a) && is_numeric($b)) {
                return (float) $a <=> (float) $b;
            }

            return strcmp((string) $a, (string) $b);
        }
    }

    final class Column
    {
        public function __call($name, $args): self
        {
            return $this;
        }
    }

    final class Blueprint
    {
        /** @var string */
        private $table;
        /** @var string[] */
        public $columns = [];

        public function __construct(string $table)
        {
            $this->table = $table;
        }

        public function unique($columns): Column
        {
            foreach ((array) $columns as $column) {
                Db::$tables[$this->table]['unique'][] = (string) $column;
            }

            return new Column();
        }

        public function index($columns): Column
        {
            return new Column();
        }

        public function __call($name, $args): Column
        {
            if (isset($args[0]) && is_string($args[0])) {
                $this->columns[] = $args[0];
                if ($args[0] !== 'id') {
                    Db::$tables[$this->table]['columns'][] = $args[0];
                }
            }

            return new Column();
        }
    }

    final class Schema
    {
        /** @var array<string, string[]> columns of the tables created through the schema builder */
        public static $created = [];

        public function hasTable($table): bool
        {
            return Db::with(false, static function () use ($table) {
                return isset(Db::$tables[$table]);
            });
        }

        public function create($table, \Closure $callback): void
        {
            Db::with(true, static function () use ($table, $callback) {
                if (isset(Db::$tables[$table])) {
                    throw new \RuntimeException("SQLSTATE[42S01]: table {$table} already exists");
                }
                Db::ensure($table);
                $blueprint = new Blueprint($table);
                $callback($blueprint);
                Schema::$created[$table] = $blueprint->columns;
            });
        }
    }
}

namespace WHMCS\Database {

    class Capsule
    {
        public static function table($table): \PayvifyTest\Query
        {
            return new \PayvifyTest\Query((string) $table);
        }

        public static function schema(): \PayvifyTest\Schema
        {
            return new \PayvifyTest\Schema();
        }
    }
}

namespace WHMCS\Config {

    class Setting
    {
        public static function getValue($name)
        {
            return $GLOBALS['whmcs_config'][$name] ?? '';
        }
    }
}

namespace WHMCS\Exception\Module {

    class InvalidConfiguration extends \Exception
    {
    }
}

namespace {

    use PayvifyTest\Db;
    use PayvifyTest\HarnessExit;

    if (!defined('WHMCS')) {
        define('WHMCS', true);
    }

    $GLOBALS['whmcs_gateway_params'] = [];
    $GLOBALS['whmcs_config'] = [];
    $GLOBALS['whmcs_gateway_log'] = [];
    $GLOBALS['whmcs_activity_log'] = [];
    $GLOBALS['whmcs_module_log'] = [];
    $GLOBALS['whmcs_payments'] = [];
    $GLOBALS['whmcs_hooks'] = [];
    $GLOBALS['whmcs_add_payment_fails'] = false;

    Db::init();

    function getGatewayVariables($gatewayName, $invoiceId = '')
    {
        if (!empty($GLOBALS['whmcs_gateway_throws'])) {
            throw new \RuntimeException('Invalid gateway module name');
        }
        // Some WHMCS versions load the module configuration while reading its settings.
        if (!empty($GLOBALS['whmcs_gateway_reenters']) && function_exists('payvify_config')) {
            payvify_config();
        }

        return $gatewayName === 'payvify' ? $GLOBALS['whmcs_gateway_params'] : [];
    }

    function checkCbInvoiceID($invoiceId, $gatewayName)
    {
        $found = false;
        foreach (Db::rows('tblinvoices') as $row) {
            if ((int) $row['id'] === (int) $invoiceId) {
                $found = true;
            }
        }
        if (!$found) {
            logTransaction($gatewayName, ['invoiceid' => $invoiceId], 'Invoice ID Not Found');
            throw new HarnessExit('checkCbInvoiceID stopped the script: invoice ' . $invoiceId . ' not found');
        }

        return (int) $invoiceId;
    }

    function checkCbTransID($transactionId)
    {
        foreach (Db::rows('tblaccounts') as $row) {
            if ((string) $row['transid'] === (string) $transactionId) {
                throw new HarnessExit('checkCbTransID stopped the script: duplicate transaction ' . $transactionId);
            }
        }
    }

    /** With PAYVIFY_HARNESS_LOG set, every log line is also appended to that JSONL file. */
    function harness_log_file(string $log, array $entry): void
    {
        $file = getenv('PAYVIFY_HARNESS_LOG');
        if ($file) {
            unset($entry['replace']);
            file_put_contents($file, json_encode(['log' => $log] + $entry) . "\n", FILE_APPEND | LOCK_EX);
        }
    }

    function logTransaction($gatewayName, $debugData, $transactionStatus)
    {
        $entry = ['gateway' => $gatewayName, 'data' => $debugData, 'status' => $transactionStatus];
        $GLOBALS['whmcs_gateway_log'][] = $entry;
        harness_log_file('gateway', $entry);
    }

    function logActivity($message, $userId = 0)
    {
        $entry = ['message' => (string) $message, 'userid' => (int) $userId];
        $GLOBALS['whmcs_activity_log'][] = $entry;
        harness_log_file('activity', $entry);
    }

    function logModuleCall($module, $action, $requestString, $responseData, $processedData = '', $replaceVars = [])
    {
        $entry = [
            'module' => $module,
            'action' => $action,
            'request' => $requestString,
            'response' => $responseData,
            'processed' => $processedData,
            'replace' => $replaceVars,
        ];
        $GLOBALS['whmcs_module_log'][] = $entry;
        harness_log_file('module', $entry);
    }

    function payvify_test_invoice_balance(int $invoiceId): float
    {
        $total = 0.0;
        foreach (Db::rows('tblinvoices') as $row) {
            if ((int) $row['id'] === $invoiceId) {
                $total = (float) $row['total'];
            }
        }
        $paid = 0.0;
        foreach (Db::rows('tblaccounts') as $row) {
            if ((int) $row['invoiceid'] === $invoiceId) {
                $paid += (float) $row['amountin'] - (float) ($row['amountout'] ?? 0);
            }
        }

        return round($total - $paid, 2);
    }

    function addInvoicePayment($invoiceId, $transactionId, $paymentAmount, $paymentFee, $gatewayModule)
    {
        if ($GLOBALS['whmcs_add_payment_fails']) {
            return false;
        }
        if (isset($GLOBALS['whmcs_before_payment']) && is_callable($GLOBALS['whmcs_before_payment'])) {
            ($GLOBALS['whmcs_before_payment'])();
        }
        // The script stops inside WHMCS (exit in a provisioning module, a time limit).
        if (($GLOBALS['whmcs_add_payment_exit'] ?? '') === 'before') {
            exit(3);
        }
        $GLOBALS['whmcs_payments'][] = ['invoiceid' => (int) $invoiceId, 'transid' => (string) $transactionId, 'amount' => $paymentAmount, 'fee' => $paymentFee, 'gateway' => $gatewayModule];
        \WHMCS\Database\Capsule::table('tblaccounts')->insert([
            'invoiceid' => (int) $invoiceId,
            'transid' => (string) $transactionId,
            'amountin' => (float) $paymentAmount,
            'amountout' => 0,
            'fees' => (float) $paymentFee,
            'gateway' => (string) $gatewayModule,
            'date' => gmdate('Y-m-d H:i:s'),
        ]);
        if (payvify_test_invoice_balance((int) $invoiceId) <= 0) {
            \WHMCS\Database\Capsule::table('tblinvoices')->where('id', (int) $invoiceId)->update(['status' => 'Paid', 'datepaid' => gmdate('Y-m-d H:i:s')]);
        }
        // The payment is recorded, then the invoice-paid automation stops the script.
        if (($GLOBALS['whmcs_add_payment_exit'] ?? '') === 'after') {
            exit(3);
        }

        return true;
    }

    function localAPI($command, $values = [], $adminUser = '')
    {
        if ($command !== 'GetInvoice') {
            return ['result' => 'error', 'message' => 'Unsupported command in the harness'];
        }
        $id = (int) ($values['invoiceid'] ?? 0);
        foreach (Db::rows('tblinvoices') as $row) {
            if ((int) $row['id'] === $id) {
                return [
                    'result' => 'success',
                    'invoiceid' => $id,
                    'userid' => (int) $row['userid'],
                    'status' => $row['status'],
                    'total' => number_format((float) $row['total'], 2, '.', ''),
                    'balance' => number_format(payvify_test_invoice_balance($id), 2, '.', ''),
                ];
            }
        }

        return ['result' => 'error', 'message' => 'Invoice ID Not Found'];
    }

    function add_hook($hookPoint, $priority, $function)
    {
        $GLOBALS['whmcs_hooks'][$hookPoint][] = $function;
    }

    /** Runs every callback of a hook point, like WHMCS does; returns their answers. */
    function harness_run_hook(string $hookPoint, array $vars): array
    {
        $out = [];
        foreach ($GLOBALS['whmcs_hooks'][$hookPoint] ?? [] as $function) {
            $out[] = $function($vars);
        }

        return $out;
    }
}
