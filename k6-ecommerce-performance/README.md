# k6 — E-commerce Performance

Teste de performance da [E-commerce Performance Lab API](../README.md). Dois modelos de carga correm contra `http://localhost:3000`. O SLO é **p(95) ≤ 400 ms**. Os thresholds aceitam até 5% de `http_req_failed` e até 25% de respostas acima do SLO.

## Executar

Na pasta da API:

```bash
npm install
npm start
```

Noutra shell, nesta pasta:

```bash
k6 run src/main.js
```

Variáveis úteis:

```bash
k6 run -e BASE_URL=http://localhost:3000 -e SLO_MS=400 -e AUTH_EMAIL=admin@ecommerce.local -e AUTH_PASSWORD=123456 src/main.js
```

| Variável | Omissão | Efeito |
|---|---|---|
| `BASE_URL` | `http://localhost:3000` | `CONFIG.baseUrl` |
| `AUTH_EMAIL` | `admin@ecommerce.local` | `CONFIG.authEmail` |
| `AUTH_PASSWORD` | `123456` | `CONFIG.authPassword` |
| `SLO_MS` | `400` | `CONFIG.sloLatencyMs`, limite do p(95) |

O k6 termina com **exit 99** quando um threshold quebra. Nesta API isso é esperado: a carga faz o `POST /orders` falhar. No fim, o `handleSummary` grava `results/achados.txt` e `results/achados.json`. A pasta `results/` já existe; o k6 não a cria sozinho.

## Estrutura

```
k6-ecommerce-performance/
├── data/
│   └── categories.json          # Massa externa para Data Driven Test via SharedArray
├── src/
│   ├── config/
│   │   └── env.js               # Variáveis de ambiente (__ENV) e SLO (400 ms)
│   ├── metrics/
│   │   └── customMetrics.js     # Métricas customizadas (Trend, Counter, Rate)
│   ├── utils/
│   │   └── dataGenerator.js     # Geração dinâmica de dados únicos (sem repetição)
│   ├── scenarios/
│   │   ├── closedModel.js       # Modelo fechado (VUs + stages + sleep + fluxo autenticado)
│   │   └── openModel.js         # Modelo aberto (throughput / constant-arrival-rate)
│   └── main.js                  # options, setup(), SharedArray e thresholds
└── README.md
```

## Os 13 conceitos

| # | Conceito | Onde está |
|---|---|---|
| 1 | Módulos ES. O `main.js` só orquestra. | `src/main.js` e a pasta `src/` |
| 2 | Think time com `sleep(1)` no fim da jornada fechada. | `src/scenarios/closedModel.js` |
| 3 | Métricas customizadas: `Trend` do `POST /orders`, `Counter` de contas criadas e `Rate` de violações do SLO. | `src/metrics/customMetrics.js` |
| 4 | `summaryTrendStats`: avg, min, med, max, p(90), p(95). | `options` em `src/main.js` |
| 5 | `handleSummary` escreve o relatório de achados. | `src/main.js` |
| 6 | Variáveis de ambiente com `__ENV`. | `src/config/env.js` |
| 7 | `check` valida o status e não aborta o VU. | `closedModel.js` e `openModel.js` |
| 8 | Thresholds: p(95) ≤ 400 ms, `http_req_failed` &lt; 5%, violação de SLO &lt; 25%. Exit 99 se falharem. | `options` em `src/main.js` |
| 9 | Correlação: o token devolvido no login segue no header `Authorization`. | `src/scenarios/closedModel.js` |
| 10 | `group` junta catálogo, cadastro, carrinho e pedido no modelo fechado. | `closedModel.js` |
| 11 | Stages do modelo fechado: 15 s até 10 VUs, 30 s de patamar, 15 s até 0. | `options` em `src/main.js` |
| 12 | Dois cenários em simultâneo, cada um com a sua função `exec`. | `options.scenarios` em `src/main.js` |
| 13 | `SharedArray` com `data/categories.json` (`category`, `q`, `minPrice`, `maxPrice`). | `src/main.js` |

O `setup()` corre uma vez, antes dos VUs, e faz login com `CONFIG.authEmail` / `CONFIG.authPassword`. O token volta em `setupData.token`. A massa de `categories.json` fica no `SharedArray`. Cada linha alimenta a listagem e a busca: `Computers`/`notebook` (500–5000), `Electronics`/`phone` (100–3000) e `Accessories`/`mouse` (20–500).

O modelo fechado, num único grupo, lista produtos com o filtro partilhado, regista uma conta única, põe o primeiro produto no carrinho, cria o pedido e consulta `/status`. O `POST /auth/register` desta API devolve o utilizador sem token, por isso o carrinho e o pedido usam o token do `setup()`. `custom_unique_accounts_created` sobe quando o registo devolve 200 ou 201. `custom_order_creation_duration_ms` mede o `POST /orders`. Cada resposta acima de `CONFIG.sloLatencyMs` conta em `custom_slo_violation_rate`. O `sleep(1)` é o think time. O modelo aberto começa 5 s depois, sem `sleep`: 10 `GET /search/products` por segundo, durante 45 s, com `q`, `category`, `minPrice` e `maxPrice` da linha da vez (`__ITER`).

## Achados face ao SLO

O SLO é latência até **400 ms**. A execução de 30/11/2026, com a API em `http://localhost:3000`, terminou com **exit 99**.

O teste reconhece cada caso assim:

| O que procura | Onde | Como marca |
|---|---|---|
| Listagem acima de 400 ms | `closedModel.js` | O `check` chama-se `GET /products dentro do SLO (<=400ms)`. Passa quando `r.timings.duration <= CONFIG.sloLatencyMs`. |
| Busca acima de 400 ms | `openModel.js` | O `check` chama-se `GET /search/products dentro do SLO (<=400ms)`, com a mesma comparação. |
| Qualquer resposta acima de 400 ms | `trackSlo()` e a busca | `sloViolationRate.add(true)` quando a duração passa de `CONFIG.sloLatencyMs`. A métrica é `custom_slo_violation_rate`. O threshold reprova se a taxa chegar a 25%. |
| Pedido lento | `closedModel.js` | `orderCreationDuration.add` grava `custom_order_creation_duration_ms`. O threshold olha o p(95) desta métrica, só do `POST /orders`. |
| Pedido com erro | `closedModel.js` | O `check` `POST /orders status 200/201` falha quando o status não é esse. O threshold `http_req_failed` reprova o teste se 5% ou mais dos pedidos HTTP falharem. Não diz o nome da rota. |
| Tempo de tudo junto | `src/main.js` | O threshold `http_req_duration` compara o p(95) de todas as rotas com `CONFIG.sloLatencyMs`. |

O `check` não aborta o VU e não parte o teste sozinho. O teste parte quando um threshold falha. O `handleSummary` escreve `results/achados.txt` e só lista uma métrica em "Acima de 400 ms" se o p(95) dela passar do limite. Na corrida completa essa lista ficou em **nenhum**, porque o p(95) misturado foi 212,6 ms.

O p(95) por rota não sai desse ficheiro. O nome da rota lenta sai do `check`. O tempo de cada uma foi medido à parte, na carga em que o perfil da API dispara:

| Endpoint | No teste | p(95) | Erros | SLO de 400 ms |
|---|---|---:|---:|---|
| `GET /products` | Modelo fechado | **814 ms** (máximo 2,51 s) | 0% | Acima |
| `GET /search/products` | Modelo aberto | **2,01 s** | 0% | Acima |
| `POST /orders` | Modelo fechado | 71,7 ms | a carga gera 503 | Dentro do tempo |
| `GET /orders` | Não entra neste script | 63 ms | **27%** | Dentro do tempo |

São dois endpoints acima do SLO de latência: a listagem e a busca. A listagem fica na casa dos 800 ms e algumas respostas chegam a 2,5 s. A busca fica estável em cerca de 2 s.

`POST /orders` responde depressa (p(95) 71,7 ms no cenário completo) e falha quando há muitos pedidos por segundo. No conjunto, **23,55%** das respostas falharam, acima do limite de 5%. Foram criadas 358 contas. Só 0,18% de todas as respostas passaram de 400 ms, porque a maioria das chamadas não é a listagem nem a busca. O perfil está em `../src/utils/performance.js`.
