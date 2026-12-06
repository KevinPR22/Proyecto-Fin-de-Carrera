import { useState } from 'react';
import { useStore } from '@nanostores/react';
import Modal from '../ui/Modal';
import { inputClass } from '../ui/Field';
import { $documents, $documentLines, confirmDocumentLine, openDocumentFile } from '../../stores/documentStore';
import { $movements, $products } from '../../stores/inventoryStore';
import { $branches } from '../../stores/branchStore';
import { canOperateBranch } from '../../lib/permissions';
import { calculateStock } from '../../lib/calculations';
import { formatMoney } from '../../stores/settingsStore';
import type { UserProfile } from '../../types';
import DocumentReviewPanel from '../DocumentReviewPanel';
import { useUserNames } from '../../hooks/useUserNames';

export default function DocumentFulfillmentModal({ documentId, profile, onClose, mode = 'operation' }: { documentId: string; profile: UserProfile; onClose: () => void; mode?: 'operation' | 'review' }) {
  const document = useStore($documents).find(item => item.id === documentId);
  const lines = useStore($documentLines).filter(line => line.id_documento === documentId);
  const products = useStore($products);
  const movements = useStore($movements);
  const branches = useStore($branches);
  const names = useUserNames();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [requests, setRequests] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  if (!document) return null;
  const purchase = document.operacion === 'COMPRA';
  const branch = branches.find(item => item.id === document.id_sucursal);
  const canConfirm = mode === 'operation' && canOperateBranch(profile, document.id_sucursal) && document.estado !== 'ANULADO' && branch?.active;
  const ownMovements = movements.filter(movement => lines.some(line => line.id === movement.documentLineId));

  const confirm = async (line: string) => {
    const request = requests[line] ?? crypto.randomUUID();
    setRequests(current => ({ ...current, [line]: request }));
    setBusy(true);
    try {
      if (await confirmDocumentLine(line, Number(quantities[line]), request)) {
        setQuantities(current => ({ ...current, [line]: '' }));
        setRequests(current => ({ ...current, [line]: crypto.randomUUID() }));
      }
    } finally { setBusy(false); }
  };

  return (
    <Modal isOpen wide={mode === 'review'} onClose={() => { if (!busy) onClose(); }} title={document.tipo + ' ' + document.serie + '-' + document.numero}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">{branch?.code} · {document.fecha} · {document.tercero_nombre}</p>
        <details className="text-xs"><summary className="cursor-pointer underline">Datos del comprobante</summary><p>Emisor: {document.emisor_documento} · Documento: {document.tercero_documento}</p><p>Registró: {names[document.creado_por] ?? document.creado_por}</p><p className="break-all">ID {document.id}</p></details>
        <button disabled={!document.archivo} className="self-start underline disabled:opacity-40" onClick={() => void openDocumentFile(document)}>{document.archivo ? 'Descargar comprobante' : 'Sin adjunto'}</button>
        <p className="text-sm">Total digitado: {document.total_declarado == null ? 'Pendiente' : formatMoney(Number(document.total_declarado), 'PEN')} · Suma de líneas: {formatMoney(lines.reduce((sum,line)=>sum+line.cantidad*line.precio_unitario,0), 'PEN')}</p>
        {mode === 'operation' && <p className="text-sm">{purchase ? 'Indica cuántos productos recibiste.' : 'Indica cuántos productos entregas.'}</p>}
        {mode === 'review' ? <div className="overflow-x-auto"><table className="w-full text-left text-sm">
          <thead><tr className="border-b border-black"><th className="p-2">Producto</th><th className="p-2 text-right">Comprobante</th><th className="p-2 text-right">Registrado</th><th className="p-2 text-right">Pendiente</th></tr></thead>
          <tbody>{lines.map(line => {
            const product = products.find(item => item.id === line.id_producto);
            const done = ownMovements.filter(movement => movement.documentLineId === line.id).reduce((sum, movement) => sum + movement.quantity, 0);
            const pending = Math.round((line.cantidad - done) * 100) / 100;
            return <tr key={line.id} className="border-b align-top">
              <td className="p-2"><strong>{product?.code}</strong><p className="max-w-48 text-xs">{product?.name}</p><p className="text-xs">{formatMoney(line.precio_unitario, 'PEN')} / {product?.unit}</p></td>
              <td className="p-2 text-right">{line.cantidad}</td><td className="p-2 text-right">{done}</td><td className="p-2 text-right">{pending}</td>
            </tr>;
          })}</tbody>
        </table></div> : <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
          {lines.map(line => {
            const product = products.find(item => item.id === line.id_producto);
            const done = ownMovements.filter(movement => movement.documentLineId === line.id).reduce((sum, movement) => sum + movement.quantity, 0);
            const pending = Math.max(0, Math.round((line.cantidad - done) * 100) / 100);
            const stock = calculateStock(movements, line.id_producto, document.id_sucursal);
            const limit = purchase ? pending : Math.min(stock, pending);
            return (
              <div key={line.id} className="border border-black p-3">
                <strong>{product?.code} · {product?.name}</strong>
                <p className="mt-2 text-sm">Comprobante {line.cantidad} · {purchase ? 'Recibido' : 'Entregado'} {done} · Pendiente {pending} {product?.unit}</p>
                <p className="text-sm">{purchase ? 'Costo de compra' : 'Precio de venta'} {formatMoney(line.precio_unitario, 'PEN')} · Stock en almacén {stock}</p>
                {canConfirm && product?.active && pending > 0 && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void confirm(line.id); }}>
                  <label className="min-w-0 flex-1 text-sm">Cantidad {purchase ? 'recibida' : 'a despachar'}
                    <input required type="number" min="0.01" max={limit} step="0.01" value={quantities[line.id] ?? ''} className={inputClass} onChange={event => {
                      setQuantities(current => ({ ...current, [line.id]: event.target.value }));
                      setRequests(current => ({ ...current, [line.id]: crypto.randomUUID() }));
                    }} />
                  </label>
                  <button type="submit" disabled={limit <= 0} className="bg-black p-3 text-white disabled:opacity-40">{purchase ? 'Confirmar recepción' : 'Confirmar despacho'}</button>
                </form>}
              </div>
            );
          })}
        </fieldset>}
        
        <details className="text-sm"><summary className="cursor-pointer underline">Movimientos ({ownMovements.length})</summary>
        {ownMovements.map(movement => <p key={movement.id} className="break-all border-t pt-2 text-xs">
          {new Date(movement.date).toLocaleString('es-PE')} · {movement.type} · {movement.quantity} · Costo Kardex {formatMoney(movement.unitCost, 'PEN')}<br />
          Movimiento {movement.id} · Responsable {names[movement.userId] ?? movement.userId}
        </p>)}
        {ownMovements.length === 0 && <p className="text-sm">Todavía no se registraron recepciones ni despachos.</p>}
        </details>
        {mode === 'review' && <DocumentReviewPanel documentId={document.id} movementCount={ownMovements.length} canceled={document.estado === 'ANULADO'} profile={profile} />}
      </div>
    </Modal>
  );
}
