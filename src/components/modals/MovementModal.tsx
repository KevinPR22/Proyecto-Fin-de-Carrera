import { useState } from 'react';
import { useStore } from '@nanostores/react';
import Modal from '../ui/Modal';
import { $documents, $documentsError } from '../../stores/documentStore';
import { canOperateBranch } from '../../lib/permissions';
import type { UserProfile } from '../../types';
import DocumentFulfillmentModal from './DocumentFulfillmentModal';
import DocumentModal from './DocumentModal';

export default function MovementModal({ profile, onClose }: { profile: UserProfile; onClose: () => void }) {
  const documents = useStore($documents).filter(document =>
    document.estado !== 'ANULADO' && canOperateBranch(profile, document.id_sucursal),
  );
  const error = useStore($documentsError);
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState<'COMPRA' | 'VENTA' | null>(null);
  if (creating) return <DocumentModal operation={creating} profile={profile} onClose={() => { setCreating(null); onClose(); }} />;
  if (selected) return <DocumentFulfillmentModal documentId={selected} profile={profile} onClose={onClose} />;
  return (
    <Modal isOpen onClose={onClose} title="Recepción o despacho con comprobante">
      <p className="mb-4">Selecciona un comprobante o registra uno nuevo.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        <button disabled={Boolean(error)} className="border border-black p-3 disabled:opacity-40" onClick={() => setCreating('COMPRA')}>Nueva entrada</button>
        <button disabled={Boolean(error)} className="border border-black p-3 disabled:opacity-40" onClick={() => setCreating('VENTA')}>Nueva salida</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-col gap-2">
        {documents.map(document => (
          <button key={document.id} className="border border-black p-3 text-left" onClick={() => setSelected(document.id)}>
            {document.operacion} · {document.tipo} {document.serie}-{document.numero} · {document.tercero_nombre}
          </button>
        ))}
      </div>
      {documents.length === 0 && !error && <p>Aún no hay comprobantes.</p>}
    </Modal>
  );
}
