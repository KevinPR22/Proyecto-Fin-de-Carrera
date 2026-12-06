-- Aplicar después de 002 y 003. Registro por almacén y revisión humana posterior.
begin;
alter table public.documentos_comerciales drop constraint documentos_comerciales_estado_check;
alter table public.documentos_comerciales add constraint documentos_comerciales_estado_check
 check (estado in ('REGISTRADO','VALIDADO','ANULADO'));
alter table public.documentos_comerciales alter column estado set default 'REGISTRADO';
-- VALIDADO se conserva para compatibilidad con registros de la versión anterior.
-- El estado de revisión nuevo se obtiene del historial, sin modificar el comprobante.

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

 if archivo is null or archivo not in (auth.uid()::text || '/' || p_id::text || '/comprobante.pdf', auth.uid()::text || '/' || p_id::text || '/comprobante.jpg', auth.uid()::text || '/' || p_id::text || '/comprobante.png') then

   raise exception 'Archivo de comprobante inválido';

 end if;

 if not exists (select 1 from storage.objects where bucket_id = 'comprobantes' and name = archivo) then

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

create or replace function public.validar_origen_comercial() returns trigger

language plpgsql security definer set search_path = public as $$

declare

 linea public.documento_lineas%rowtype;

 documento public.documentos_comerciales%rowtype;

 acumulado numeric;

begin

 if new.historico then

   raise exception 'Los nuevos movimientos no pueden marcarse como históricos';

 end if;

 if new.tipo not in ('ENTRADA', 'SALIDA') then return new; end if;

 select * into linea from public.documento_lineas where id = new.id_documento_linea;

 if not found then raise exception 'Seleccione una línea de comprobante válida'; end if;

 -- Todas las confirmaciones de un documento toman primero este bloqueo.

 select * into documento from public.documentos_comerciales where id = linea.id_documento for update;

 if documento.estado not in ('VALIDADO','REGISTRADO') or not public.puede_operar(documento.id_sucursal) then

   raise exception 'Comprobante anulado o sucursal sin permiso';

 end if;

 if new.id_producto <> linea.id_producto or new.id_sucursal <> documento.id_sucursal

   or new.tipo <> (case when documento.operacion = 'COMPRA' then 'ENTRADA' else 'SALIDA' end) then

   raise exception 'El movimiento no coincide con el comprobante';

 end if;

 if new.id_operacion is null then raise exception 'Falta el identificador de la operación'; end if;

 select coalesce(sum(cantidad),0) into acumulado from public.movimientos where id_documento_linea = linea.id;

 if acumulado + new.cantidad > linea.cantidad then

   raise exception 'La cantidad supera el saldo pendiente del comprobante';

 end if;

 if documento.operacion = 'COMPRA' then new.costo_unitario := linea.precio_unitario; end if;

 new.referencia := documento.tipo || ' ' || documento.serie || '-' || documento.numero || ' · ' || documento.id::text;

 return new;

end;

$$;

create or replace function public.confirmar_linea_documento(p_linea uuid, p_cantidad numeric, p_operacion uuid) returns uuid

language plpgsql security definer set search_path = public as $$

declare

 linea public.documento_lineas%rowtype;

 documento public.documentos_comerciales%rowtype;

 previo public.movimientos%rowtype;

 movimiento uuid;

begin

 if not public.perfil_activo() then raise exception 'Se requiere un perfil activo'; end if;

 if p_operacion is null or p_cantidad is null or p_cantidad in ('NaN'::numeric,'Infinity'::numeric,'-Infinity'::numeric) or p_cantidad <= 0 or p_cantidad <> round(p_cantidad,2) then

   raise exception 'Indique una cantidad positiva con hasta dos decimales';

 end if;

 select * into linea from public.documento_lineas where id = p_linea;

 if not found then raise exception 'Línea de comprobante inexistente'; end if;

 select * into documento from public.documentos_comerciales where id = linea.id_documento for update;

 if not public.puede_operar(documento.id_sucursal) then raise exception 'No tiene permiso en esta sucursal'; end if;

 -- Un mismo UUID serializa los reintentos, incluso si provienen de documentos distintos.

 perform pg_advisory_xact_lock(hashtextextended(p_operacion::text,1));

 select * into previo from public.movimientos where id_operacion = p_operacion;

 if found then

   if previo.id_documento_linea <> p_linea or previo.cantidad <> p_cantidad or previo.id_usuario <> auth.uid() then

     raise exception 'El identificador ya pertenece a otra operación';

   end if;

   return previo.id;

 end if;

 if documento.estado not in ('VALIDADO','REGISTRADO') then raise exception 'El comprobante está anulado'; end if;

 if not exists(select 1 from public.sucursales where id=documento.id_sucursal and activo)

   or not exists(select 1 from public.productos where id=linea.id_producto and activo) then

   raise exception 'Producto o sucursal inactivos';

 end if;

 insert into public.movimientos (id_producto,id_sucursal,tipo,cantidad,costo_unitario,id_documento_linea,id_operacion)

 values (linea.id_producto,documento.id_sucursal,

   case when documento.operacion = 'COMPRA' then 'ENTRADA' else 'SALIDA' end,

   p_cantidad,linea.precio_unitario,p_linea,p_operacion)

 returning id into movimiento;

 return movimiento;

end;

$$;

create or replace function public.anular_documento_comercial(p_documento uuid, p_motivo text) returns void

language plpgsql security definer set search_path = public as $$

begin

 if not public.es_gerente() then raise exception 'Solo el gerente anula comprobantes'; end if;

 if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Indique el motivo de anulación'; end if;

 perform 1 from public.documentos_comerciales where id=p_documento and estado in ('VALIDADO','REGISTRADO') for update;

 if not found then raise exception 'Comprobante inexistente o ya anulado'; end if;

 if exists(select 1 from public.movimientos m join public.documento_lineas l on l.id=m.id_documento_linea where l.id_documento=p_documento) then

   raise exception 'El comprobante tiene movimientos. Requiere regularización documentada';

 end if;

 update public.documentos_comerciales set estado='ANULADO',motivo_anulacion=trim(p_motivo),

   anulado_por=auth.uid(),anulado_en=now() where id=p_documento;

end;

$$;

create table public.documento_revisiones (
 id uuid primary key,
 id_documento uuid not null references public.documentos_comerciales(id),
 resultado text not null check (resultado in ('CONFORME','OBSERVADO')),
 comentario text not null check (length(trim(comentario)) between 5 and 2000),
 revisado_por uuid not null default auth.uid() references public.perfiles(id),
 revisado_en timestamptz not null default now(),
 cantidad_movimientos integer not null check (cantidad_movimientos >= 0),
 detalle jsonb not null
);
create index idx_revision_documento on public.documento_revisiones(id_documento,revisado_en);
alter table public.documento_revisiones enable row level security;
create policy "consulta revisiones" on public.documento_revisiones for select to authenticated
 using (public.perfil_activo());
revoke all on public.documento_revisiones from anon;
revoke insert,update,delete on public.documento_revisiones from authenticated;
grant select on public.documento_revisiones to authenticated;

create function public.revisar_documento_comercial(p_id uuid,p_documento uuid,p_resultado text,p_comentario text,p_movimientos integer)
returns uuid language plpgsql security definer set search_path=public as $$
declare
 documento public.documentos_comerciales%rowtype;
 previo public.documento_revisiones%rowtype;
 detalle_revision jsonb;
 total_movimientos integer;
begin
 if not public.es_gerente() then raise exception 'Solo el gerente revisa comprobantes'; end if;
 if p_id is null or p_resultado is null or p_resultado not in ('CONFORME','OBSERVADO')
 or length(trim(coalesce(p_comentario,''))) not between 5 and 2000 then
   raise exception 'Indique resultado y comentario de revisión (5 a 2000 caracteres)';
 end if;
 select * into documento from public.documentos_comerciales where id=p_documento for update;
 if not found or documento.estado='ANULADO' then raise exception 'Comprobante inexistente o anulado'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,2));
 select * into previo from public.documento_revisiones where id=p_id;
 if found then
   if previo.id_documento<>p_documento or previo.resultado<>p_resultado
   or previo.comentario<>trim(p_comentario) or previo.revisado_por<>auth.uid() then
     raise exception 'El identificador ya pertenece a otra revisión';
   end if;
   return previo.id;
 end if;
 select count(*)::integer into total_movimientos from public.movimientos m
 join public.documento_lineas l on l.id=m.id_documento_linea where l.id_documento=p_documento;
 if p_movimientos is null or p_movimientos<>total_movimientos then
   raise exception 'Hay nuevos movimientos. Actualice el documento antes de guardar';
 end if;
 select jsonb_agg(jsonb_build_object('id_producto',l.id_producto,'documentado',l.cantidad,
   'registrado',coalesce((select sum(m.cantidad) from public.movimientos m where m.id_documento_linea=l.id),0)) order by l.id)
 into detalle_revision from public.documento_lineas l where l.id_documento=p_documento;
 insert into public.documento_revisiones(id,id_documento,resultado,comentario,cantidad_movimientos,detalle)
 values(p_id,p_documento,p_resultado,trim(p_comentario),total_movimientos,coalesce(detalle_revision,'[]'::jsonb));
 return p_id;
end;
$$;
revoke all on function public.revisar_documento_comercial(uuid,uuid,text,text,integer) from public,anon;
grant execute on function public.revisar_documento_comercial(uuid,uuid,text,text,integer) to authenticated;

-- Cada persona carga en su propia carpeta; no puede apropiarse de un adjunto ajeno.
drop policy "gerente adjunta comprobantes" on storage.objects;
create policy "operador adjunta comprobantes" on storage.objects for insert to authenticated with check (
 bucket_id='comprobantes' and public.perfil_activo()
 and split_part(name,'/',1)=auth.uid()::text
 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/comprobante[.](pdf|jpg|png)$'
 and not exists(select 1 from public.documentos_comerciales d where d.archivo=name)
);
drop policy "consulta respaldo de documento" on storage.objects;
create policy "consulta respaldo de documento" on storage.objects for select to authenticated using (
 bucket_id='comprobantes' and public.perfil_activo() and (
 public.es_gerente() or split_part(name,'/',1)=auth.uid()::text
 or exists(select 1 from public.documentos_comerciales d where d.archivo=name))
);
commit;
