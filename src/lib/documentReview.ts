import type { DocumentReview } from '../types';

export type ReviewState = 'pending' | 'reviewed' | 'observed';

export function getReviewState(documentId: string, movementCount: number, reviews: DocumentReview[]): ReviewState {
  const latest = reviews.filter(review => review.id_documento === documentId)
    .toSorted((a, b) => b.revisado_en.localeCompare(a.revisado_en) || b.id.localeCompare(a.id))[0];
  if (!latest || latest.cantidad_movimientos !== movementCount) return 'pending';
  return latest.resultado === 'CONFORME' ? 'reviewed' : 'observed';
}

export const REVIEW_LABELS: Record<ReviewState, string> = {
  pending: 'Sin revisar', reviewed: 'Verificado', observed: 'Observado',
};
