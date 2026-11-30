<?php
/**
 * More Magento 2.4 stand-ins: the parents and interfaces of the module's blocks,
 * configuration backend models, gateway command, observer, admin notice and
 * admin controller. Same rule as stubs.php: the signature the module uses and
 * the behaviour it relies on, nothing more.
 */

declare(strict_types=1);

namespace Magento\Payment\Gateway {
    interface CommandInterface
    {
        public function execute(array $commandSubject);
    }

    interface ConfigInterface
    {
        public function getValue($field, $storeId = null);

        public function setMethodCode($methodCode);

        public function setPathPattern($pathPattern);
    }
}

namespace Magento\Payment\Gateway\Data {
    interface OrderAdapterInterface
    {
        public function getStoreId();
    }

    interface PaymentDataObjectInterface
    {
        public function getOrder();

        public function getPayment();
    }
}

namespace Magento\Checkout\Model {
    interface ConfigProviderInterface
    {
        public function getConfig();
    }
}

namespace Magento\Framework\Data {
    interface OptionSourceInterface
    {
        public function toOptionArray();
    }
}

namespace Magento\Framework\Event {
    class Event extends \Magento\Framework\DataObject
    {
    }

    class Observer extends \Magento\Framework\DataObject
    {
        public function getEvent()
        {
            return $this->getData('event');
        }
    }

    interface ObserverInterface
    {
        public function execute(Observer $observer);
    }
}

namespace Magento\Framework\Notification {
    interface MessageInterface
    {
        public const SEVERITY_CRITICAL = 1;
        public const SEVERITY_MAJOR = 2;
        public const SEVERITY_MINOR = 3;
        public const SEVERITY_NOTICE = 4;

        public function getIdentity();

        public function isDisplayed();

        public function getText();

        public function getSeverity();
    }
}

namespace Magento\Framework\App\Config {
    class Value extends \Magento\Framework\DataObject
    {
        public function beforeSave()
        {
            return $this;
        }
    }
}

namespace Magento\Config\Model\Config\Backend {
    class Encrypted extends \Magento\Framework\App\Config\Value
    {
        /** @var bool */
        protected $_dataSaveAllowed = true;

        public function beforeSave()
        {
            $this->_dataSaveAllowed = false;
            $value = (string) $this->getValue();
            if (!preg_match('/^\*+$/', $value) && !empty($value)) {
                $this->_dataSaveAllowed = true;
                $this->setValue('0:3:' . base64_encode($value));
            } elseif (empty($value)) {
                $this->_dataSaveAllowed = true;
            }
        }

        public function isSaveAllowed(): bool
        {
            return $this->_dataSaveAllowed;
        }
    }
}

namespace Magento\Payment\Block {
    class Info
    {
        /** @var \Magento\Framework\DataObject|null */
        protected $_paymentSpecificInformation = null;

        /** @var \Magento\Sales\Model\Order\Payment */
        private $info;

        /** @var bool */
        private $secureMode;

        public function __construct($info, bool $secureMode)
        {
            $this->info = $info;
            $this->secureMode = $secureMode;
        }

        public function getInfo()
        {
            return $this->info;
        }

        public function getIsSecureMode()
        {
            return $this->secureMode;
        }

        public function getSpecificInformation()
        {
            return $this->_prepareSpecificInformation()->getData();
        }

        protected function _prepareSpecificInformation($transport = null)
        {
            if (null === $this->_paymentSpecificInformation) {
                if (null === $transport) {
                    $transport = new \Magento\Framework\DataObject();
                } elseif (is_array($transport)) {
                    $transport = new \Magento\Framework\DataObject($transport);
                }
                $this->_paymentSpecificInformation = $transport;
            }

            return $this->_paymentSpecificInformation;
        }
    }
}

namespace Magento\Backend\Block\Template {
    class Context
    {
        /** @var \Magento\Framework\App\Request\Http */
        public $request;

        /** @var \StubStoreManager */
        public $storeManager;

        public function __construct($request, $storeManager)
        {
            $this->request = $request;
            $this->storeManager = $storeManager;
        }
    }
}

namespace Magento\Framework\Data\Form\Element {
    class AbstractElement extends \Magento\Framework\DataObject
    {
        public function getHtmlId()
        {
            return $this->getData('html_id');
        }
    }
}

namespace Magento\Config\Block\System\Config\Form {
    class Field
    {
        /** @var \Magento\Backend\Block\Template\Context */
        private $context;

        /** @var \StubStoreManager */
        protected $_storeManager;

        public function __construct(\Magento\Backend\Block\Template\Context $context, array $data = [])
        {
            $this->context = $context;
            $this->_storeManager = $context->storeManager;
        }

        public function getRequest()
        {
            return $this->context->request;
        }

        public function getUrl($route = '', $params = [])
        {
            $path = '';
            foreach ($params as $k => $v) {
                $path .= '/' . $k . '/' . $v;
            }

            return 'https://shop.example/admin/' . $route . $path . '/key/abc/';
        }

        public function escapeHtml($data, $allowedTags = null)
        {
            return htmlspecialchars((string) $data, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8', false);
        }

        public function escapeHtmlAttr($string, $escapeSingleQuote = true)
        {
            return htmlspecialchars((string) $string, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8', false);
        }

        public function render(\Magento\Framework\Data\Form\Element\AbstractElement $element)
        {
            return '<tr><td>' . $this->_getElementHtml($element) . '</td></tr>';
        }

        protected function _getElementHtml(\Magento\Framework\Data\Form\Element\AbstractElement $element)
        {
            return '';
        }
    }
}

namespace Magento\Backend\App\Action {
    class Context
    {
        /** @var \Magento\Framework\App\Request\Http */
        public $request;

        public function __construct($request)
        {
            $this->request = $request;
        }

        public function getRequest()
        {
            return $this->request;
        }
    }
}

namespace Magento\Backend\App {
    abstract class Action implements \Magento\Framework\App\ActionInterface
    {
        public const ADMIN_RESOURCE = 'Magento_Backend::admin';

        /** @var Action\Context */
        private $context;

        public function __construct(Action\Context $context)
        {
            $this->context = $context;
        }

        public function getRequest()
        {
            return $this->context->getRequest();
        }
    }
}

namespace Magento\Sales\Model\CronJob {
    /**
     * Magento's "Pending Payment Order Lifetime" cleanup (cron sales_clean_orders):
     * it cancels, through OrderManagementInterface::cancel, every order still in
     * Pending Payment past the lifetime. Here the ids are given by the test.
     */
    class CleanExpiredOrders
    {
        /** @var \Magento\Sales\Api\OrderManagementInterface */
        private $orderManagement;

        /** @var int[] */
        private $expiredIds;

        /**
         * @param int[] $expiredIds
         */
        public function __construct(\Magento\Sales\Api\OrderManagementInterface $orderManagement, array $expiredIds = [])
        {
            $this->orderManagement = $orderManagement;
            $this->expiredIds = $expiredIds;
        }

        public function execute()
        {
            foreach ($this->expiredIds as $entityId) {
                $this->orderManagement->cancel((int) $entityId);
            }
        }
    }
}
