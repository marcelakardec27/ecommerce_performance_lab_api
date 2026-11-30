# E-commerce Performance Lab API

API REST local para aulas de testes de performance com k6 e JMeter. A aplicação usa Node.js, Express e armazenamento exclusivamente em memória; não depende de banco de dados nem de serviços externos. Os dados iniciais são criados novamente a cada inicialização: 50 categorias, 100 utilizadores e 5000 produtos. As primeiras categorias são Electronics, Computers, Smartphones, Gaming, Books, Home, Sports, Audio, Kitchen e Fashion.

## Requisitos e instalação

- Node.js 18 ou superior e npm.

Na pasta do projeto:

```bash
npm install
npm start
```

O serviço inicia em `http://localhost:3000`. A variável `PORT` muda a porta. Para desenvolvimento com reinício automático: `npm run dev`.

## Usuário de demonstração e autenticação

Credenciais: `admin@ecommerce.local` / `123456`.

```bash
curl -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" -d '{"email":"admin@ecommerce.local","password":"123456"}'
```

A resposta inclui `token` e `user`. Envie o token nas rotas protegidas usando `Authorization: Bearer <token>`. `POST /auth/register` cria uma conta e responde 201 com `user`, sem token.

## Endpoints

| Método | Rota | Acesso |
|---|---|---|
| GET | `/status` | Público |
| POST | `/auth/register` | Público |
| POST | `/auth/login` | Público |
| GET | `/auth/me` | JWT |
| GET, POST | `/categories` | POST exige JWT |
| GET | `/categories/:id` | Público |
| GET, POST | `/products` | POST exige JWT |
| GET, PATCH, DELETE | `/products/:id` | PATCH/DELETE exigem JWT |
| GET | `/products/:id/stock` | Público |
| GET | `/search/products` | Público |
| GET, DELETE | `/cart` | JWT |
| POST | `/cart/items` | JWT |
| PATCH, DELETE | `/cart/items/:productId` | JWT |
| GET, POST | `/orders` | JWT |
| GET | `/orders/:id` | JWT |
| PATCH | `/orders/:id/status` | JWT |
| GET, PATCH | `/users/me` | JWT |

As listas de produtos aceitam `category`, `minPrice`, `maxPrice`, `search`, `page` e `limit`. A busca aceita `q`, `category`, `minPrice`, `maxPrice`, `page` e `limit`. `GET /orders` aceita filtro `status`.

## Exemplos

```bash
curl 'http://localhost:3000/products?category=Computers&minPrice=500&maxPrice=5000&page=1&limit=10'
curl 'http://localhost:3000/search/products?q=notebook&category=Computers&minPrice=1000&maxPrice=5000'
curl http://localhost:3000/status
curl http://localhost:3000/cart -H 'Authorization: Bearer SEU_TOKEN'
curl -X POST http://localhost:3000/cart/items -H 'Authorization: Bearer SEU_TOKEN' -H 'Content-Type: application/json' -d '{"productId":10,"quantity":2}'
curl -X POST http://localhost:3000/orders -H 'Authorization: Bearer SEU_TOKEN'
```

A primeira página de `GET /products`, sem filtros e com `limit=10`, tem esta forma: `{"items":[{"id":1,"name":"Notebook Pro 15 1","categoryId":1,"price":49.9,"stock":20,"createdAt":"..."}],"page":1,"limit":10,"total":5000,"totalPages":500}`. O `curl` com `category=Computers` devolve outra página, com outro total. Um pedido contém `id`, `userId`, `items`, `total`, `status` e `createdAt`.

## Swagger / OpenAPI

Abra [http://localhost:3000/api-docs](http://localhost:3000/api-docs). A especificação JSON fica em `/api-docs/openapi.json`. No Swagger UI, use **Authorize** e informe o JWT para explorar rotas protegidas.

## Por que algumas rotas ficam lentas ou falham

Isto é de propósito. A API conta todos os HTTP do último segundo, de qualquer rota (`src/services/requestRateMonitor.js`), e aplica um perfil (`src/utils/performance.js`). O limite é o total da API, não só a rota da tabela.

| Rota | O que acontece quando a carga sobe |
|---|---|
| `GET /products` | Até 30 req/s espera 50 ms; até 60, 200 ms; até 100, 800 ms; acima de 100, 2,5 s. |
| `GET /search/products` | Até 60 req/s espera 50 ms. Acima disso, espera 2 s. |
| `POST /orders` | Espera 50 ms. Acima de 10 req/s no total da API, cerca de 90% das respostas são 503. |
| `GET /orders` | Espera 50 ms. A percentagem de 503 é 0% até 30 req/s, 15% até 60, 30% até 100 e 80% acima disso. |

As outras rotas não têm este artifício.

## Teste de performance com k6

Na pasta `k6-ecommerce-performance`, com a API no ar:

```bash
k6 run -e BASE_URL=http://localhost:3000 src/main.js
```

Correm dois cenários ao mesmo tempo.

O modelo fechado sobe até 10 utilizadores virtuais, fica assim 30 segundos e desce. Cada um lista produtos, cria uma conta nova, põe um artigo no carrinho, faz o pedido, consulta `/status` e espera 1 segundo. O login do arranque usa `admin@ecommerce.local` / `123456`. Carrinho e pedido usam esse token, o mesmo para todos os VUs.

O modelo aberto começa 5 segundos depois e faz 10 buscas por segundo, durante 45 segundos, com os filtros de `k6-ecommerce-performance/data/categories.json`. `Computers` e `Electronics` existem no seed. `Accessories` não: essa linha volta vazia, e o atraso do perfil corre na mesma, antes do filtro.

O aceite é p(95) até 400 ms no conjunto e no `POST /orders`, menos de 5% de respostas HTTP falhadas e menos de 25% de respostas acima de 400 ms. Se algum limite partir, o k6 termina com **exit 99**. O resumo fica em `k6-ecommerce-performance/results/achados.txt` e `achados.json`.

Na validação de 30/11/2026 o teste terminou com exit 99. O p(95) geral foi 212,6 ms e o do pedido 71,7 ms. O que reprovou foi a taxa de falhas: **23,55%**. Parte é 503 do perfil de `POST /orders`. Outra parte é 400 ou 409, porque o carrinho do admin é partilhado.

O script aponta a rota pelo nome do `check`: `GET /products dentro do SLO (<=400ms)` no modelo fechado e `GET /search/products dentro do SLO (<=400ms)` no modelo aberto. Os dois comparam a duração com 400 ms. O `achados.txt` desta corrida não separa esses p(95): o valor misturado ficou em 212,6 ms. Numa medição à parte, com req/s suficientes para o perfil mudar de patamar, a listagem ficou com p(95) de 814 ms e a busca com 2,01 s. O passo a passo dos checks está no README dessa pasta.

## Testes automatizados

```bash
npm test
```

Os testes usam Jest e Supertest e executam localmente sem serviços externos.
