import { describe, expect, it } from 'vitest';
import { getReviewState } from '../documentReview';
import type { DocumentReview } from '../../types';

const review: DocumentReview = {
  id: 'r1', id_documento: 'doc1', resultado: 'CONFORME', comentario: 'Revisado',
  revisado_por: 'gerente', revisado_en: '2026-11-18T15:00:00Z', cantidad_movimientos: 2, detalle: [],
};

describe('Indicador de revisión por comprobante', () => {
  it('un comprobante nuevo no se marca revisado automáticamente', () => {
    expect(getReviewState('doc1', 2, [])).toBe('pending');
    expect(getReviewState('doc2', 2, [review])).toBe('pending');
  });
  it('la marca cubre los movimientos que el gerente consultó', () => {
    expect(getReviewState('doc1', 2, [review])).toBe('reviewed');
    expect(getReviewState('doc1', 3, [review])).toBe('pending');
  });
  it('conserva el estado observado hasta una nueva revisión', () => {
    const observed = { ...review, id: 'r2', resultado: 'OBSERVADO' as const, revisado_en: '2026-11-18T16:00:00Z' };
    expect(getReviewState('doc1', 2, [review, observed])).toBe('observed');
    expect(getReviewState('doc1', 3, [review, observed])).toBe('pending');
  });
  it('usa la revisión más reciente aunque el historial llegue desordenado', () => {
    const previous = { ...review, id: 'r0', resultado: 'OBSERVADO' as const, revisado_en: '2026-11-17T15:00:00Z' };
    expect(getReviewState('doc1', 2, [previous, review])).toBe('reviewed');
  });
});
