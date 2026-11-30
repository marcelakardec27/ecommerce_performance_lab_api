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

  const authHeaders = {
    'Content-Type': 'application/json',
    ...(setupData.token ? { Authorization: `Bearer ${setupData.token}` } : {}),
  };

  group('Fluxo Modelo Fechado - Catalogo, Cadastro, Carrinho e Pedido', () => {
    // 1. Consulta de produtos com dados vindos do SharedArray (Data Driven)
    const listUrl = `${CONFIG.baseUrl}/products?category=${encodeURIComponent(filter.category)}&minPrice=${filter.minPrice}&maxPrice=${filter.maxPrice}&page=1&limit=10`;
    const listRes = http.get(listUrl);
    trackSlo(listRes);

    check(listRes, {
      'GET /products status 200': (r) => r.status === 200,
      'GET /products dentro do SLO (<=400ms)': (r) => r.timings.duration <= CONFIG.sloLatencyMs,
    });

    // Extrai um productId da resposta para reaproveitar no carrinho
    const firstProductId = listRes.json('items.0.id') || 1;

    // 2. Cadastro dinâmico único sem repetição de e-mail
    const newUser = generateUniqueUser(__VU, __ITER);
    const registerRes = http.post(
      `${CONFIG.baseUrl}/auth/register`,
      JSON.stringify(newUser),
      { headers: { 'Content-Type': 'application/json' } },
    );
    trackSlo(registerRes);

    const registeredOk = check(registerRes, {
      'POST /auth/register status 200/201': (r) => r.status === 200 || r.status === 201,
    });
    if (registeredOk) {
      uniqueAccountsCreated.add(1);
    }

    // Reaproveitamento de token se o cadastro já retornar token; senão usa o token do setup()
    const userToken = registerRes.json('token') || setupData.token;
    const userHeaders = {
      'Content-Type': 'application/json',
      ...(userToken ? { Authorization: `Bearer ${userToken}` } : {}),
    };

    // 3. Adiciona item ao carrinho reaproveitando productId e token
    const addCartRes = http.post(
      `${CONFIG.baseUrl}/cart/items`,
      JSON.stringify({ productId: firstProductId, quantity: 1 }),
      { headers: userHeaders },
    );
    trackSlo(addCartRes);

    check(addCartRes, {
      'POST /cart/items status 200/201': (r) => r.status === 200 || r.status === 201,
    });

    // 4. Cria pedido e mede latência específica com Trend customizada
    const orderRes = http.post(`${CONFIG.baseUrl}/orders`, null, { headers: userHeaders });
    orderCreationDuration.add(orderRes.timings.duration);
    trackSlo(orderRes);

    check(orderRes, {
      'POST /orders status 200/201': (r) => r.status === 200 || r.status === 201,
    });

    // Consulta carrinho/status usando header autenticado
    const statusRes = http.get(`${CONFIG.baseUrl}/status`, { headers: authHeaders });
    trackSlo(statusRes);

    // Think time simulando pausa do usuário entre passos
    sleep(1);
  });
}
