begin;
alter table public.documentos_comerciales add column comando_registro jsonb;
create or replace function public.registrar_comprobante_movimientos(p_id uuid,p_datos jsonb,p_lineas jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare previo public.documentos_comerciales%rowtype; l record; fisica numeric; total numeric;
begin
 if not public.perfil_activo() then raise exception 'Se requiere perfil activo'; end if;
 if p_id is null then raise exception 'Falta identificador'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,3));
 select * into previo from documentos_comerciales where id=p_id;
 if found then
  if previo.creado_por<>auth.uid() then raise exception 'Identificador utilizado'; end if;
  if previo.comando_registro is distinct from jsonb_build_object('datos',p_datos,'lineas',p_lineas) then raise exception 'El identificador pertenece a otra solicitud; no cambie datos al reintentar'; end if;
  return previo.id;
 end if;
 total:=(p_datos->>'total_declarado')::numeric;
 if total is null or total<0 or total in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) or total<>round(total,2) then raise exception 'Indique total válido con dos decimales'; end if;
 perform crear_documento_comercial(p_id,p_datos,p_lineas);
 update documentos_comerciales set total_declarado=total,comando_registro=jsonb_build_object('datos',p_datos,'lineas',p_lineas) where id=p_id;
 for l in select dl.id,dl.cantidad, j.value from documento_lineas dl join jsonb_array_elements(p_lineas) j on (j.value->>'id_producto')::uuid=dl.id_producto where dl.id_documento=p_id order by dl.id_producto loop
  fisica:=coalesce((l.value->>'cantidad_fisica')::numeric,l.cantidad);
  if fisica is null or fisica<=0 or fisica>l.cantidad or fisica<>round(fisica,2) or fisica in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then raise exception 'Cantidad física inválida'; end if;
  perform confirmar_linea_documento(l.id,fisica,gen_random_uuid());
 end loop;
 return p_id;
end; $$;

commit;
