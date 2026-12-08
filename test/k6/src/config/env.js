// Item 6 — variáveis de ambiente (__ENV), passadas na linha de comando:
// k6 run -e BASE_URL=http://localhost:3000 -e SLO_MS=400 -e AUTH_EMAIL=admin@ecommerce.local src/main.js
export const CONFIG = {
  baseUrl: __ENV.BASE_URL || 'http://localhost:3000',
  authEmail: __ENV.AUTH_EMAIL || 'admin@ecommerce.local',
  authPassword: __ENV.AUTH_PASSWORD || '123456',
  sloLatencyMs: Number(__ENV.SLO_MS || 400),
};
