import type { CommercialDocument, DocumentLine, Movement, Product } from '../types';

/** Fecha de la operación en la zona de la empresa, independiente del dispositivo. */
export function peruDay(timestamp: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(timestamp));
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function matchesMovementAudit(movement: Movement, filters: {
  branch: string; from: string; to: string; search: string;
}, products: Product[], lines: DocumentLine[], documents: CommercialDocument[]): boolean {
  if (filters.branch && movement.branchId !== filters.branch) return false;
  const day = peruDay(movement.date);
  if ((filters.from && day < filters.from) || (filters.to && day > filters.to)) return false;
  const product = products.find(item => item.id === movement.productId);
  const line = lines.find(item => item.id === movement.documentLineId);
  const document = documents.find(item => item.id === line?.id_documento);
  const text = [product?.code, product?.name, movement.reference, movement.id, document?.id,
    document?.tercero_nombre, document ? `${document.serie}-${document.numero}` : ''].join(' ').toLowerCase();
  return text.includes(filters.search.trim().toLowerCase());
}
