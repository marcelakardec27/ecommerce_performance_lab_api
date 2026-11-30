import http from 'k6/http';
import { check } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import { CONFIG } from '../config/env.js';

// Tempo específico da criação de pedido (POST /orders) em ms
export const orderCreationDuration = new Trend('custom_order_creation_duration_ms', true);

// Quantidade de contas únicas criadas via POST /auth/register
export const uniqueAccountsCreated = new Counter('custom_unique_accounts_created');

// Taxa de requisições que ultrapassaram o SLO de 400 ms
export const sloViolationRate = new Rate('custom_slo_violation_rate');

// Item 3 — três tipos de métrica customizada, uma família por endpoint.
// Trend guarda a distribuição do tempo, Counter conta pedidos,
// Rate mede a proporção de respostas fora do status esperado.
export const catalog = [
  { key: 'GET /status', slug: 'get_status' },
  { key: 'GET /categories', slug: 'get_categories' },
  { key: 'GET /categories/:id', slug: 'get_category' },
  { key: 'GET /products', slug: 'get_products' },
  { key: 'GET /search/products', slug: 'get_search' },
  { key: 'GET /products/:id', slug: 'get_product' },
  { key: 'POST /auth/register', slug: 'post_register' },
  { key: 'POST /auth/login', slug: 'post_login' },
  { key: 'GET /auth/me', slug: 'get_auth_me' },
  { key: 'GET /users/me', slug: 'get_users_me' },
  { key: 'GET /products/:id/stock', slug: 'get_stock' },
  { key: 'POST /cart/items', slug: 'post_cart_item' },
  { key: 'GET /cart', slug: 'get_cart' },
  { key: 'POST /orders', slug: 'post_orders' },
  { key: 'GET /orders', slug: 'get_orders' },
];

export const endpoints = {};
for (const item of catalog) {
  endpoints[item.key] = {
    slug: item.slug,
    duration: new Trend(`${item.slug}_duration`, true),
    hits: new Counter(`${item.slug}_hits`),
    errors: new Rate(`${item.slug}_errors`),
  };
}

export function measure(method, path, key, { body, token, expectStatus = 200 } = {}) {
  const ep = endpoints[key];
  if (!ep) {
    throw new Error(`Endpoint sem métrica: ${key}`);
  }

  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = http.request(
    method,
    `${CONFIG.baseUrl}${path}`,
    body !== undefined ? JSON.stringify(body) : null,
    { headers, tags: { name: key } },
  );

  const failed = res.status !== expectStatus;
  const violated = res.timings.duration > CONFIG.sloLatencyMs;
  ep.duration.add(res.timings.duration);
  ep.hits.add(1);
  ep.errors.add(failed);
  sloViolationRate.add(violated);
  if (key === 'POST /orders') orderCreationDuration.add(res.timings.duration);

  // Item 7 — check regista o resultado e não interrompe o VU.
  check(res, {
    [`${key} retornou ${expectStatus}`]: (r) => r.status === expectStatus,
  });

  return res;
}
