import { describe, expect, it } from 'vitest';
import { matchesMovementAudit, peruDay } from '../movementAudit';
import type { CommercialDocument, DocumentLine, Movement, Product } from '../../types';

const movement: Movement = {
  id: 'mov-1', productId: 'product-1', branchId: 'branch-1', type: 'ENTRADA', quantity: 5,
  unitCost: 20, date: '2026-11-17T02:30:00Z', userId: 'keeper', documentLineId: 'line-1',
};
const products: Product[] = [{ id: 'product-1', code: 'DEMO-01', name: 'Cinta', description: '', categoryId: null, unit: 'Cajas', active: true }];
const lines: DocumentLine[] = [{ id: 'line-1', id_documento: 'doc-1', id_producto: 'product-1', cantidad: 6, precio_unitario: 20 }];
const documents: CommercialDocument[] = [{ id: 'doc-1', operacion: 'COMPRA', tipo: 'FACTURA', serie: 'F001', numero: '16', emisor_documento: '20123456789', tercero_nombre: 'Proveedor Cintas', tercero_documento: '20123456789', fecha: '2026-11-15', id_sucursal: 'branch-1', moneda: 'PEN', archivo: 'file.pdf', estado: 'REGISTRADO', creado_por: 'keeper', creado_en: movement.date }];
const filters = { branch: '', from: '', to: '', search: '' };
const match = (change: Partial<typeof filters>) => matchesMovementAudit(movement, { ...filters, ...change }, products, lines, documents);

describe('Consulta diaria de movimientos con sustento', () => {
  it('usa el día de Perú aunque la fecha UTC corresponda al día siguiente', () => {
    expect(peruDay(movement.date)).toBe('2026-11-16');
    expect(match({ from: '2026-11-16', to: '2026-11-16' })).toBe(true);
    expect(match({ from: '2026-11-17' })).toBe(false);
  });
  it('distingue la fecha del movimiento de la emisión y combina sucursal y rango', () => {
    expect(match({ from: '2026-11-15', to: '2026-11-15' })).toBe(false);
    expect(match({ branch: 'branch-2' })).toBe(false);
    expect(match({ branch: 'branch-1', from: '2026-11-16', to: '2026-11-18' })).toBe(true);
  });
  it('encuentra producto, serie-número, proveedor e identificador del comprobante', () => {
    for (const search of [' demo-01 ', 'CINTA', 'f001-16', 'proveedor', 'doc-1', 'mov-1']) {
      expect(match({ search })).toBe(true);
    }
    expect(match({ search: 'F999-1' })).toBe(false);
  });
  it('conserva la consulta de movimientos históricos sin documento vinculado', () => {
    expect(matchesMovementAudit({ ...movement, documentLineId: undefined, historical: true, reference: 'Registro previo' },
      { ...filters, search: 'previo' }, products, [], [])).toBe(true);
  });
});
