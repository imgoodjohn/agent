import prisma from '../src/config/database';

export default async function globalTeardown() {
  await prisma.$disconnect();
  console.log('[global-teardown] Disconnected from database');
}
