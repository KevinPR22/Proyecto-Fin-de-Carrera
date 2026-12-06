-- SOLO CONSULTA. Ejecutar antes de planificar una migración; no modifica datos.
select current_database() as base_actual,now() as instante;
select tablename from pg_tables where schemaname='public' order by tablename;
select codigo,activo from public.sucursales order by codigo;
select rol,activo,count(*) as perfiles from public.perfiles group by rol,activo;
select tipo,count(*) as movimientos,sum(cantidad) as cantidad from public.movimientos group by tipo;
select p.codigo as producto,s.codigo as almacen,public.stock_actual(p.id,s.id) as stock,public.costo_promedio(p.id,s.id) as costo_promedio
from public.productos p cross join public.sucursales s order by p.codigo,s.codigo;
select to_regclass('public.documentos_comerciales') as comprobantes,to_regclass('public.documento_revisiones') as revisiones;
select table_name,column_name from information_schema.columns where table_schema='public' and column_name in ('historico','saldo_previo','comando_registro','total_declarado') order by table_name,column_name;
