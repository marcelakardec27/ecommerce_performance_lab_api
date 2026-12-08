# k6 — E-commerce Performance

Teste de performance da [E-commerce Performance Lab API](../../README.md). A pasta exigida pelo enunciado é `test/k6`. Dois modelos de carga correm contra `http://localhost:3000`. O SLO é **p(95) ≤ 400 ms**. Os thresholds aceitam até 5% de `http_req_failed` e até 25% de respostas acima do SLO.

## Executar

Na pasta da API:

```bash
npm install
npm start
```

Noutra shell, na pasta `test/k6`:

```bash
k6 run src/main.js
```

O HTML do web dashboard (entrega 2) sai no fim da mesma execução. No PowerShell, a partir de `test/k6`:

```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="relatorio.html"
$env:K6_WEB_DASHBOARD_PERIOD="2s"
k6 run src/main.js
```

O ficheiro `relatorio.html` fica nesta pasta. O gráfico entra no HTML porque o teste dura mais do que três vezes o período de 2 s. A prova do endpoint, da request e das métricas acima do limite está em [evidencias.md](evidencias.md).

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

O k6 termina com **exit 99** quando um threshold quebra. Nesta API isso é esperado: a busca passa de 400 ms e o `POST /orders` falha com 503. No fim, o `handleSummary` grava `results/achados.txt` e `results/achados.json`. A pasta `results/` já existe; o k6 não a cria sozinho.

## Estrutura

```
test/k6/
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
├── results/
│   ├── achados.txt
│   └── achados.json
├── relatorio.html               # Web dashboard exportado na execução
├── evidencias.md                # Endpoint, request e métricas acima do limite
├── prints/
│   └── relatorio.png            # Print do dashboard desta execução
└── README.md
```

## Os conceitos pedidos

| # | Conceito do enunciado | Onde está no código |
|---|---|---|
| 1 | Ramp-up e ramp-down (stages) | `closed_vus_scenario` em `src/main.js`: 15 s até 10 VUs, 30 s de patamar, 15 s até 0. `gracefulRampDown` dá mais 10 s para as iterações em curso terminarem |
| 2 | Think time (`sleep`) | `sleep(1)` no fim de `runClosedModel` em `src/scenarios/closedModel.js` |
| 3 | Checks | `check` de status e de SLO em `closedModel.js` e `openModel.js`. O `check` regista e o VU segue |
| 4 | Thresholds | `options.thresholds` em `src/main.js`: p(95) ≤ 400 ms no conjunto, em `get_products` e em `get_search`; `http_req_failed` &lt; 5% no total e em cada cenário; p(95) do pedido; violação de SLO &lt; 25%. Exit 99 se falharem |
| 5 | Geração dinâmica de dados únicos | `generateUniqueUser(__VU, __ITER)` em `src/utils/dataGenerator.js`. O e-mail junta instante, VU, iteração e um aleatório, para o `POST /auth/register` não repetir |
| 6 | Reaproveitamento de dados de outro pedido | O `id` do primeiro produto da listagem vai para o carrinho. O token do `POST /auth/login` dessa conta vai no `Authorization` do carrinho e do pedido. O token do `setup()` vai no `GET /status` |
| 7 | Variáveis de ambiente | `__ENV` em `src/config/env.js`: `BASE_URL`, `AUTH_EMAIL`, `AUTH_PASSWORD`, `SLO_MS` |
| 8 | SharedArray (massa externa, data driven) | `productFilters` em `src/main.js` lê `data/categories.json`. No modelo fechado a linha é `(__VU + __ITER) % length`; no aberto, `__ITER % length` |
| 9 | Função `setup` | `setup()` em `src/main.js` faz login uma vez, antes dos VUs. Sem token, o teste para. O valor volta em `setupData.token` |
| 10 | Métricas customizadas | `src/metrics/customMetrics.js`: `Trend` `custom_order_creation_duration_ms`, `Counter` `custom_unique_accounts_created`, `Rate` `custom_slo_violation_rate` |
| 11 | Modelo fechado (quantidade de VUs) | `executor: 'ramping-vus'` em `closed_vus_scenario`, função `closedScenario` |
| 12 | Modelo aberto (throughput) | `executor: 'constant-arrival-rate'`, 10 iterações por segundo, durante 45 s, função `openScenario`. Reserva 5 VUs (`preAllocatedVUs`) e pode subir até 30 (`maxVUs`) |
| 13 | Modularização | `main.js` só orquestra. Config, métricas, dados e os dois cenários estão em ficheiros próprios |

O script também usa `group` no fluxo fechado, `summaryTrendStats` (avg, min, med, max, p(90), p(95)) e `handleSummary`, que grava `results/achados.txt` e `results/achados.json`. Cada pedido HTTP leva a tag `name`, para o p(95) da listagem e o da busca aparecerem separados.

O `setup()` usa `CONFIG.authEmail` e `CONFIG.authPassword`. A massa de `categories.json` fica no `SharedArray`. Cada linha alimenta a listagem e a busca: `Computers`/`notebook` (500–5000), `Electronics`/`phone` (100–3000) e `Accessories`/`mouse` (20–500). `Accessories` não existe no seed da API. Quando a listagem vem vazia, o carrinho usa o produto `1`.

O modelo fechado, num único grupo, lista produtos com o filtro da linha `(__VU + __ITER) % length`, regista uma conta única e faz login com esse e-mail e senha. O carrinho e o pedido usam o token desse login, um por VU. O `POST /auth/register` não devolve token. `custom_unique_accounts_created` sobe quando o registo devolve 200 ou 201. `custom_order_creation_duration_ms` mede o `POST /orders`. Cada resposta acima de `CONFIG.sloLatencyMs` conta em `custom_slo_violation_rate`. O `sleep(1)` é o think time. O `GET /status` reaproveita o token do `setup()`. Ao descer para 0 VUs, `gracefulRampDown` espera 10 s pelas iterações que ainda estão no `sleep`. O modelo aberto começa 5 s depois, sem `sleep`: 10 `GET /search/products` por segundo, durante 45 s, com 5 VUs já reservados e teto de 30. A linha da vez é `__ITER % length`, com `q`, `category`, `minPrice` e `maxPrice`.

## Achados face ao SLO

O SLO é latência até **400 ms**. A execução de 08/12/2026, com a API em `http://localhost:3000`, o web dashboard exportado para `relatorio.html` e um token por VU, terminou com **exit 99**. O print e a request estão em [evidencias.md](evidencias.md).

O teste marca cada caso no próprio pedido:

| O que procura | Onde | Como marca |
|---|---|---|
| Listagem acima de 400 ms | `closedModel.js` | Tag `name:get_products` e o `check` `GET /products dentro do SLO (<=400ms)`. O threshold olha o p(95) dessa tag. |
| Busca acima de 400 ms | `openModel.js` | Tag `name:get_search` e o `check` `GET /search/products dentro do SLO (<=400ms)`. O threshold olha o p(95) dessa tag. |
| Qualquer resposta acima de 400 ms | `trackSlo()` | `custom_slo_violation_rate`. O threshold reprova a partir de 25%. |
| Pedido lento | `closedModel.js` | `custom_order_creation_duration_ms`, só do `POST /orders`. |
| Pedido com erro | `closedModel.js` | O `check` `POST /orders status 200/201`. O threshold `http_req_failed` do cenário fechado separa estas falhas das da busca. |
| Tempo de tudo junto | `src/main.js` | O threshold `http_req_duration` compara o p(95) de todas as rotas com 400 ms. |

O `check` regista e o VU segue. O teste termina com exit 99 quando um threshold falha. O `achados.txt` lista o p(95) de cada tag e a percentagem de cada `check`.

| O que foi medido | Resultado | Limite |
|---|---:|---|
| `http_req_duration` p(95) | 228,2 ms (máximo 2048,7 ms) | 400 ms |
| `GET /products` p(95) | 234,8 ms (máximo 815,2 ms) | 400 ms |
| `GET /search/products` p(95) | **2015,6 ms** | 400 ms |
| `POST /orders` p(95) | 75,3 ms | 400 ms |
| `http_req_failed` | **12,15%** | 5% |
| Falhas do modelo fechado | **14,80%** | 5% |
| Falhas do modelo aberto | 0% | 5% |
| Respostas acima de 400 ms | 3,50% | 25% |
| Contas criadas | 340 | — |

Nesta carga, a rota acima do SLO de latência é `GET /search/products`: p(95) de 2,02 s e 0% de erro de status. O `check` de SLO da busca passou em 80,9% (359/444). A listagem ficou com p(95) de 234,8 ms; o máximo foi 815,2 ms e 99,4% dos `check` de SLO passaram.

Registo, login e carrinho passaram a 100% (340/340). Cada VU entrou com a sua conta. O `POST /orders` continua rápido e o `check` de status passou em 11,2% (38/340). Com o carrinho a passar sempre, essas falhas são o 503 do perfil da API, quando o total de HTTP passa de cerca de 10 por segundo. O perfil está em `../../src/utils/performance.js`. O script não chama `GET /orders`.
