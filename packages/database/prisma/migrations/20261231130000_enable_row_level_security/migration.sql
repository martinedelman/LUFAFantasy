-- La Data API de Supabase (clave anon) no debe leer ninguna tabla. Sin políticas y
-- sin FORCE: la app entra por Prisma como dueña de las tablas, que no pasa por RLS.
-- Toda tabla nueva tiene que activarlo en su migración (lo verifica rls.integration.test.ts).
DO $$
DECLARE
  target record;
BEGIN
  FOR target IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', current_schema(), target.tablename);
  END LOOP;
END $$;
