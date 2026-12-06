-- Solo proyecto dyno-pruebas. Datos de catalogo para el ensayo, sin clientes ni comprobantes.
-- No ejecutar en el proyecto original.
insert into public.productos(codigo,nombre,unidad,id_categoria) values
 ('DN00287','CINTA ADHESIVA DYNOX 18MM X 36 YARDAS CLARO X48 DOC','Cajas',(select id from categorias where nombre='Cinta de embalaje')),
 ('DN00280','CINTA EMBALAJE MARCA DYNOX 80 YARDAS','Cajas',(select id from categorias where nombre='Cinta de embalaje')),
 ('DN00283','CINTA DE EMBALAJE MARCA DYNOX X 18 YARDAS','Cajas',(select id from categorias where nombre='Cinta de embalaje'))
on conflict(codigo) do nothing;
select codigo,nombre,unidad from public.productos order by codigo;
