-- Instalaciones nuevas pueden no conceder privilegios por defecto.
-- Estas concesiones no sustituyen RLS ni habilitan escrituras libres al Kardex.
begin;
grant usage on schema public to authenticated;
grant select on public.sucursales, public.perfiles, public.categorias,
 public.productos, public.stock_minimo, public.ajustes, public.movimientos,
 public.documentos_comerciales, public.documento_lineas, public.documento_revisiones to authenticated;
grant insert, update on public.sucursales, public.productos, public.stock_minimo to authenticated;
grant delete on public.stock_minimo to authenticated;
grant insert on public.categorias, public.ajustes to authenticated;
grant update on public.perfiles to authenticated;
revoke insert, update, delete on public.movimientos, public.documentos_comerciales,
 public.documento_lineas, public.documento_revisiones from authenticated;
commit;
