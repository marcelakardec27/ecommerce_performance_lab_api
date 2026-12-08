// E-mail irrepetível por instante, VU, iteração e aleatório, para o POST /auth/register
// não esbarrar em 409 numa segunda execução com a API ainda em memória.
export function generateUniqueUser(vuId, iter) {
  const uniqueId = `${Date.now()}_${vuId}_${iter}_${Math.floor(Math.random() * 100000)}`;
  return {
    name: `QA User ${uniqueId}`,
    email: `qa_${uniqueId}@ecommerce.local`,
    password: 'Password123!',
  };
}
