<?php
/**
 * php -S 0.0.0.0:4114 router.php
 *
 * The store side of the e2e test: receives the webhooks the mock Payvify API
 * sends and runs them through the module's real webhook controller
 * (Controller/Webhook/Index), over the fake database shared with scenario.php
 * through a file. GET /health answers "ok".
 */

declare(strict_types=1);

require __DIR__ . '/../unit/bootstrap.php';

$path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
if ($path === '/health') {
    header('Content-Type: text/plain');
    echo 'ok';

    return true;
}
if (rtrim($path, '/') !== '/payvify/webhook' || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    http_response_code(404);
    echo 'not found';

    return true;
}

FakeDb::$file = '/tmp/payvify-e2e-db.json';
FakeDb::load();
$kit = new TestKit([
    'api_key' => (string) getenv('PAYVIFY_E2E_KEY'),
    'webhook_secret' => (string) getenv('PAYVIFY_E2E_SECRET'),
    'api_base' => (string) getenv('PAYVIFY_E2E_MOCK'),
], (string) getenv('PAYVIFY_E2E_RECEIVER'), false);

$request = new \Magento\Framework\App\Request\Http();
$request->content = (string) file_get_contents('php://input');
if (isset($_SERVER['HTTP_X_PAYVIFY_SIGNATURE'])) {
    $request->headers['X-Payvify-Signature'] = (string) $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'];
}
$controller = new \Payvify\Payment\Controller\Webhook\Index($request, new \Magento\Framework\Controller\Result\JsonFactory(), $kit->processor(), $kit->logger());
$result = $controller->execute();

file_put_contents('/tmp/payvify-e2e.log', $kit->log->text() . "\n", FILE_APPEND);
http_response_code($result->code);
header('Content-Type: application/json');
echo json_encode($result->data, JSON_UNESCAPED_SLASHES);

return true;
