// prisma.config.ts
import 'dotenv/config'; // Важно для чтения переменных из .env
import { definePrismaConfig } from 'prisma/config'; // Обратите внимание на импорт
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config'; // Импорт для PostgreSQL

export default definePrismaConfig({
  orm: ormConfig({
    contract: './src/prisma/contract.prisma', // Путь к вашему контракту
    db: {
      connection: process.env['DATABASE_URL']!, // Строка подключения из .env
    },
  }),
});