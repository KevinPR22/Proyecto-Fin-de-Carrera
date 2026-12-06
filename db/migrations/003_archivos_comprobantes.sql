-- Ejecutar después de 002 en el SQL Editor de Supabase.
begin;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('comprobantes','comprobantes',false,10485760,array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,
 allowed_mime_types=excluded.allowed_mime_types;

create policy "gerente adjunta comprobantes" on storage.objects
for insert to authenticated with check (
 bucket_id='comprobantes' and public.es_gerente()
 and name ~ '^[0-9a-f-]{36}/comprobante[.](pdf|jpg|png)$'
 and not exists(select 1 from public.documentos_comerciales d where d.archivo=name)
);
create policy "consulta respaldo de documento" on storage.objects
for select to authenticated using (
 bucket_id='comprobantes' and public.perfil_activo()
 and (public.es_gerente() or exists(select 1 from public.documentos_comerciales d where d.archivo=name))
);
-- Los archivos cargados quedan inmutables para las cuentas operativas.
-- El administrador técnico revisa las cargas huérfanas antes de retirarlas.
commit;
