# OpenCart 4 on php:8.2-apache for the Payvify extension test (scripts/plugin-tests/opencart/e2e/run.mjs).
#   docker build -t pv-oc-web:4.0.2.3 --build-arg OC_VERSION=4.0.2.3 scripts/plugin-tests/opencart/e2e
FROM php:8.2-apache

ARG OC_VERSION=4.0.2.3

RUN apt-get update \
 && apt-get install -y --no-install-recommends libpng-dev libjpeg62-turbo-dev libfreetype6-dev libzip-dev unzip curl \
 && docker-php-ext-configure gd --with-freetype --with-jpeg \
 && docker-php-ext-install -j"$(nproc)" gd zip mysqli pdo_mysql \
 && a2enmod rewrite \
 && rm -rf /var/lib/apt/lists/*

# The official release zip. 4.0.2.x keeps the files in opencart-<version>/upload, 4.1 in upload/.
RUN curl -fsSL -o /tmp/opencart.zip "https://github.com/opencart/opencart/releases/download/${OC_VERSION}/opencart-${OC_VERSION}.zip" \
 && mkdir /tmp/opencart \
 && unzip -q /tmp/opencart.zip -d /tmp/opencart \
 && upload="$(find /tmp/opencart -maxdepth 2 -type d -name upload | head -n 1)" \
 && cp -a "$upload"/. /var/www/html/ \
 && cp /var/www/html/config-dist.php /var/www/html/config.php \
 && cp /var/www/html/admin/config-dist.php /var/www/html/admin/config.php \
 && rm -rf /tmp/opencart /tmp/opencart.zip \
 && chown -R www-data:www-data /var/www/html

# Show PHP notices in the log, not in pages: OpenCart turns them into redirects otherwise.
RUN { echo 'display_errors=Off'; echo 'log_errors=On'; echo 'error_log=/dev/stderr'; echo 'memory_limit=256M'; } > /usr/local/etc/php/conf.d/payvify-test.ini
