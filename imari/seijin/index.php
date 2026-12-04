<?php
// @version v20261204-0001 | 2026-12-04 | imari-seijin canonical URL entry
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
readfile(__DIR__ . '/../../public/imari/seijin/index.html');
