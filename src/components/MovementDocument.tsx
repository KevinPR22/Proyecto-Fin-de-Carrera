import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { $documents, $documentLines, $documentReviews, openDocumentFile } from '../stores/documentStore';
import { $movements } from '../stores/inventoryStore';
import { getReviewState } from '../lib/documentReview';
import ReviewBadge from './ReviewBadge';
import type { Movement, UserProfile } from '../types';
import DocumentFulfillmentModal from './modals/DocumentFulfillmentModal';

export default function MovementDocument({ movement, profile }: { movement: Movement | undefined; profile: UserProfile }) {
  const documents = useStore($documents);
  const lines = useStore($documentLines);
  const reviews = useStore($documentReviews);
  const movements = useStore($movements);
  const [showDetail, setShowDetail] = useState(false);
  if (!movement) return null;
  const line = lines.find(item => item.id === movement.documentLineId);
  const document = documents.find(item => item.id === line?.id_documento);
  if (!document) {
    return <span className="text-xs">{movement.reference}{movement.historical && <span className="mt-1 block">Registro histórico</span>}</span>;
  }
  const ownLines = lines.filter(item => item.id_documento === document.id);
  const count = movements.filter(item => ownLines.some(ownLine => ownLine.id === item.documentLineId)).length;
  return (
    <span className="inline-flex flex-col items-start gap-1 text-xs">
      <button className="text-left underline" onClick={() => setShowDetail(true)}>{document.tipo} {document.serie}-{document.numero}</button>
      <button className="underline" onClick={() => void openDocumentFile(document)}>Descargar respaldo</button>
      <ReviewBadge state={getReviewState(document.id, count, reviews)} />
      {showDetail && <DocumentFulfillmentModal documentId={document.id} profile={profile} onClose={() => setShowDetail(false)} />}
    </span>
  );
}
