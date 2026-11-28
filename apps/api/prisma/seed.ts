import argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Role } from '../src/generated/prisma/client.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required to seed the database.');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });

try {
  const departmentNames = ['Engineering', 'Marketing', 'Operations', 'Human Resources'];
  const departments = await Promise.all(departmentNames.map((name) => prisma.department.upsert({ where: { name }, create: { name }, update: { active: true } })));
  const email = process.env.INITIAL_ADMIN_EMAIL ?? 'admin@kode.local';
  const password = process.env.INITIAL_ADMIN_PASSWORD ?? 'ChangeMeAdminPassword!2026';
  const name = process.env.INITIAL_ADMIN_NAME ?? 'Portal Administrator';
  await prisma.user.upsert({ where: { email }, create: { email, name, passwordHash: await argon2.hash(password, { type: argon2.argon2id }), role: Role.ADMIN }, update: { name, active: true } });
  console.info(`Seed complete: ${departments.length} departments and initial Admin ${email}`);
} finally {
  await prisma.$disconnect();
}
