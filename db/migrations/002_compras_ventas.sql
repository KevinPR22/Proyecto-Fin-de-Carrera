-- Compras y ventas con comprobantes existentes. Aplicar después de 001.
begin;

create table public.documentos_comerciales (
 id uuid primary key,
 operacion text not null check (operacion in ('COMPRA', 'VENTA')),
 tipo text not null check (tipo in ('FACTURA', 'BOLETA')),
 serie text not null check (serie ~ '^[A-Z0-9]{1,8}$'),
 numero text not null check (numero ~ '^[0-9]{1,12}$'),
 emisor_documento text not null check (emisor_documento ~ '^([0-9]{8}|[0-9]{11})$'),
 tercero_nombre text not null check (length(trim(tercero_nombre)) between 2 and 180),
 tercero_documento text not null check (tercero_documento ~ '^([0-9]{8}|[0-9]{11})$'),
 fecha date not null,
 id_sucursal uuid not null references public.sucursales(id),
 moneda text not null default 'PEN' check (moneda = 'PEN'),
 archivo text not null unique,
 estado text not null default 'VALIDADO' check (estado in ('VALIDADO', 'ANULADO')),
 creado_por uuid not null default auth.uid() references public.perfiles(id),
 creado_en timestamptz not null default now(),
 anulado_por uuid references public.perfiles(id),
 anulado_en timestamptz,
 motivo_anulacion text,
 unique (emisor_documento, tipo, serie, numero)
);

create table public.documento_lineas (
 id uuid primary key default gen_random_uuid(),
 id_documento uuid not null references public.documentos_comerciales(id),
 id_producto uuid not null references public.productos(id),
 cantidad numeric(12,2) not null check (cantidad > 0),
 precio_unitario numeric(12,4) not null check (precio_unitario > 0),
 unique (id_documento, id_producto)
);

alter table public.movimientos
 add column id_documento_linea uuid references public.documento_lineas(id),
 add column id_operacion uuid unique,
 add column historico boolean not null default false;

-- Marca únicamente las filas existentes al aplicar la migración.
update public.movimientos set historico = true;
alter table public.movimientos add constraint movimiento_con_origen check (
 historico or tipo not in ('ENTRADA','SALIDA')
 or (id_documento_linea is not null and id_operacion is not null)
);
create index idx_lineas_documento on public.documento_lineas(id_documento);
create index idx_movimientos_documento on public.movimientos(id_documento_linea);
create index idx_documentos_sucursal on public.documentos_comerciales(id_sucursal, creado_en);

alter table public.documentos_comerciales enable row level security;
alter table public.documento_lineas enable row level security;
create policy "consulta documentos activos" on public.documentos_comerciales
 for select to authenticated using (public.perfil_activo());
create policy "consulta lineas activas" on public.documento_lineas
 for select to authenticated using (public.perfil_activo());
grant select on public.documentos_comerciales, public.documento_lineas to authenticated;
revoke all on public.documentos_comerciales, public.documento_lineas from anon;
revoke insert, update, delete on public.documentos_comerciales, public.documento_lineas from authenticated;

-- Serializa todas las operaciones que afectan al mismo producto y almacén,
-- incluidas transferencias y ajustes, antes del cálculo del saldo.
alter function public.stock_actual(uuid,uuid) volatile;
alter function public.costo_promedio(uuid,uuid) volatile;

create function public.bloquear_saldo_movimiento() returns trigger
language plpgsql security definer set search_path = public as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(new.id_producto::text || new.id_sucursal::text, 0));
 return new;
end;
$$;
create trigger trg_00_bloquear_saldo before insert on public.movimientos
 for each row execute function public.bloquear_saldo_movimiento();

create function public.validar_origen_comercial() returns trigger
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
 if documento.estado <> 'VALIDADO' or not public.puede_operar(documento.id_sucursal) then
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
create trigger trg_01_origen_comercial before insert on public.movimientos
 for each row execute function public.validar_origen_comercial();

create function public.crear_documento_comercial(p_id uuid, p_datos jsonb, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
 sucursal uuid := (p_datos->>'id_sucursal')::uuid;
 archivo text := p_datos->>'archivo';
 linea jsonb;
begin
 if p_id is null then raise exception 'Falta el identificador del comprobante'; end if;
 if not public.es_gerente() then raise exception 'Solo el gerente valida comprobantes'; end if;
 if not exists (select 1 from public.sucursales where id = sucursal and activo) then
   raise exception 'Seleccione una sucursal activa';
 end if;
 if (p_datos->>'emisor_documento') !~ '^[0-9]{11}$' then raise exception 'El emisor requiere RUC de 11 dígitos'; end if;
 if p_datos->>'operacion'='COMPRA' and trim(p_datos->>'tercero_documento') <> trim(p_datos->>'emisor_documento') then
   raise exception 'El proveedor debe coincidir con el emisor de la compra';
 end if;
 if coalesce((p_datos->>'verificado')::boolean,false) = false then
   raise exception 'Confirme que cotejó los datos con el comprobante';
 end if;
 if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not between 1 and 100 then
   raise exception 'El comprobante requiere entre 1 y 100 productos';
 end if;
 if archivo is null or archivo not in (p_id::text || '/comprobante.pdf', p_id::text || '/comprobante.jpg', p_id::text || '/comprobante.png') then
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

create function public.confirmar_linea_documento(p_linea uuid, p_cantidad numeric, p_operacion uuid) returns uuid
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
 if documento.estado <> 'VALIDADO' then raise exception 'El comprobante está anulado'; end if;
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

create function public.anular_documento_comercial(p_documento uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
 if not public.es_gerente() then raise exception 'Solo el gerente anula comprobantes'; end if;
 if length(trim(coalesce(p_motivo,''))) < 5 then raise exception 'Indique el motivo de anulación'; end if;
 perform 1 from public.documentos_comerciales where id=p_documento and estado='VALIDADO' for update;
 if not found then raise exception 'Comprobante inexistente o ya anulado'; end if;
 if exists(select 1 from public.movimientos m join public.documento_lineas l on l.id=m.id_documento_linea where l.id_documento=p_documento) then
   raise exception 'El comprobante tiene movimientos. Requiere regularización documentada';
 end if;
 update public.documentos_comerciales set estado='ANULADO',motivo_anulacion=trim(p_motivo),
   anulado_por=auth.uid(),anulado_en=now() where id=p_documento;
end;
$$;

-- Cierra la inserción libre aunque se intente usar la API directamente.
revoke insert, update, delete on public.movimientos from authenticated;
drop policy if exists "registro movimientos" on public.movimientos;
revoke all on function public.crear_documento_comercial(uuid,jsonb,jsonb),
 public.confirmar_linea_documento(uuid,numeric,uuid),public.anular_documento_comercial(uuid,text) from public, anon;
grant execute on function public.crear_documento_comercial(uuid,jsonb,jsonb),
 public.confirmar_linea_documento(uuid,numeric,uuid),public.anular_documento_comercial(uuid,text) to authenticated;

commit;
