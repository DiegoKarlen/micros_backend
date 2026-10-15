# micros_backend

API de la app de ubicación de micros escolares. Node 20+, Express 5, TypeScript, Prisma (MySQL 8), Zod y Socket.IO.

## Uso

```bash
cp .env.example .env
npm install
npm run dev
```

Scripts: `npm run lint`, `npm test`, `npm run build`, `npm start`.

Endpoint de prueba: `GET /health`.

## Estructura

- `src/controllers`, `src/routes`, `src/middleware`, `src/services`, `src/utils`
- `tests`: tests unitarios y de integración (Jest + Supertest)
- `e2e`: tests de punta a punta
