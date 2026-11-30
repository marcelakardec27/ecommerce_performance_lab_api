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
    open_throughput_scenario: {
      executor: 'constant-arrival-rate',
      rate: 10,
      timeUnit: '1s',
      duration: '45s',
      preAllocatedVUs: 5,
      maxVUs: 30,
      startTime: '5s',
      exec: 'openScenario',
    },
  },
  thresholds: {
    // SLO principal: até 400 ms (p95)
    http_req_duration: [`p(95)<=${CONFIG.sloLatencyMs}`],
    http_req_failed: ['rate<0.05'],
    custom_order_creation_duration_ms: [`p(95)<=${CONFIG.sloLatencyMs}`],
    custom_slo_violation_rate: ['rate<0.25'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)'],
};

export function closedScenario(setupData) {
  runClosedModel(setupData, sharedFilters);
}

export function openScenario() {
  runOpenModel(sharedFilters);
}

function fmt(value, digits = 1) {
  return value === null || value === undefined ? '-' : Number(value).toFixed(digits);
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
    `Aceite: p(95) <= ${CONFIG.sloLatencyMs} ms, http_req_failed < 5%, custom_slo_violation_rate < 25%`,
    `BASE_URL: ${CONFIG.baseUrl}`,
    '',
    `http_req_duration p95: ${fmt(duration['p(95)'])} ms (max ${fmt(duration.max)} ms)`,
    `http_req_failed: ${fmt(failed === null ? null : failed * 100, 2)}%`,
    `custom_order_creation_duration_ms p95: ${fmt(order['p(95)'])} ms`,
    `custom_slo_violation_rate: ${fmt(violation === null ? null : violation * 100, 2)}%`,
    `custom_unique_accounts_created: ${accounts}`,
  ];

  const slow = [];
  if (duration['p(95)'] > CONFIG.sloLatencyMs) {
    slow.push(`http_req_duration p95 ${fmt(duration['p(95)'])} ms`);
  }
  if (order['p(95)'] > CONFIG.sloLatencyMs) {
    slow.push(`POST /orders p95 ${fmt(order['p(95)'])} ms`);
  }
  lines.push('');
  lines.push(`Acima de ${CONFIG.sloLatencyMs} ms:`);
  lines.push(slow.length ? slow.map((item) => `- ${item}`).join('\n') : 'nenhum');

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
      },
      null,
      2,
    ),
    'results/achados.txt': text,
  };
}
