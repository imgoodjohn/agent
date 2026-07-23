import prisma from '../src/config/database';

async function main() {
  await prisma.$connect();

  // Use a wrapper function so the tsvector expression is immutable and can be indexed.
  await prisma.$executeRawUnsafe(`
    CREATE OR REPLACE FUNCTION product_fulltext_vector(p products)
    RETURNS tsvector
    LANGUAGE sql
    IMMUTABLE
    AS $$
      SELECT to_tsvector(
        'pg_catalog.simple'::regconfig,
        COALESCE(p.name, '') || ' ' ||
        COALESCE(p.description, '') || ' ' ||
        COALESCE(p.sku, '') || ' ' ||
        COALESCE(array_to_string(p.tags, ' '), '') || ' ' ||
        COALESCE(p.details::text, '')
      );
    $$;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS "products_fulltext_idx"
    ON "products"
    USING GIN (product_fulltext_vector(products));
  `);

  await prisma.$executeRawUnsafe(`ANALYZE "products";`);

  console.log('Full-text GIN index and immutable function created.');
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
