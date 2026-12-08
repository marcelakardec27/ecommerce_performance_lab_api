import { Counter, Rate, Trend } from 'k6/metrics';

// Tempo específico da criação de pedido (POST /orders) em ms
export const orderCreationDuration = new Trend('custom_order_creation_duration_ms', true);

// Quantidade de contas únicas criadas via POST /auth/register
export const uniqueAccountsCreated = new Counter('custom_unique_accounts_created');

// Taxa de requisições que ultrapassaram o SLO de 400 ms
export const sloViolationRate = new Rate('custom_slo_violation_rate');
