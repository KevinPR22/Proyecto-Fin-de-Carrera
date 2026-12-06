import { describe, expect, it } from 'vitest';
import { hasDocumentTotalMismatch } from '../documentTotals';

describe('Comparación del total al confirmar', () => {
  it('acepta sumas decimales sin errores de punto flotante', () => {
    expect(hasDocumentTotalMismatch([{quantity:'3',price:'0.1'}], '0.30')).toBe(false);
  });
  it('respeta el límite de un céntimo de la base', () => {
    expect(hasDocumentTotalMismatch([{quantity:'1',price:'150'}], '150.01')).toBe(false);
    expect(hasDocumentTotalMismatch([{quantity:'1',price:'150'}], '150.02')).toBe(true);
    expect(hasDocumentTotalMismatch([{quantity:'1',price:'150'}], '149.98')).toBe(true);
  });
  it('suma todas las líneas y conserva los cuatro decimales del costo', () => {
    expect(hasDocumentTotalMismatch([{quantity:'2.5',price:'1.2345'},{quantity:'1',price:'2'}], '5.09')).toBe(false);
    expect(hasDocumentTotalMismatch([{quantity:'2.5',price:'1.2345'},{quantity:'1',price:'2'}], '6')).toBe(true);
  });
});
