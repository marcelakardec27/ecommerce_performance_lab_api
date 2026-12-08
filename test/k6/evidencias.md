# Evidência: endpoints acima do SLO

Execução de 08/12/2026, API em `http://localhost:3000`, pasta `test/k6`. O k6 terminou com **exit 99**. O relatório completo é [relatorio.html](relatorio.html). O resumo em texto é [results/achados.txt](results/achados.txt).

O SLO aceite para todos os endpoints é:

- duração **média** até **400 ms**
- taxa de **erros** até **1%** (status 0 ou ≥ 400 devolvido pela aplicação; o teste não envia pedidos inválidos de propósito)

Três endpoints passaram desses limites. Dois bastam para o bónus. Registo, login e carrinho ficaram em 0% de erro (239/239).

| Endpoint | Média | Limite | Erros | Limite | O que falha |
|---|---:|---:|---:|---:|---|
| `GET /search/products` | **1958,1 ms** | 400 ms | 0% | 1% | média |
| `GET /products` | **829,9 ms** | 400 ms | 0% | 1% | média |
| `POST /orders` | 56,2 ms | 400 ms | **89,54%** | 1% | erros |

O conjunto também passou dos dois limites: média **1381,9 ms** e erros **4,77%**.

## 1. GET /search/products — média 1958,1 ms

O modelo aberto chama esta rota a 70 iterações por segundo, durante 45 segundos. Cada iteração usa uma linha de `data/categories.json` (`q`, `category`, `minPrice`, `maxPrice`). A tag `name:get_search` isola a média desta rota.

```javascript
const filter = sharedFilters[__ITER % sharedFilters.length];
const searchUrl = `${CONFIG.baseUrl}/search/products?q=${encodeURIComponent(filter.q)}&category=${encodeURIComponent(filter.category)}&minPrice=${filter.minPrice}&maxPrice=${filter.maxPrice}`;

const res = http.get(searchUrl, { tags: { name: 'get_search' } });
```

Exemplo da primeira linha, tal como o k6 a monta:

```
GET http://localhost:3000/search/products?q=notebook&category=Computers&minPrice=500&maxPrice=5000
```

As outras duas linhas são `q=phone&category=Electronics&minPrice=100&maxPrice=3000` e `q=mouse&category=Accessories&minPrice=20&maxPrice=500`.

| Métrica | Resultado | Limite |
|---|---:|---:|
| `http_req_duration{name:get_search}` média | **1958,1 ms** | 400 ms |
| `http_req_failed{name:get_search}` | 0% | 1% |
| status 200 | 100% (3056/3056) | — |

O status continua 200. O que passa do SLO é a média. A API espera 2 s nesta rota quando o total de HTTP passa de 60 por segundo (`src/utils/performance.js`, perfil `abrupt-latency`).

## 2. GET /products — média 829,9 ms

O modelo fechado lista produtos com a mesma massa, antes de criar a conta.

```javascript
const listUrl = `${CONFIG.baseUrl}/products?category=${encodeURIComponent(filter.category)}&minPrice=${filter.minPrice}&maxPrice=${filter.maxPrice}&page=1&limit=10`;
const listRes = http.get(listUrl, { tags: { name: 'get_products' } });
```

Exemplo:

```
GET http://localhost:3000/products?category=Computers&minPrice=500&maxPrice=5000&page=1&limit=10
```

| Métrica | Resultado | Limite |
|---|---:|---:|
| `http_req_duration{name:get_products}` média | **829,9 ms** | 400 ms |
| `http_req_failed{name:get_products}` | 0% | 1% |
| status 200 | 100% (239/239) | — |

O status continua 200. A média passa de 400 ms porque, acima de 60 HTTP por segundo, esta rota espera 800 ms (perfil `gradual-latency`).

## 3. POST /orders — 89,54% de erros

Depois do login da conta criada na iteração, o teste envia o token dessa conta. O corpo vai vazio: o pedido usa o carrinho já preenchido. O `POST /cart/items` dessa mesma conta passou em 239/239, por isso o 503 não vem de carrinho vazio nem de pedido mal formado.

```javascript
const orderRes = http.post(`${CONFIG.baseUrl}/orders`, null, {
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${userToken}`,
  },
  tags: { name: 'post_orders' },
});
```

Exemplo:

```
POST http://localhost:3000/orders
Content-Type: application/json
Authorization: Bearer <token do POST /auth/login desta iteração>
```

| Métrica | Resultado | Limite |
|---|---:|---:|
| `http_req_duration{name:post_orders}` média | 56,2 ms | 400 ms |
| `http_req_failed{name:post_orders}` | **89,54%** | 1% |
| status 200/201 | 10,5% (25/239) | — |

A média cabe em 400 ms. A taxa de erros não cabe em 1%. Acima de cerca de 10 HTTP por segundo, a API responde 503 em cerca de 90% dos `POST /orders` (perfil `abrupt-errors`).

## 4. Print do web dashboard

Overview da mesma execução. A duração média do conjunto ficou em **1381,9 ms**, acima dos 400 ms, puxada pela busca e pela listagem.

![Web dashboard da execução de 08/12/2026. A duração média do conjunto passa de 400 ms.](prints/relatorio.png)

O ficheiro para entregar é `test/k6/relatorio.html`, gerado com:

```powershell
$env:K6_WEB_DASHBOARD="true"
$env:K6_WEB_DASHBOARD_EXPORT="relatorio.html"
$env:K6_WEB_DASHBOARD_PERIOD="2s"
k6 run -e BASE_URL=http://localhost:3000 src/main.js
```
