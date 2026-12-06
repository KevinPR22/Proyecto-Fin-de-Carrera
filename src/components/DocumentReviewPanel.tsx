import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { $documentReviews, reviewDocument } from '../stores/documentStore';
import { $products } from '../stores/inventoryStore';
import { inputClass } from './ui/Field';
import { useUserNames } from '../hooks/useUserNames';
import { getReviewState } from '../lib/documentReview';
import ReviewBadge from './ReviewBadge';
import type { DocumentReview, UserProfile } from '../types';

export default function DocumentReviewPanel({ documentId, movementCount, canceled, profile }: {
  documentId: string; movementCount: number; canceled: boolean; profile: UserProfile;
}) {
  const reviews = useStore($documentReviews).filter(review => review.id_documento === documentId);
  const products = useStore($products);
  const names = useUserNames();
  const [observing, setObserving] = useState(false);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const state = getReviewState(documentId, movementCount, reviews);
  const save = async (result: DocumentReview['resultado']) => {
    if (saving) return;
    setSaving(true);
    try {
      let note = comment;
      if (result === 'CONFORME') note = comment.trim() ? 'Verificado. ' + comment.trim() : 'Comprobante verificado sin observaciones.';
      if (await reviewDocument(request, documentId, result, note, movementCount)) {
        setComment(''); setObserving(false); setRequest(crypto.randomUUID());
      }
    } finally { setSaving(false); }
  };
  return <section className="flex flex-col gap-3 border-t border-black pt-4">
    <ReviewBadge state={state} />
    {profile.role === 'GERENTE' && !canceled && <fieldset disabled={saving} className="flex min-w-0 flex-col gap-3">
      <label className="text-sm">Nota opcional<input className={inputClass} value={comment} maxLength={2000} onChange={event=>{setComment(event.target.value);setRequest(crypto.randomUUID());}} /></label>
      <div className="flex flex-wrap gap-3">
        <button disabled={state === 'reviewed'} className="bg-black p-3 text-white disabled:opacity-40" onClick={() => void save('CONFORME')}>{saving ? 'Guardando...' : 'Verificar'}</button>
        <button className="border border-black p-3" onClick={() => { setObserving(!observing); setRequest(crypto.randomUUID()); }}>Dejar observación</button>
      </div>
      {observing && <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void save('OBSERVADO'); }}>
        <label className="text-sm">Observación<textarea required minLength={5} maxLength={2000} value={comment} onChange={event => { setComment(event.target.value); setRequest(crypto.randomUUID()); }} className={inputClass} placeholder="Ej.: Falta una caja por recibir." /></label>
        <button className="self-start bg-black p-3 text-white">Guardar observación</button>
      </form>}
    </fieldset>}
    {reviews.length > 0 && <details className="text-sm"><summary className="cursor-pointer underline">Historial de revisiones ({reviews.length})</summary>
      {reviews.map(review => <div key={review.id} className="mt-3 border border-black p-3">
        <strong>{review.resultado === 'CONFORME' ? 'Verificado' : 'Observado'}</strong> · {new Date(review.revisado_en).toLocaleString('es-PE', { timeZone: 'America/Lima' })}
        <p>{names[review.revisado_por] ?? review.revisado_por}</p>
        <p className="whitespace-pre-wrap break-words">{review.comentario}</p>
        {review.detalle.map(line => <p key={line.id_producto} className="mt-1 text-xs">
          {products.find(product => product.id === line.id_producto)?.code ?? line.id_producto}: comprobante {line.documentado} · registrado {line.registrado}
        </p>)}
      </div>)}
    </details>}
  </section>;
}
