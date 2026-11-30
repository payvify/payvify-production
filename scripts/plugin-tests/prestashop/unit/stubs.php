<?php
/**
 * Small stand-ins for the PrestaShop classes the module's classes use, so the
 * module logic can be tested with plain PHP (7.2 to 8.3), without PrestaShop.
 * Only the behaviour the module relies on is reproduced.
 */
define('_PS_VERSION_', '8.2.0');
define('_DB_PREFIX_', 'ps_');
define('_DB_NAME_', 'test');
define('_MYSQL_ENGINE_', 'InnoDB');

function pSQL($value)
{
    return addslashes((string) $value);
}

class PrestaShopException extends Exception
{
}

class Validate
{
    public static function isLoadedObject($object)
    {
        return is_object($object) && !empty($object->id);
    }
}

class Configuration
{
    public static $values = array();

    public static function get($key, $idLang = null, $idShopGroup = null, $idShop = null, $default = false)
    {
        return array_key_exists($key, self::$values) ? self::$values[$key] : $default;
    }

    public static function updateValue($key, $value)
    {
        self::$values[$key] = $value;

        return true;
    }
}

/** Order states: id => array('paid' => bool, 'name' => string). */
class OrderState
{
    public static $states = array();
    public $id;
    public $paid = false;
    public $name = '';

    public function __construct($id = null, $idLang = null)
    {
        if ($id !== null && isset(self::$states[(int) $id])) {
            $this->id = (int) $id;
            $this->paid = (bool) self::$states[(int) $id]['paid'];
            $this->name = self::$states[(int) $id]['name'];
        }
    }
}

class OrderPayment
{
    public $transaction_id = '';
    public $amount = 0.0;
    public $updates = 0;

    public function update()
    {
        ++$this->updates;

        return true;
    }
}

/** Orders kept in memory; new Order($id) returns the stored object. */
class Order
{
    public static $orders = array();
    public $id;
    public $id_cart = 0;
    public $id_customer = 1;
    public $id_currency = 1;
    public $id_shop = 1;
    public $id_lang = 1;
    public $reference = '';
    public $module = 'payvify';
    public $current_state = 0;
    public $total_paid_tax_incl = 0.0;
    public $secure_key = 'secure';
    /** @var int[] */
    public $history = array();
    /** @var OrderPayment[] */
    public $payments = array();
    public $failOnStateChange = false;

    public function __construct($id = null)
    {
        if ($id !== null && isset(self::$orders[(int) $id])) {
            foreach (get_object_vars(self::$orders[(int) $id]) as $k => $v) {
                $this->$k = $v;
            }
        }
    }

    public static function create(array $fields)
    {
        $order = new Order();
        foreach ($fields as $k => $v) {
            $order->$k = $v;
        }
        $order->history[] = $order->current_state;
        self::$orders[(int) $order->id] = $order;

        return $order;
    }

    public static function getByReference($reference)
    {
        $out = array();
        foreach (self::$orders as $order) {
            if ($order->reference === $reference) {
                $out[] = new Order($order->id);
            }
        }

        return $out;
    }

    public function setCurrentState($idState)
    {
        if ($this->failOnStateChange) {
            throw new PrestaShopException('mail server down');
        }
        if ((int) $idState === (int) $this->current_state) {
            return false;
        }
        $stored = self::$orders[(int) $this->id];
        $stored->current_state = (int) $idState;
        $stored->history[] = (int) $idState;
        if (!empty(OrderState::$states[(int) $idState]['paid'])) {
            $payment = new OrderPayment();
            $payment->amount = $stored->total_paid_tax_incl;
            $stored->payments[] = $payment;
        }
        $this->current_state = $stored->current_state;
        $this->history = $stored->history;
        $this->payments = $stored->payments;
    }

    public function hasBeenPaid()
    {
        foreach ($this->history as $state) {
            if (!empty(OrderState::$states[(int) $state]['paid'])) {
                return 1;
            }
        }

        return 0;
    }

    public function getOrderPaymentCollection()
    {
        $out = array();
        foreach (self::$orders as $order) {
            if ($order->reference === $this->reference) {
                foreach ($order->payments as $payment) {
                    $out[] = $payment;
                }
            }
        }

        return $out;
    }
}

/** PrestaShop 8 orders have an internal note. */
class OrderWithNote extends Order
{
    public $note = '';
}

class Currency
{
    public static $currencies = array();
    public $id;
    public $iso_code;
    public $conversion_rate;
    public $deleted = false;

    public function __construct($id = null, $idLang = null, $idShop = null)
    {
        if ($id !== null && isset(self::$currencies[(int) $id])) {
            $this->id = (int) $id;
            $this->iso_code = self::$currencies[(int) $id]['iso'];
            $this->conversion_rate = self::$currencies[(int) $id]['rate'];
        }
    }

    public static function getIdByIsoCode($iso, $idShop = 0)
    {
        foreach (self::$currencies as $id => $currency) {
            if ($currency['iso'] === $iso) {
                return (int) $id;
            }
        }

        return 0;
    }
}

/** PrestaShop 1.7.8 private order messages. */
class Message
{
    public static $added = array();
    public $message;
    public $id_order;
    public $id_cart;
    public $id_customer;
    public $private;

    public function add()
    {
        self::$added[] = array('id_order' => $this->id_order, 'message' => $this->message, 'private' => $this->private);

        return true;
    }
}

/** Records SQL; used by PayvifyShop::addOrderNote on PrestaShop 8. */
class Db
{
    public static $executed = array();
    private static $instance;

    public static function getInstance()
    {
        if (self::$instance === null) {
            self::$instance = new Db();
        }

        return self::$instance;
    }

    public function execute($sql)
    {
        self::$executed[] = $sql;

        return true;
    }
}

/**
 * Same contract as PayvifyOrderStore, kept in memory.
 */
class PayvifyMemoryStore
{
    public $rows = array();
    public $notes = array();
    public $locks = array();
    public $lockCalls = 0;

    public function insertInvoice(array $row)
    {
        // Same defaults as the real table; values given by the caller win.
        $row = array_merge(array(
            'network' => '',
            'pay_currency' => '',
            'pay_amount' => '',
            'tx_hash' => '',
            'checked_at' => null,
            'created_at' => gmdate('Y-m-d H:i:s'),
        ), $row);
        $row['id_payvify_order'] = count($this->rows) + 1;
        $this->rows[$row['invoice_id']] = $row;

        return true;
    }

    public function findByInvoiceId($invoiceId)
    {
        return isset($this->rows[$invoiceId]) ? $this->rows[$invoiceId] : null;
    }

    public function latestForOrder($idOrder)
    {
        $rows = $this->listForOrder($idOrder);

        return $rows ? $rows[0] : null;
    }

    public function listForOrder($idOrder)
    {
        $out = array();
        foreach ($this->rows as $row) {
            if ((int) $row['id_order'] === (int) $idOrder) {
                $out[] = $row;
            }
        }
        usort($out, function ($a, $b) {
            return $b['id_payvify_order'] - $a['id_payvify_order'];
        });

        return $out;
    }

    public function hasOtherPaidInvoice($idOrder, $except)
    {
        foreach ($this->rows as $row) {
            if ((int) $row['id_order'] === (int) $idOrder && $row['status'] === 'paid' && $row['invoice_id'] !== $except) {
                return true;
            }
        }

        return false;
    }

    public function update($invoiceId, array $fields)
    {
        foreach ($fields as $k => $v) {
            $this->rows[$invoiceId][$k] = $v;
        }

        return true;
    }

    public function updateOpen($invoiceId, array $fields)
    {
        if (!isset($this->rows[$invoiceId]) || in_array($this->rows[$invoiceId]['status'], array('paid', 'review'), true)) {
            return true;
        }
        foreach ($fields as $k => $v) {
            if ($v !== null) {
                $this->rows[$invoiceId][$k] = $v;
            }
        }

        return true;
    }

    public function claimFinal($invoiceId, $status, array $fields)
    {
        if (!isset($this->rows[$invoiceId]) || in_array($this->rows[$invoiceId]['status'], array('paid', 'review'), true)) {
            return false;
        }
        $this->rows[$invoiceId]['status'] = $status;
        foreach ($fields as $k => $v) {
            if ($v !== '') {
                $this->rows[$invoiceId][$k] = $v;
            }
        }

        return true;
    }

    public function listForPolling($limit, $since, $awaitingStateId)
    {
        $out = array();
        foreach ($this->rows as $row) {
            $order = isset(Order::$orders[(int) $row['id_order']]) ? Order::$orders[(int) $row['id_order']] : null;
            if ($order && (int) $order->current_state === (int) $awaitingStateId && in_array($row['status'], array('pending', 'confirming', 'expired'), true) && $row['created_at'] >= $since) {
                $out[] = $row;
            }
        }

        return array_slice($out, 0, $limit);
    }

    public function addNote($idOrder, $invoiceId, $kind, $message)
    {
        $this->notes[] = array('id_order' => (int) $idOrder, 'invoice_id' => $invoiceId, 'kind' => $kind, 'message' => $message);

        return true;
    }

    public function notesForOrder($idOrder)
    {
        $out = array();
        foreach ($this->notes as $note) {
            if ($note['id_order'] === (int) $idOrder) {
                $out[] = $note;
            }
        }

        return $out;
    }

    public function lock($name, $timeout)
    {
        ++$this->lockCalls;
        $this->locks[$name] = isset($this->locks[$name]) ? $this->locks[$name] + 1 : 1;

        return true;
    }

    public function unlock($name)
    {
        if (isset($this->locks[$name])) {
            --$this->locks[$name];
            if ($this->locks[$name] === 0) {
                unset($this->locks[$name]);
            }
        }
    }
}

/**
 * Returns rows as another request saw them a moment ago (stale), to test that
 * late reports cannot undo what a concurrent request just wrote.
 */
class StaleReadStore extends PayvifyMemoryStore
{
    public $staleRows = array();

    public function findByInvoiceId($invoiceId)
    {
        return isset($this->staleRows[$invoiceId]) ? $this->staleRows[$invoiceId] : parent::findByInvoiceId($invoiceId);
    }
}

/** Provides the URLs and names PayvifyCheckout asks the module for. */
class FakeUrls
{
    public $shop = 'My Shop';

    public function webhookUrl()
    {
        return 'https://shop.example/module/payvify/webhook';
    }

    public function returnUrl($order)
    {
        return 'https://shop.example/module/payvify/return?id_order=' . (int) $order->id . '&token=t';
    }

    public function shopName()
    {
        return $this->shop;
    }

    public function storeUrl()
    {
        return 'https://shop.example/';
    }

    public function platformVersion()
    {
        return '8.2.0';
    }

    public function pluginVersion()
    {
        return '1.0.0';
    }
}

/** A scripted Payvify API: records requests, answers from a queue or a callback. */
class FakeApi
{
    public $requests = array();
    public $responder;

    public function __invoke($method, $url, array $headers, $body, $timeout)
    {
        $this->requests[] = array('method' => $method, 'url' => $url, 'headers' => $headers, 'body' => $body, 'timeout' => $timeout);

        return call_user_func($this->responder, $method, $url, $headers, $body);
    }
}
