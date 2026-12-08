import { check } from 'k6';
import http from 'k6/http';
import { CONFIG } from '../config/env.js';
import { sloViolationRate } from '../metrics/customMetrics.js';

export function runOpenModel(sharedFilters) {
  const filter = sharedFilters[__ITER % sharedFilters.length];
  const searchUrl = `${CONFIG.baseUrl}/search/products?q=${encodeURIComponent(filter.q)}&category=${encodeURIComponent(filter.category)}&minPrice=${filter.minPrice}&maxPrice=${filter.maxPrice}`;

  const res = http.get(searchUrl, { tags: { name: 'get_search' } });
  sloViolationRate.add(res.timings.duration > CONFIG.sloLatencyMs);

  check(res, {
    'GET /search/products status 200': (r) => r.status === 200,
    'GET /search/products duracao da resposta <= 400ms': (r) => r.timings.duration <= CONFIG.sloLatencyMs,
  });
}
