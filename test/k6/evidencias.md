# Evidência: GET /search/products acima do SLO

Execução de 08/12/2026, API em `http://localhost:3000`, pasta `test/k6`. O k6 terminou com **exit 99**. O relatório completo desta corrida é [relatorio.html](relatorio.html). O resumo em texto é [results/achados.txt](results/achados.txt).

O problema de latência está numa rota só. O status dessa rota continua 200. O que passa do limite é o tempo.

## 1. Endpoint

`GET /search/products`

O modelo aberto chama esta rota a 10 iterações por segundo, durante 45 segundos, sem think time. Cada iteração usa uma linha de `data/categories.json`.

## 2. Request

Trecho de `src/scenarios/openModel.js`. A URL leva `q`, `category`, `minPrice` e `maxPrice`. A tag `name:get_search` separa o p(95) desta rota do resto do teste.

```javascript
const filter = sharedFilters[__ITER % sharedFilters.length];
const searchUrl = `${CONFIG.baseUrl}/search/products?q=${encodeURIComponent(filter.q)}&category=${encodeURIComponent(filter.category)}&minPrice=${filter.minPrice}&maxPrice=${filter.maxPrice}`;

const res = http.get(searchUrl, { tags: { name: 'get_search' } });
```

Massa usada, uma linha por iteração:

| category | q | minPrice | maxPrice |
|---|---|---:|---:|
| Computers | notebook | 500 | 5000 |
| Electronics | phone | 100 | 3000 |
| Accessories | mouse | 20 | 500 |

Exemplo da primeira linha, tal como o k6 a monta:

```
GET http://localhost:3000/search/products?q=notebook&category=Computers&minPrice=500&maxPrice=5000
```

As outras duas linhas trocam só a query: `q=phone&category=Electronics&minPrice=100&maxPrice=3000` e `q=mouse&category=Accessories&minPrice=20&maxPrice=500`.

O threshold que olha para esta request está em `src/main.js`:

```javascript
'http_req_duration{name:get_search}': [`p(95)<=${CONFIG.sloLatencyMs}`],
```

`CONFIG.sloLatencyMs` é 400.

## 3. Métrica ao lado do limite

| O que foi medido | Resultado | Limite | Face ao limite |
|---|---:|---:|---|
| `http_req_duration{name:get_search}` p(95) | **2015,6 ms** | 400 ms | acima |
| máximo da busca | 2048,7 ms | 400 ms | acima |
| `GET /search/products` status 200 | 100% (444/444) | — | a rota responde |
| check de SLO da busca (`<=400 ms`) | 80,9% (359/444) | — | 85 respostas passaram de 400 ms |
| `http_req_duration` p(95) de todas as rotas | 228,2 ms | 400 ms | dentro |
| `GET /products` p(95) | 234,8 ms | 400 ms | dentro |
| `http_req_failed` | **12,15%** | 5% | acima |
| falhas do modelo fechado | **14,80%** | 5% | acima |
| falhas do modelo aberto (só a busca) | 0% | 5% | dentro |

A linha que o k6 escreveu no fim da execução:

```
time="2026-12-08T12:15:37Z" level=error msg="thresholds on metrics 'http_req_duration{name:get_search}, http_req_failed, http_req_failed{scenario:closed_vus_scenario}' have been crossed"
```

A busca explica o primeiro threshold. O p(95) de 2015,6 ms é o atraso de 2 s do perfil da API em `GET /search/products` quando o total de HTTP da API passa de 60 por segundo (`src/utils/performance.js`). O status fica 200, por isso o modelo aberto tem 0% de `http_req_failed`.

Os outros dois thresholds vêm do `POST /orders`: o p(95) do pedido foi 75,3 ms (dentro de 400 ms), mas o check de status passou só em 11,2% (38/340). Carrinho, registo e login passaram em 340/340. Essas falhas são o 503 do mesmo perfil, quando o total de HTTP passa de cerca de 10 por segundo.

## 4. Print do web dashboard

Overview da mesma execução. No gráfico **HTTP Request Duration** o p(95) sobe até **2,0 s** a partir de 12:15:00 e mantém-se nesse patamar enquanto a busca corre. O limite aceite é 400 ms.

![Web dashboard da execução de 08/12/2026. O p(95) da duração chega a 2,0 s.](prints/relatorio.png)

O ficheiro para entregar é `test/k6/relatorio.html`, gerado com:

```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="relatorio.html"
$env:K6_WEB_DASHBOARD_PERIOD="2s"
k6 run -e BASE_URL=http://localhost:3000 src/main.js
```
