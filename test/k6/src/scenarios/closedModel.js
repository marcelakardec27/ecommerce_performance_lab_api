import { check, group, sleep } from 'k6';
import http from 'k6/http';
import { CONFIG } from '../config/env.js';
import {
  orderCreationDuration,
  sloViolationRate,
  uniqueAccountsCreated,
} from '../metrics/customMetrics.js';
import { generateUniqueUser } from '../utils/dataGenerator.js';

function trackSlo(res) {
  sloViolationRate.add(res.timings.duration > CONFIG.sloLatencyMs);
}

export function runClosedModel(setupData, sharedFilters) {
  const filter = sharedFilters[(__VU + __ITER) % sharedFilters.length];

  // Token do admin, obtido uma vez no setup(). Serve para mostrar o reaproveitamento
  // sem o usar no carrinho: o carrinho e o pedido levam o token da conta criada nesta iteração.
  const setupHeaders = {
    ...(setupData.token ? { Authorization: `Bearer ${setupData.token}` } : {}),
  };

  group('Fluxo Modelo Fechado - Catalogo, Cadastro, Carrinho e Pedido', () => {
    const listUrl = `${CONFIG.baseUrl}/products?category=${encodeURIComponent(filter.category)}&minPrice=${filter.minPrice}&maxPrice=${filter.maxPrice}&page=1&limit=10`;
    const listRes = http.get(listUrl, { tags: { name: 'get_products' } });
    trackSlo(listRes);

    check(listRes, {
      'GET /products status 200': (r) => r.status === 200,
      'GET /products duracao da resposta <= 400ms': (r) => r.timings.duration <= CONFIG.sloLatencyMs,
    });

    const firstProductId = listRes.json('items.0.id') || 1;

    const newUser = generateUniqueUser(__VU, __ITER);
    const registerRes = http.post(
      `${CONFIG.baseUrl}/auth/register`,
      JSON.stringify(newUser),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'post_register' } },
    );
    trackSlo(registerRes);

    const registeredOk = check(registerRes, {
      'POST /auth/register status 200/201': (r) => r.status === 200 || r.status === 201,
    });
    if (registeredOk) {
      uniqueAccountsCreated.add(1);
    }

    // O registo devolve o utilizador sem token. O login dessa conta devolve um JWT só dela.
    const loginRes = http.post(
      `${CONFIG.baseUrl}/auth/login`,
      JSON.stringify({ email: newUser.email, password: newUser.password }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'post_login' } },
    );
    trackSlo(loginRes);
    const userToken = loginRes.json('token') || '';
    check(loginRes, {
      'POST /auth/login status 200': (r) => r.status === 200,
      'POST /auth/login devolve token': () => userToken.length > 0,
    });

    if (userToken) {
      const userHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      };

      const addCartRes = http.post(
        `${CONFIG.baseUrl}/cart/items`,
        JSON.stringify({ productId: firstProductId, quantity: 1 }),
        { headers: userHeaders, tags: { name: 'post_cart_items' } },
      );
      trackSlo(addCartRes);

      check(addCartRes, {
        'POST /cart/items status 200/201': (r) => r.status === 200 || r.status === 201,
      });

      const orderRes = http.post(`${CONFIG.baseUrl}/orders`, null, {
        headers: userHeaders,
        tags: { name: 'post_orders' },
      });
      orderCreationDuration.add(orderRes.timings.duration);
      trackSlo(orderRes);

      check(orderRes, {
        'POST /orders status 200/201': (r) => r.status === 200 || r.status === 201,
      });
    }

    const statusRes = http.get(`${CONFIG.baseUrl}/status`, {
      headers: setupHeaders,
      tags: { name: 'get_status' },
    });
    trackSlo(statusRes);

    sleep(1);
  });
}
