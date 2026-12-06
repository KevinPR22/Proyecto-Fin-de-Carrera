begin;
alter table public.movimientos add column saldo_previo numeric;
create function public.validar_adjunto_y_saldo() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.tipo in ('ENTRADA','SALIDA') then
  if not exists(select 1 from documento_lineas l join documentos_comerciales d on d.id=l.id_documento join storage.objects o on o.bucket_id='comprobantes' and o.name=d.archivo where l.id=new.id_documento_linea) then raise exception 'Adjunte el comprobante antes de registrar'; end if;
  new.saldo_previo:=stock_actual(new.id_producto,new.id_sucursal);
  if new.tipo='SALIDA' and new.cantidad>new.saldo_previo then raise exception 'Stock insuficiente: disponible %, solicitado %',new.saldo_previo,new.cantidad; end if;
 end if;
 return new;
end; $$;
create trigger trg_02_adjunto_saldo before insert on public.movimientos for each row execute function public.validar_adjunto_y_saldo();
create or replace view public.documento_alertas with(security_invoker=true) as
 select d.id,
 array_remove(array[
 case when d.archivo is null then 'Sin adjunto' end,
 case when d.total_declarado is null then 'Total pendiente' when abs(d.total_declarado-coalesce((select sum(l.cantidad*l.precio_unitario) from documento_lineas l where l.id_documento=d.id),0))>0.01 then 'El total no cuadra' end,
 case when greatest(coalesce(d.total_declarado,0),coalesce((select sum(l.cantidad*l.precio_unitario) from documento_lineas l where l.id_documento=d.id),0))>(select umbral from control_comprobantes where id) then 'Supera el umbral' end,
 case when exists(select 1 from movimientos m join documento_lineas l on l.id=m.id_documento_linea where l.id_documento=d.id and m.tipo='SALIDA' and m.saldo_previo>0 and m.cantidad>m.saldo_previo*0.8) then 'Salida mayor al 80 % o saldo cero' end
 ],null) as motivos from documentos_comerciales d;

commit;
