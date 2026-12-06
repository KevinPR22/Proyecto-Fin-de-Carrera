import { useState } from 'react';
import { useStore } from '@nanostores/react';
import { $documents, $documentLines, $documentsError, $documentReviews, $documentAlerts, cancelDocument, loadDocuments, openDocumentFile } from '../stores/documentStore';
import { $branches } from '../stores/branchStore';
import { $movements, $products, reloadMovements } from '../stores/inventoryStore';
import { formatMoney } from '../stores/settingsStore';
import type { CommercialDocument, CommercialOperation, UserProfile } from '../types';
import DocumentModal from './modals/DocumentModal';
import DocumentFulfillmentModal from './modals/DocumentFulfillmentModal';
import Modal from './ui/Modal';
import ReviewBadge from './ReviewBadge';
import { peruDay } from '../lib/movementAudit';
import { getReviewState, type ReviewState } from '../lib/documentReview';
import { inputClass } from './ui/Field';
export default function CommercialDocuments({ operation, profile, onlyPending = false }: { operation: CommercialOperation | 'ALL'; profile: UserProfile; onlyPending?: boolean }) {
  const documents = useStore($documents);
  const lines = useStore($documentLines);
  const movements = useStore($movements);
  const products = useStore($products);
  const branches = useStore($branches);
  const error = useStore($documentsError);
  const reviews = useStore($documentReviews);
  const alerts = useStore($documentAlerts);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<CommercialDocument | null>(null);
  const [search, setSearch] = useState('');
  const [reviewFilter, setReviewFilter] = useState<ReviewState | 'all' | 'flagged' | 'unverified'>(onlyPending ? 'unverified' : 'all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [detailMode, setDetailMode] = useState<'operation' | 'review'>('operation');
  const [canceling, setCanceling] = useState<CommercialDocument | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const partyLabel = operation === 'ALL' ? 'Proveedor / cliente' : ({COMPRA:'Proveedor',VENTA:'Cliente'} as const)[operation];
  const purchase = operation === 'COMPRA';
  const visible = documents.filter(document => {
    if (operation !== 'ALL' && document.operacion !== operation) return false;
    const day = peruDay(document.creado_en);
    if ((from && day < from) || (to && day > to)) return false;
    const ownLines = lines.filter(line => line.id_documento === document.id);
    const count = movements.filter(movement => ownLines.some(line => line.id === movement.documentLineId)).length;
    if (reviewFilter === 'unverified' && (document.estado === 'ANULADO' || getReviewState(document.id,count,reviews) === 'reviewed')) return false;
    if (reviewFilter === 'flagged' && !alerts.some(a => a.id === document.id && a.motivos.length)) return false;
    if (reviewFilter !== 'all' && reviewFilter !== 'flagged' && reviewFilter !== 'unverified' && (document.estado === 'ANULADO' || getReviewState(document.id, count, reviews) !== reviewFilter)) return false;
    return [document.serie + '-' + document.numero, document.tercero_nombre, document.emisor_documento, document.id]
      .some(value => value.toLowerCase().includes(search.trim().toLowerCase()));
  });
  return (
    <div className="flex flex-col gap-5">
      {error && <div role="alert" className="border border-red-700 p-3 text-red-800">{error} <button className="underline" onClick={() => void loadDocuments()}>Reintentar</button></div>}
      <div className="flex flex-wrap gap-3">
        <input aria-label="Buscar comprobante" placeholder="Comprobante, proveedor o cliente..." value={search} onChange={event => setSearch(event.target.value)} className="min-w-0 flex-1 border border-black bg-white p-3" />
        <button className="border border-black bg-white p-3" onClick={() => void Promise.all([loadDocuments(), reloadMovements()])}>Actualizar</button>
        {operation !== 'ALL' && <button disabled={Boolean(error)} className="bg-black p-3 text-white disabled:opacity-40" onClick={() => setCreating(true)}>{purchase ? 'Nueva compra' : 'Nueva venta'}</button>}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">Revisión<select value={reviewFilter} onChange={event => setReviewFilter(event.target.value as typeof reviewFilter)} className="mt-1 w-full border border-black bg-white p-2">
          <option value="all">Todas</option><option value="unverified">Por verificar</option><option value="flagged">Para revisar</option><option value="pending">Sin revisar</option><option value="reviewed">Verificados</option><option value="observed">Observados</option>
        </select></label>
        <label className="text-sm">Registro desde<input type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} className="mt-1 w-full border border-black bg-white p-2" /></label>
        <label className="text-sm">Registro hasta<input type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} className="mt-1 w-full border border-black bg-white p-2" /></label>
      </div>
      <div className="overflow-x-auto border border-black bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-black text-white"><tr>{['Comprobante', 'Registro', partyLabel, 'Almacén', 'Total', 'Control', purchase ? 'Recepción' : 'Despacho', 'Revisión', 'Operaciones'].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead>
          <tbody>
            {visible.map(document => {
              const ownLines = lines.filter(line => line.id_documento === document.id);
              const ownMovements = movements.filter(movement => ownLines.some(line => line.id === movement.documentLineId));
              const complete = ownLines.length > 0 && ownLines.every(line =>
                ownMovements.filter(movement => movement.documentLineId === line.id).reduce((sum, movement) => sum + movement.quantity, 0) >= line.cantidad,
              );
              const progress = complete ? 'Completado' : 'Por completar';
              const status = document.estado === 'ANULADO' ? 'Anulado' : progress;
              const reviewState = getReviewState(document.id, ownMovements.length, reviews);
              return (
                <tr key={document.id} className="border-t border-black align-top">
                  <td className="p-3"><strong>{document.tipo} {document.serie}-{document.numero}</strong></td>
                  <td className="p-3" title={'Fecha del comprobante: ' + document.fecha}>{peruDay(document.creado_en)}</td>
                  <td className="p-3">{document.tercero_nombre}<div className="text-xs">{document.tercero_documento}</div></td>
                  <td className="p-3">{branches.find(branch => branch.id === document.id_sucursal)?.code}</td>
                  <td className="p-3">{formatMoney(ownLines.reduce((sum, line) => sum + line.cantidad * line.precio_unitario, 0), 'PEN')}</td>
                  <td className="p-3"><span className={alerts.find(a => a.id===document.id)?.motivos.length ? 'text-amber-800' : 'text-green-800'}>{alerts.find(a => a.id===document.id)?.motivos.length ? 'Para revisar' : 'Normal'}</span><p className="text-xs">{alerts.find(a => a.id===document.id)?.motivos.join(' · ')}</p></td>
                  <td className="p-3">{status}{document.motivo_anulacion && <p>{document.motivo_anulacion}</p>}</td>
                  <td className="p-3">{document.estado === 'ANULADO' ? '—' : <>
                    {profile.role === 'GERENTE' ? <button className="underline" aria-label={'Revisar ' + document.serie + '-' + document.numero} onClick={() => { setDetailMode('review'); setSelected(document); }}><ReviewBadge state={reviewState} /></button> : <ReviewBadge state={reviewState} />}
                  </>}</td>
                  <td className="flex flex-col items-start gap-2 p-3">
                    <button className="underline" onClick={() => { setDetailMode('operation'); setSelected(document); }}>{purchase ? 'Ver / recibir' : 'Ver / despachar'}</button>
                    <button disabled={!document.archivo} className="underline disabled:opacity-40" onClick={() => void openDocumentFile(document)}>{document.archivo ? 'Descargar comprobante' : 'Sin adjunto'}</button>
                    {profile.role === 'GERENTE' && document.estado !== 'ANULADO' && ownMovements.length === 0 && <button className="underline" onClick={() => { setReason(''); setCanceling(document); }}>Anular registro</button>}
                  </td>
                </tr>
              );
            })}
            {visible.length === 0 && <tr><td colSpan={9} className="p-6">{error || 'No hay comprobantes para esta consulta'}</td></tr>}
          </tbody>
        </table>
      </div>
      {creating && operation !== 'ALL' && <DocumentModal operation={operation} profile={profile} onClose={() => setCreating(false)} />}
      {selected && <DocumentFulfillmentModal documentId={selected.id} profile={profile} mode={detailMode} onClose={() => setSelected(null)} />}
      {canceling && <Modal isOpen onClose={() => { if (!saving) setCanceling(null); }} title="Anular comprobante">
        <form className="flex flex-col gap-4" onSubmit={async event => {
          event.preventDefault();
          setSaving(true);
          try {
            if (await cancelDocument(canceling.id, reason)) setCanceling(null);
          } finally { setSaving(false); }
        }}>
          <p>{canceling.tipo} {canceling.serie}-{canceling.numero}. La anulación quedará registrada con su usuario y motivo.</p>
          <label>Motivo de anulación<input required minLength={5} value={reason} onChange={event => setReason(event.target.value)} className={inputClass} disabled={saving} /></label>
          <button className="bg-black p-3 text-white" disabled={saving}>Confirmar anulación</button>
        </form>
      </Modal>}
      {products.length === 0 && <p>Registre primero los productos en el catálogo.</p>}
    </div>
  );
}
