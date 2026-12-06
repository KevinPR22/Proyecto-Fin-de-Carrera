begin;
alter table public.documentos_comerciales alter column archivo drop not null;
alter table public.documentos_comerciales add column total_declarado numeric(16,2) check(total_declarado>=0 and total_declarado not in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric));
create table public.control_comprobantes(id boolean primary key default true check(id),umbral numeric(16,2) not null default 5000 check(umbral>0 and umbral not in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)));
insert into public.control_comprobantes values(true,5000);
alter table public.control_comprobantes enable row level security;
create policy "leer control" on public.control_comprobantes for select to authenticated using(public.perfil_activo());
create policy "gerente configura control" on public.control_comprobantes for update to authenticated using(public.es_gerente()) with check(public.es_gerente());
grant select,update on public.control_comprobantes to authenticated;
revoke all on public.control_comprobantes from anon;
create or replace function public.crear_documento_comercial(p_id uuid, p_datos jsonb, p_lineas jsonb) returns uuid

language plpgsql security definer set search_path = public as $$

declare

 sucursal uuid := (p_datos->>'id_sucursal')::uuid;

 archivo text := p_datos->>'archivo';

 linea jsonb;

begin

 if p_id is null then raise exception 'Falta el identificador del comprobante'; end if;

 if not public.perfil_activo() or not public.puede_operar(sucursal) then raise exception 'No tiene permiso para registrar comprobantes en esta sucursal'; end if;

 if not exists (select 1 from public.sucursales where id = sucursal and activo) then

   raise exception 'Seleccione una sucursal activa';

 end if;

 if (p_datos->>'emisor_documento') !~ '^[0-9]{11}$' then raise exception 'El emisor requiere RUC de 11 dígitos'; end if;

 if p_datos->>'operacion'='COMPRA' and trim(p_datos->>'tercero_documento') <> trim(p_datos->>'emisor_documento') then

   raise exception 'El proveedor debe coincidir con el emisor de la compra';

 end if;

 if coalesce((p_datos->>'verificado')::boolean,false) = false then

   raise exception 'Confirme que transcribió los datos del archivo adjunto';

 end if;

 if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not between 1 and 100 then

   raise exception 'El comprobante requiere entre 1 y 100 productos';

 end if;

 if archivo is not null and archivo not in (auth.uid()::text || '/' || p_id::text || '/comprobante.pdf', auth.uid()::text || '/' || p_id::text || '/comprobante.jpg', auth.uid()::text || '/' || p_id::text || '/comprobante.png') then

   raise exception 'Archivo de comprobante inválido';

 end if;

 if archivo is not null and not exists (select 1 from storage.objects where bucket_id = 'comprobantes' and name = archivo) then

   raise exception 'Adjunte primero el comprobante';

 end if;

 if (p_datos->>'fecha')::date > current_date then raise exception 'La fecha no puede ser futura'; end if;

 insert into public.documentos_comerciales

   (id,operacion,tipo,serie,numero,emisor_documento,tercero_nombre,tercero_documento,fecha,id_sucursal,archivo)

 values

   (p_id,p_datos->>'operacion',p_datos->>'tipo',upper(trim(p_datos->>'serie')),

    coalesce(nullif(ltrim(trim(p_datos->>'numero'),'0'),''),'0'),trim(p_datos->>'emisor_documento'),

    trim(p_datos->>'tercero_nombre'),trim(p_datos->>'tercero_documento'),

    (p_datos->>'fecha')::date,sucursal,archivo);

 for linea in select value from jsonb_array_elements(p_lineas) loop

   if not exists (select 1 from public.productos where id = (linea->>'id_producto')::uuid and activo) then

     raise exception 'Seleccione un producto activo';

   end if;

   if (linea->>'cantidad')::numeric in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric)

     or (linea->>'precio_unitario')::numeric in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then

     raise exception 'Cantidad y precio deben ser números finitos';

   end if;

   if (linea->>'cantidad')::numeric <> round((linea->>'cantidad')::numeric,2)

     or (linea->>'precio_unitario')::numeric <> round((linea->>'precio_unitario')::numeric,4) then

     raise exception 'Use hasta dos decimales en cantidad y cuatro en precio';

   end if;

   insert into public.documento_lineas (id_documento,id_producto,cantidad,precio_unitario)

     values (p_id,(linea->>'id_producto')::uuid,(linea->>'cantidad')::numeric,(linea->>'precio_unitario')::numeric);

 end loop;

 return p_id;

end;

$$;


create function public.registrar_comprobante_movimientos(p_id uuid,p_datos jsonb,p_lineas jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare previo public.documentos_comerciales%rowtype; l record; fisica numeric; total numeric;
begin
 if not public.perfil_activo() then raise exception 'Se requiere perfil activo'; end if;
 if p_id is null then raise exception 'Falta identificador'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,3));
 select * into previo from documentos_comerciales where id=p_id;
 if found then
  if previo.creado_por<>auth.uid() then raise exception 'Identificador utilizado'; end if;
  return previo.id;
 end if;
 total:=(p_datos->>'total_declarado')::numeric;
 if total is null or total<0 or total in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) or total<>round(total,2) then raise exception 'Indique total válido con dos decimales'; end if;
 perform crear_documento_comercial(p_id,p_datos,p_lineas);
 update documentos_comerciales set total_declarado=total where id=p_id;
 for l in select dl.id,dl.cantidad, j.value from documento_lineas dl join jsonb_array_elements(p_lineas) j on (j.value->>'id_producto')::uuid=dl.id_producto where dl.id_documento=p_id order by dl.id_producto loop
  fisica:=coalesce((l.value->>'cantidad_fisica')::numeric,l.cantidad);
  if fisica is null or fisica<=0 or fisica>l.cantidad or fisica<>round(fisica,2) or fisica in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) then raise exception 'Cantidad física inválida'; end if;
  perform confirmar_linea_documento(l.id,fisica,gen_random_uuid());
 end loop;
 return p_id;
end; $$;
revoke all on function public.registrar_comprobante_movimientos(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.registrar_comprobante_movimientos(uuid,jsonb,jsonb) to authenticated;
create view public.documento_alertas with(security_invoker=true) as
 select d.id,
 array_remove(array[
 case when d.archivo is null then 'Sin adjunto' end,
 case when d.total_declarado is null then 'Total pendiente' when abs(d.total_declarado-coalesce((select sum(l.cantidad*l.precio_unitario) from documento_lineas l where l.id_documento=d.id),0))>0.01 then 'El total no cuadra' end,
 case when greatest(coalesce(d.total_declarado,0),coalesce((select sum(l.cantidad*l.precio_unitario) from documento_lineas l where l.id_documento=d.id),0))>(select umbral from control_comprobantes where id) then 'Supera el umbral' end
 ],null) as motivos from documentos_comerciales d;
grant select on public.documento_alertas to authenticated;
commit;
