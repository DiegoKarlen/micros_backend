# database

MySQL 8 local para desarrollar MICROS 2.0.

## Levantar la base

```bash
cp .env.example .env        # y cambiar la contraseña
docker compose up -d
```

Queda en `localhost:3308` (el 3307 lo usa la versión 1, así pueden correr las dos a la vez).

## Comandos útiles

- `docker compose ps`: ver si está arriba y sana.
- `docker compose down`: apagarla (los datos quedan en el volumen `micros2-mysql-data`).
- `docker compose down -v`: apagarla **y borrar los datos**. Solo en desarrollo.

## Qué viene después

El esquema (Prisma), las migraciones y los datos de ejemplo llegan en la Fase 2, a partir del documento 7 (`../../documentacion/7 · Modelo de datos.md`).
