import { SharedArray } from 'k6/data';
import http from 'k6/http';
import { CONFIG } from './config/env.js';
import { runClosedModel } from './scenarios/closedModel.js';
import { runOpenModel } from './scenarios/openModel.js';

// Leitura de massa externa via SharedArray (Data Driven Test).
// O open() é relativo a este ficheiro: src/main.js -> ../data/categories.json.
const sharedFilters = new SharedArray('productFilters', function () {
  return JSON.parse(open('../data/categories.json'));
});

// Executado uma única vez no início para autenticar e obter o token JWT
export function setup() {
  const loginRes = http.post(
    `${CONFIG.baseUrl}/auth/login`,
    JSON.stringify({
      email: CONFIG.authEmail,
      password: CONFIG.authPassword,
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );

  const token = loginRes.json('token') || '';
  if (!token) {
    throw new Error('setup não obteve token. Confirme a API e AUTH_EMAIL/AUTH_PASSWORD.');
  }
  return { token };
}

export const options = {
  scenarios: {
    // Modelo fechado: carga controlada por quantidade de VUs com ramp-up e ramp-down
    closed_vus_scenario: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '15s', target: 10 },
        { duration: '30s', target: 10 },
        { duration: '15s', target: 0 },
      ],
      gracefulRampDown: '10s',
      exec: 'closedScenario',
    },
    // Modelo aberto: carga baseada em taxa de chegada / throughput (iterações por segundo)
    // 70 chegadas/s mantêm o total da API acima de 60/s, ponto em que
    // GET /search/products passa a esperar 2 s. A média da rota fica acima de 400 ms.
    open_throughput_scenario: {
      executor: 'constant-arrival-rate',
      rate: 70,
      timeUnit: '1s',
      duration: '45s',
      preAllocatedVUs: 50,
      maxVUs: 200,
      startTime: '5s',
      exec: 'openScenario',
    },
  },
  thresholds: {
    // SLO do enunciado: duração média <= 400 ms e taxa de erros <= 1%.
    http_req_duration: [`avg<=${CONFIG.sloLatencyMs}`],
    'http_req_duration{name:get_products}': [`avg<=${CONFIG.sloLatencyMs}`],
    'http_req_duration{name:get_search}': [`avg<=${CONFIG.sloLatencyMs}`],
    'http_req_duration{name:post_orders}': [`avg<=${CONFIG.sloLatencyMs}`],
    http_req_failed: ['rate<=0.01'],
    'http_req_failed{name:get_products}': ['rate<=0.01'],
    'http_req_failed{name:get_search}': ['rate<=0.01'],
    'http_req_failed{name:post_orders}': ['rate<=0.01'],
    custom_order_creation_duration_ms: [`avg<=${CONFIG.sloLatencyMs}`],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)'],
};

export function closedScenario(setupData) {
  runClosedModel(setupData, sharedFilters);
}

export function openScenario() {
  runOpenModel(sharedFilters);
}

function collectEndpoints(metrics) {
  const byTag = new Map();
  for (const [name, metric] of Object.entries(metrics)) {
    const match = name.match(/\{name:([^}]+)\}/);
    if (!match || !metric.values) continue;
    const tag = match[1];
    if (!byTag.has(tag)) byTag.set(tag, { tag, avg: null, errorRate: null });
    const entry = byTag.get(tag);
    if (name.startsWith('http_req_duration') && metric.values.avg !== undefined) {
      entry.avg = metric.values.avg;
    }
    if (name.startsWith('http_req_failed') && metric.values.rate !== undefined) {
      entry.errorRate = metric.values.rate;
    }
  }
  return Array.from(byTag.values());
}

function fmt(value, digits = 1) {
  return value === null || value === undefined ? '-' : Number(value).toFixed(digits);
}

function collectChecks(group, acc = []) {
  if (!group) return acc;
  for (const item of group.checks || []) acc.push(item);
  const children = Array.isArray(group.groups) ? group.groups : Object.values(group.groups || {});
  for (const child of children) collectChecks(child, acc);
  return acc;
}

function render(data) {
  const duration = data.metrics.http_req_duration ? data.metrics.http_req_duration.values : {};
  const failed = data.metrics.http_req_failed ? data.metrics.http_req_failed.values.rate : null;
  const order = data.metrics.custom_order_creation_duration_ms
    ? data.metrics.custom_order_creation_duration_ms.values
    : {};
  const violation = data.metrics.custom_slo_violation_rate
    ? data.metrics.custom_slo_violation_rate.values.rate
    : null;
  const accounts = data.metrics.custom_unique_accounts_created
    ? data.metrics.custom_unique_accounts_created.values.count
    : 0;

  const lines = [
    'Achados face ao SLO',
    `Aceite: duracao media <= ${CONFIG.sloLatencyMs} ms e taxa de erros <= 1%`,
    `BASE_URL: ${CONFIG.baseUrl}`,
    '',
    `http_req_duration media: ${fmt(duration.avg)} ms (p95 ${fmt(duration['p(95)'])} ms, max ${fmt(duration.max)} ms)`,
    `http_req_failed: ${fmt(failed === null ? null : failed * 100, 2)}%`,
    `custom_order_creation_duration_ms media: ${fmt(order.avg)} ms`,
    `custom_slo_violation_rate: ${fmt(violation === null ? null : violation * 100, 2)}%`,
    `custom_unique_accounts_created: ${accounts}`,
  ];

  const endpoints = collectEndpoints(data.metrics);
  lines.push('');
  lines.push('Por endpoint (tag name): media e taxa de erros');
  for (const item of endpoints) {
    lines.push(`- ${item.tag}: media ${fmt(item.avg)} ms, erros ${fmt(item.errorRate === null ? null : item.errorRate * 100, 2)}%`);
  }

  const checks = collectChecks(data.root_group);
  if (checks.length) {
    lines.push('');
    lines.push('Checks:');
    for (const item of checks) {
      const total = item.passes + item.fails;
      const rate = total ? (item.passes / total) * 100 : 0;
      lines.push(`- ${item.name}: ${fmt(rate, 1)}% ok (${item.passes}/${total})`);
    }
  }

  const above = [];
  for (const item of endpoints) {
    if (item.avg > CONFIG.sloLatencyMs) {
      above.push(`${item.tag}: media ${fmt(item.avg)} ms (limite ${CONFIG.sloLatencyMs} ms)`);
    }
    if (item.errorRate > 0.01) {
      above.push(`${item.tag}: erros ${fmt(item.errorRate * 100, 2)}% (limite 1%)`);
    }
  }
  lines.push('');
  lines.push('Acima do SLO (media > 400 ms ou erros > 1%):');
  lines.push(above.length ? above.map((item) => `- ${item}`).join('\n') : 'nenhum');

  return `${lines.join('\n')}\n`;
}

export function handleSummary(data) {
  const text = render(data);
  return {
    stdout: text,
    'results/achados.json': JSON.stringify(
      {
        httpReqDuration: data.metrics.http_req_duration ? data.metrics.http_req_duration.values : {},
        httpReqFailed: data.metrics.http_req_failed ? data.metrics.http_req_failed.values : {},
        orderCreation: data.metrics.custom_order_creation_duration_ms
          ? data.metrics.custom_order_creation_duration_ms.values
          : {},
        sloViolationRate: data.metrics.custom_slo_violation_rate
          ? data.metrics.custom_slo_violation_rate.values
          : {},
        uniqueAccounts: data.metrics.custom_unique_accounts_created
          ? data.metrics.custom_unique_accounts_created.values.count
          : 0,
        endpoints: collectEndpoints(data.metrics),
      },
      null,
      2,
    ),
    'results/achados.txt': text,
  };
}
