import { readFileSync } from 'node:fs';

import { join } from 'node:path';

import { randomUUID } from 'node:crypto';

import { PGlite } from '@electric-sql/pglite';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';



const db = new PGlite();

const manager = randomUUID();

const keeper = randomUUID();

const inactive = randomUUID();

let product: string;

let branch: string;

let otherBranch: string;

let historical: string;

let number = 100;
let reviewWorkflow = false;



async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {

  return (await db.query<T>(sql, params)).rows[0];

}



async function authenticated<T>(id: string, action: () => Promise<T>): Promise<T> {

  await db.query("select set_config('app.uid',$1,false)", [id]);

  await db.exec('set role authenticated');

  try {

    return await action();

  } finally {

    await db.exec('reset role');

  }

}



async function stock(): Promise<number> {

  return Number((await one<{ value: string }>('select stock_actual($1,$2) value', [product, branch])).value);

}



async function document(operation: string, quantity = 5, price = 20, overrides: Record<string, unknown> = {}, user = manager) {

  const id = randomUUID();

  const path = (reviewWorkflow ? user + '/' : '') + id + '/comprobante.pdf';

  await db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [path]);

  const header = {

    operacion: operation, tipo: 'FACTURA', serie: 'F001', numero: String(number++),

    emisor_documento: '20123456789', tercero_nombre: 'Proveedor o cliente',

    tercero_documento: '20123456789', id_sucursal: branch,

    fecha: '2026-01-01', archivo: path, verificado: true, ...overrides,

  };

  await authenticated(user, () => db.query('select crear_documento_comercial($1,$2,$3)', [

    id, JSON.stringify(header), JSON.stringify([{ id_producto: product, cantidad: quantity, precio_unitario: price }]),

  ]));

  const line = await one<{ id: string }>('select id from documento_lineas where id_documento=$1', [id]);

  return { id, line: line.id, header };

}



const confirm = (line: string, quantity: number, operation = randomUUID(), user = keeper) =>

  authenticated(user, () => one<{ id: string }>('select confirmar_linea_documento($1,$2,$3) id', [line, quantity, operation]));



beforeAll(async () => {

  await db.exec([

    'create role anon; create role authenticated; create schema auth;',

    'create table auth.users(id uuid primary key);',

    "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid',true),'')::uuid $$;",

    'create schema storage;',

    'create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));',

    'alter table storage.objects enable row level security;',

    'create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);',

    'grant usage on schema auth to authenticated;',

  ].join('\n'));

  const dir = join(process.cwd(), 'db');

  await db.exec(readFileSync(join(dir, 'schema.sql'), 'utf8'));

  await db.exec(readFileSync(join(dir, 'seed_inicial.sql'), 'utf8'));

  branch = (await one<{ id: string }>("select id from sucursales where codigo='O10'")).id;

  otherBranch = (await one<{ id: string }>("select id from sucursales where codigo='G9'")).id;

  await db.query('insert into auth.users values ($1),($2),($3)', [manager, keeper, inactive]);

  await db.query("insert into perfiles(id,nombre,rol,id_sucursal,activo) values ($1,'Gerente','GERENTE',null,true),($2,'Encargado','ENCARGADO',$4,true),($3,'Inactivo','ENCARGADO',$4,false)", [manager, keeper, inactive, branch]);

  product = (await one<{ id: string }>("insert into productos(codigo,nombre) values ('TEST-DOC','Cinta') returning id")).id;

  await db.query("select set_config('app.uid',$1,false)", [manager]);

  historical = (await one<{ id: string }>("insert into movimientos(id_producto,id_sucursal,tipo,cantidad,costo_unitario) values ($1,$2,'ENTRADA',10,20) returning id", [product, branch])).id;

  await db.exec('grant select on all tables in schema public to authenticated; grant insert on movimientos to authenticated;');

  await db.exec(readFileSync(join(dir, 'migrations/002_compras_ventas.sql'), 'utf8'));

  await db.exec(readFileSync(join(dir, 'migrations/003_archivos_comprobantes.sql'), 'utf8'));

}, 30_000);



afterAll(async () => { await db.close(); });



describe('Compras, ventas y comprobantes', () => {

  it('conserva históricos y crea el bucket privado', async () => {

    expect(await one('select historico from movimientos where id=$1', [historical])).toEqual({ historico: true });

    expect(await stock()).toBe(10);

    expect(await one("select public,file_size_limit from storage.buckets where id='comprobantes'")).toEqual({ public: false, file_size_limit: 10485760 });

  });



  it('recibe 2 de 5, conserva 3 pendientes y bloquea el exceso', async () => {

    const purchase = await document('COMPRA');

    const before = await stock();

    await confirm(purchase.line, 2);

    expect(await stock()).toBe(before + 2);

    const r = await one<{ value: string }>('select cantidad - (select sum(cantidad) from movimientos where id_documento_linea=l.id) value from documento_lineas l where id=$1', [purchase.line]);

    expect(Number(r.value)).toBe(3);

    await expect(confirm(purchase.line, 4)).rejects.toThrow(/pendiente/);

    expect(await stock()).toBe(before + 2);

    await confirm(purchase.line, 3);

    expect(await stock()).toBe(before + 5);

  });



  it('reintenta una operación sin duplicar y rechaza cambiar sus datos', async () => {

    const purchase = await document('COMPRA');

    const operation = randomUUID();

    const first = await confirm(purchase.line, 1, operation);

    expect(await confirm(purchase.line, 1, operation)).toEqual(first);

    await expect(confirm(purchase.line, 2, operation)).rejects.toThrow(/otra operación/);

    expect(await one('select count(*)::int n from movimientos where id_operacion=$1', [operation])).toEqual({ n: 1 });

  });



  it('separa precio de venta y costo promedio y bloquea stock insuficiente', async () => {

    const sale = await document('VENTA', 1000, 35);

    const before = await stock();

    await confirm(sale.line, 2);

    expect(await stock()).toBe(before - 2);

    expect(Number((await one<{ costo_unitario: string }>('select costo_unitario from movimientos where id_documento_linea=$1', [sale.line])).costo_unitario)).toBe(20);

    expect(Number((await one<{ precio_unitario: string }>('select precio_unitario from documento_lineas where id=$1', [sale.line])).precio_unitario)).toBe(35);

    await expect(confirm(sale.line, 998)).rejects.toThrow(/Stock insuficiente/);

    expect(await stock()).toBe(before - 2);

  });



  it('cierra la inserción libre y las modificaciones del documento por API', async () => {

    const purchase = await document('COMPRA');

    await expect(authenticated(keeper, () => db.query("insert into movimientos(id_producto,id_sucursal,tipo,cantidad) values ($1,$2,'ENTRADA',1)", [product, branch]))).rejects.toThrow(/permission denied/);

    await expect(authenticated(manager, () => db.query("update documento_lineas set cantidad=999 where id=$1", [purchase.line]))).rejects.toThrow(/permission denied/);

    await expect(authenticated(manager, () => db.query("delete from documentos_comerciales where id=$1", [purchase.id]))).rejects.toThrow(/permission denied/);

  });



  it('restringe perfiles, sucursales y validación por gerente', async () => {

    const purchase = await document('COMPRA', 5, 20, { id_sucursal: otherBranch });

    await expect(confirm(purchase.line, 1)).rejects.toThrow(/permiso/);

    await expect(confirm(purchase.line, 1, randomUUID(), inactive)).rejects.toThrow(/perfil activo/);

    await expect(authenticated(keeper, () => db.query("select crear_documento_comercial($1,'{}','[]')", [randomUUID()]))).rejects.toThrow(/gerente/);

  });



  it('valida adjunto, cotejo, fecha, emisor y revierte altas incompletas', async () => {

    await expect(document('COMPRA', 5, 20, { archivo: randomUUID() + '/comprobante.pdf' })).rejects.toThrow(/Archivo/);

    await expect(document('COMPRA', 5, 20, { verificado: false })).rejects.toThrow(/cotejó/);

    await expect(document('COMPRA', 5, 20, { fecha: '2999-01-01' })).rejects.toThrow(/futura/);

    await expect(document('COMPRA', 5, 20, { tercero_documento: '20999999999' })).rejects.toThrow(/emisor/);

    await expect(document('COMPRA', 1.001)).rejects.toThrow(/decimales/);

    const count = await one('select count(*)::int n from documentos_comerciales');

    await expect(document('COMPRA', 0)).rejects.toThrow();

    expect(await one('select count(*)::int n from documentos_comerciales')).toEqual(count);

  });



  it('normaliza serie y número y bloquea comprobantes duplicados', async () => {

    await document('COMPRA', 5, 20, { serie: 'f009', numero: '000005' });

    await expect(document('COMPRA', 5, 20, { serie: 'F009', numero: '5' })).rejects.toThrow(/unique/);

  });



  it('anula solo documentos sin movimientos y guarda responsable y motivo', async () => {

    const purchase = await document('COMPRA');

    await authenticated(manager, () => db.query('select anular_documento_comercial($1,$2)', [purchase.id, 'Registro duplicado de prueba']));

    await expect(confirm(purchase.line, 1)).rejects.toThrow(/anulado/);

    expect(await one('select anulado_por from documentos_comerciales where id=$1', [purchase.id])).toEqual({ anulado_por: manager });

    const received = await document('COMPRA');

    await confirm(received.line, 1);

    await expect(authenticated(manager, () => db.query("select anular_documento_comercial($1,'Error de registro')", [received.id]))).rejects.toThrow(/movimientos/);

  });



  it('limita la lectura de los archivos a perfiles activos y documentos vinculados', async () => {
    await db.exec('grant usage on schema storage to authenticated; grant select,insert on storage.objects to authenticated;');
    const purchase = await document('COMPRA');
    const orphan = randomUUID() + '/comprobante.pdf';
    await db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [orphan]);
    const visible = await authenticated(keeper, () => db.query('select name from storage.objects'));
    expect(visible.rows.some(row => row.name === purchase.header.archivo)).toBe(true);
    expect(visible.rows.some(row => row.name === orphan)).toBe(false);
    const hidden = await authenticated(inactive, () => db.query('select name from storage.objects'));
    expect(hidden.rows).toEqual([]);
    await expect(authenticated(keeper, () => db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [randomUUID() + '/comprobante.pdf']))).rejects.toThrow(/row-level security/);
  });

  it('rechaza cantidades no finitas y un comprobante sin líneas', async () => {
    const purchase = await document('COMPRA');
    await expect(authenticated(keeper, () => db.query("select confirmar_linea_documento($1,'NaN'::numeric,$2)", [purchase.line, randomUUID()]))).rejects.toThrow(/cantidad positiva/);
    await expect(authenticated(manager, () => db.query('select crear_documento_comercial($1,$2,null)', [randomUUID(), JSON.stringify(purchase.header)]))).rejects.toThrow(/productos/);
  });

  it('mantiene documentos y archivos inmutables para las cuentas operativas', async () => {

    const policies = (await db.query<{ cmd: string }>("select cmd from pg_policies where tablename in ('documentos_comerciales','documento_lineas')")).rows;

    expect(policies.every(policy => policy.cmd === 'SELECT')).toBe(true);

    expect(await one("select count(*)::int n from pg_policies where schemaname='storage' and cmd in ('UPDATE','DELETE')")).toEqual({ n: 0 });

  });

});



describe('Registro con sustento y revisión posterior — migración 004', () => {
  beforeAll(async () => {
    await db.exec(readFileSync(join(process.cwd(), 'db/migrations/004_revision_documental.sql'), 'utf8'));
    await db.exec(readFileSync(join(process.cwd(), 'db/migrations/005_privilegios_explicitos.sql'), 'utf8'));
    reviewWorkflow = true;
  });

  it('concede privilegios explícitos sin abrir el Kardex ni las revisiones a escritura directa', async () => {
    expect(await one("select has_table_privilege('authenticated','public.productos','INSERT') as catalogo, has_table_privilege('authenticated','public.movimientos','INSERT') as kardex, has_table_privilege('authenticated','public.documento_revisiones','UPDATE') as revisiones, has_table_privilege('anon','public.productos','SELECT') as anonimo"))
      .toEqual({catalogo:true,kardex:false,revisiones:false,anonimo:false});
  });

  it('el encargado registra el comprobante de su almacén sin aprobación previa', async () => {
    const purchase = await document('COMPRA', 6, 20, {}, keeper);
    expect(await one('select estado,creado_por from documentos_comerciales where id=$1', [purchase.id]))
      .toEqual({ estado: 'REGISTRADO', creado_por: keeper });
    const before = await stock();
    await confirm(purchase.line, 5);
    expect(await stock()).toBe(before + 5);
    expect(await one('select count(*)::int n from documento_revisiones where id_documento=$1', [purchase.id])).toEqual({ n: 0 });
    await expect(document('COMPRA', 6, 20, { id_sucursal: otherBranch }, keeper)).rejects.toThrow(/permiso/);
    await expect(document('COMPRA', 6, 20, {}, inactive)).rejects.toThrow(/permiso/);
  });

  it('anota una observación, conserva cantidades y responsable sin cambiar el stock', async () => {
    const purchase = await document('COMPRA', 6, 20, {}, keeper);
    await confirm(purchase.line, 5);
    const before = await stock();
    const id = randomUUID();
    await authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)',
      [id, purchase.id, 'OBSERVADO', 'Comprobante por 6; se recibieron 5. Consultar al proveedor.',1]));
    const review = await one<{ resultado: string; revisado_por: string; cantidad_movimientos: number; detalle: { documentado: number; registrado: number }[] }>('select * from documento_revisiones where id=$1', [id]);
    expect(review.resultado).toBe('OBSERVADO');
    expect(review.revisado_por).toBe(manager);
    expect(review.cantidad_movimientos).toBe(1);
    expect(Number(review.detalle[0].documentado)).toBe(6);
    expect(Number(review.detalle[0].registrado)).toBe(5);
    expect(await stock()).toBe(before);
    // Una nueva recepción conserva la observación anterior y exige revisar otra vez.
    await confirm(purchase.line, 1);
    await expect(authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', [randomUUID(),purchase.id,'CONFORME','Pantalla anterior con cantidades desactualizadas',1]))).rejects.toThrow(/nuevos movimientos/);
    expect((await one<{ cantidad_movimientos: number }>('select cantidad_movimientos from documento_revisiones where id=$1', [id])).cantidad_movimientos).toBe(1);
    await expect(confirm(purchase.line, 1)).rejects.toThrow(/pendiente/);
    await authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)',
      [randomUUID(), purchase.id, 'CONFORME', 'Se recibió y verificó la caja pendiente.',2]));
    expect(await one('select count(*)::int n from documento_revisiones where id_documento=$1', [purchase.id])).toEqual({ n: 2 });
  });

  it('solo el gerente revisa; no permite editar o borrar revisiones ni repetirlas por reintento', async () => {
    const purchase = await document('COMPRA');
    const id = randomUUID();
    const params = [id, purchase.id, 'CONFORME', 'Datos cotejados; entrega todavía pendiente.',0];
    await expect(authenticated(keeper, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', params))).rejects.toThrow(/gerente/);
    await authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', params));
    await authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', params));
    expect(await one('select count(*)::int n from documento_revisiones where id=$1', [id])).toEqual({ n: 1 });
    await expect(authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', [id,purchase.id,'OBSERVADO','Otro resultado diferente',0]))).rejects.toThrow(/otra revisión/);
    await expect(authenticated(manager, () => db.query("update documento_revisiones set comentario='Cambio' where id=$1", [id]))).rejects.toThrow(/permission denied/);
    await expect(authenticated(manager, () => db.query('delete from documento_revisiones where id=$1', [id]))).rejects.toThrow(/permission denied/);
    const visible = await authenticated(keeper, () => db.query('select id from documento_revisiones where id=$1', [id]));
    expect(visible.rows).toHaveLength(1);
    const hidden = await authenticated(inactive, () => db.query('select id from documento_revisiones'));
    expect(hidden.rows).toHaveLength(0);
  });

  it('rechaza revisiones inválidas y de comprobantes anulados', async () => {
    const purchase = await document('COMPRA');
    await expect(authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', [randomUUID(),purchase.id,'OTRO','Comentario',0]))).rejects.toThrow(/resultado/);
    await expect(authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', [randomUUID(),purchase.id,'OBSERVADO','  ',0]))).rejects.toThrow(/comentario/);
    await authenticated(manager, () => db.query('select anular_documento_comercial($1,$2)', [purchase.id,'Registro equivocado, no se ha recibido mercadería']));
    await expect(confirm(purchase.line,1)).rejects.toThrow(/anulado/);
    await expect(authenticated(manager, () => db.query('select revisar_documento_comercial($1,$2,$3,$4,$5)', [randomUUID(),purchase.id,'CONFORME','Comprobante cotejado',0]))).rejects.toThrow(/anulado/);
  });

  it('permite adjuntar al encargado en su carpeta y bloquea apropiarse de archivos ajenos', async () => {
    const path = keeper + '/' + randomUUID() + '/comprobante.jpg';
    await authenticated(keeper, () => db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [path]));
    const own = await authenticated(keeper, () => db.query('select name from storage.objects where name=$1', [path]));
    expect(own.rows).toHaveLength(1);
    await expect(authenticated(keeper, () => db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [manager + '/' + randomUUID() + '/comprobante.pdf']))).rejects.toThrow(/row-level security/);
    const id = randomUUID();
    const foreign = manager + '/' + id + '/comprobante.pdf';
    await db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [foreign]);
    await expect(document('COMPRA',5,20,{archivo:foreign},keeper)).rejects.toThrow(/Archivo/);
    await expect(authenticated(inactive, () => db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)", [inactive + '/' + randomUUID() + '/comprobante.pdf']))).rejects.toThrow(/row-level security/);
  });

  it('una venta registrada por el encargado conserva precio y costo separados', async () => {
    const sale = await document('VENTA', 2, 35, {}, keeper);
    const before = await stock();
    await confirm(sale.line,1);
    expect(await stock()).toBe(before-1);
    expect(Number((await one<{ costo_unitario: string }>('select costo_unitario from movimientos where id_documento_linea=$1',[sale.line])).costo_unitario)).toBe(20);
    expect(Number((await one<{ precio_unitario: string }>('select precio_unitario from documento_lineas where id=$1',[sale.line])).precio_unitario)).toBe(35);
  });
});


describe('Registro unificado y alertas',()=>{
 beforeAll(async()=>{await db.exec(readFileSync(join(process.cwd(),'db/migrations/006_registro_unificado_y_alertas.sql'),'utf8'));});
 const register=async(op='COMPRA',qty=2,total=40)=>{
  const id=randomUUID();
  const data={operacion:op,tipo:'FACTURA',serie:'PR06',numero:String(number++),emisor_documento:'20123456789',tercero_nombre:'Proveedor prueba',tercero_documento:'20123456789',id_sucursal:branch,fecha:'2026-01-01',archivo:null,verificado:true,total_declarado:total};
  const values=[id,JSON.stringify(data),JSON.stringify([{id_producto:product,cantidad:qty,precio_unitario:20}])];
  await authenticated(keeper,()=>db.query('select registrar_comprobante_movimientos($1,$2,$3)',values));return {id,values};
 };
 it('registra comprobante y stock juntos; reintentar no duplica',async()=>{
  const before=await stock();const d=await register();expect(await stock()).toBe(before+2);
  await authenticated(keeper,()=>db.query('select registrar_comprobante_movimientos($1,$2,$3)',d.values));expect(await stock()).toBe(before+2);
  expect((await one<{motivos:string[]}>('select motivos from documento_alertas where id=$1',[d.id])).motivos).toContain('Sin adjunto');
 });
 it('revierte documento y movimientos si falla el despacho',async()=>{
  const before=await one('select count(*)::int n from documentos_comerciales');const saldo=await stock();
  await expect(register('VENTA',999999,19999980)).rejects.toThrow(/Stock insuficiente/);
  expect(await one('select count(*)::int n from documentos_comerciales')).toEqual(before);expect(await stock()).toBe(saldo);
 });
 it('señala diferencia de total y umbral; solo gerente lo configura',async()=>{
  const d=await register('COMPRA',2,8000);
  const reasons=(await one<{motivos:string[]}>('select motivos from documento_alertas where id=$1',[d.id])).motivos;
  expect(reasons).toContain('El total no cuadra');expect(reasons).toContain('Supera el umbral');
  await authenticated(keeper,()=>db.query('update control_comprobantes set umbral=1'));
  expect(Number((await one<{umbral:string}>('select umbral from control_comprobantes')).umbral)).toBe(5000);
  await authenticated(manager,()=>db.query('update control_comprobantes set umbral=9000'));
  expect((await one<{motivos:string[]}>('select motivos from documento_alertas where id=$1',[d.id])).motivos).not.toContain('Supera el umbral');
 });
});


describe('Adjunto obligatorio y salida de alto consumo',()=>{
 beforeAll(async()=>{await db.exec(readFileSync(join(process.cwd(),'db/migrations/007_adjunto_y_control_salida.sql'),'utf8'));});
 it('rechaza un movimiento sin archivo y revierte el registro completo',async()=>{
  const id=randomUUID();const before=await stock();
  const data={operacion:'COMPRA',tipo:'FACTURA',serie:'QA07',numero:'1',emisor_documento:'20123456789',tercero_nombre:'Proveedor prueba',tercero_documento:'20123456789',id_sucursal:branch,fecha:'2026-01-01',archivo:null,verificado:true,total_declarado:20};
  await expect(authenticated(keeper,()=>db.query('select registrar_comprobante_movimientos($1,$2,$3)',[id,JSON.stringify(data),JSON.stringify([{id_producto:product,cantidad:1,precio_unitario:20}])]))).rejects.toThrow(/Adjunte/);
  expect(await stock()).toBe(before);expect(await one('select count(*)::int n from documentos_comerciales where id=$1',[id])).toEqual({n:0});
 });
 it('captura el saldo previo y marca la salida que agota las existencias',async()=>{
  const before=await stock();const sale=await document('VENTA',before,35);
  await confirm(sale.line,before);
  expect(await stock()).toBe(0);
  const snapshot=await one<{saldo_previo:string}>('select saldo_previo from movimientos where id_documento_linea=$1',[sale.line]);expect(Number(snapshot.saldo_previo)).toBe(before);
  expect((await one<{motivos:string[]}>('select motivos from documento_alertas where id=$1',[sale.id])).motivos).toContain('Salida mayor al 80 % o saldo cero');
 });
});


describe('Auditoría final de reintentos y límite de consumo',()=>{
 beforeAll(async()=>{await db.exec(readFileSync(join(process.cwd(),'db/migrations/008_reintentos_identicos.sql'),'utf8'));});
 it('solo repite una solicitud idéntica y conserva un único movimiento',async()=>{
  const id=randomUUID();const path=keeper+'/'+id+'/comprobante.pdf';
  await db.query("insert into storage.objects(bucket_id,name) values ('comprobantes',$1)",[path]);
  const data={operacion:'COMPRA',tipo:'FACTURA',serie:'AUD08',numero:String(number++),emisor_documento:'20123456789',tercero_nombre:'Proveedor auditoria',tercero_documento:'20123456789',id_sucursal:branch,fecha:'2026-01-01',archivo:path,verificado:true,total_declarado:200};
  const lines=[{id_producto:product,cantidad:10,precio_unitario:20}];
  const run=(header:unknown)=>authenticated(keeper,()=>db.query('select registrar_comprobante_movimientos($1,$2,$3)',[id,JSON.stringify(header),JSON.stringify(lines)]));
  const before=await stock();await run(data);await run(data);expect(await stock()).toBe(before+10);
  await expect(run({...data,total_declarado:201})).rejects.toThrow(/otra solicitud/);expect(await stock()).toBe(before+10);
 });
 it('no señala exactamente 80 % pero sí una retirada superior',async()=>{
  expect(await stock()).toBe(10);const sale=await document('VENTA',8,30);await confirm(sale.line,8);
  expect((await one<{motivos:string[]}>('select motivos from documento_alertas where id=$1',[sale.id])).motivos).not.toContain('Salida mayor al 80 % o saldo cero');
  const large=await document('VENTA',1.61,30);await confirm(large.line,1.61);
  expect((await one<{motivos:string[]}>('select motivos from documento_alertas where id=$1',[large.id])).motivos).toContain('Salida mayor al 80 % o saldo cero');
 });
});
