import { useState } from 'react';
import { useStore } from '@nanostores/react';
import Modal from '../ui/Modal';
import Field, { inputClass } from '../ui/Field';
import { $branches } from '../../stores/branchStore';
import { calculateStock } from '../../lib/calculations';
import { $products, $movements } from '../../stores/inventoryStore';
import { hasDocumentTotalMismatch } from '../../lib/documentTotals';
import { createDocument } from '../../stores/documentStore';
import type { CommercialOperation, UserProfile } from '../../types';
import { operableBranches } from '../../lib/permissions';
interface DraftLine {
  key: string;
  product: string;
  quantity: string;
  price: string;
}
function newLine(): DraftLine {
  return { key: crypto.randomUUID(), product: '', quantity: '', price: '' };
}
export default function DocumentModal({ operation, profile, onClose }: { operation: CommercialOperation; profile: UserProfile; onClose: (id?: string) => void }) {
  const branches = operableBranches(profile, useStore($branches));
  const products = useStore($products).filter(product => product.active);
  const movements = useStore($movements);
  const [branchId,setBranchId] = useState(profile.branchId ?? '');
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [file, setFile] = useState<File | null>(null);
  const [totalWarning, setTotalWarning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const purchase = operation === 'COMPRA';
  const exceedsStock = !purchase && lines.some(line => Number(line.quantity)>calculateStock(movements,line.product,branchId));
  const changeLine = (key: string, field: keyof DraftLine, value: string) => {
    setRequestId(crypto.randomUUID());
    setLines(current => current.map(line => line.key === key ? { ...line, [field]: value } : line));
  };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || exceedsStock || !file) return;
    const data = new FormData(event.currentTarget);
    const continueForReview = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'continueReview';
    if (hasDocumentTotalMismatch(lines, String(data.get('total'))) && !continueForReview) {
      setTotalWarning(true);
      return;
    }
    setTotalWarning(false);
    setSaving(true);
    try {
      const saved = await createDocument(requestId, {
        operacion: operation,
        tipo: String(data.get('type')),
        serie: String(data.get('series')),
        numero: String(data.get('number')),
        emisor_documento: String(data.get('issuer')),
        tercero_nombre: String(data.get('partyName')),
        tercero_documento: String(data.get(purchase ? 'issuer' : 'partyDocument')),
        fecha: String(data.get('date')),
        id_sucursal: String(data.get('branch')),
        verificado: true,
        total_declarado: Number(data.get('total')),
      }, lines.map(line => ({
        id_producto: line.product, cantidad: Number(line.quantity), precio_unitario: Number(line.price),
      })), file);
      if (saved) onClose(requestId);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal isOpen onClose={() => { if (!saving) onClose(); }} title={purchase ? 'Nueva compra' : 'Nueva venta'}>
      <form onSubmit={submit} onChange={() => { setRequestId(crypto.randomUUID()); setTotalWarning(false); }} className="flex flex-col gap-5">
        <fieldset disabled={saving} className="flex min-w-0 flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo de comprobante" htmlFor="doc-type">
              <select id="doc-type" name="type" className={inputClass}><option value="FACTURA">Factura</option><option value="BOLETA">Boleta</option></select>
            </Field>
            <Field label="Almacén" htmlFor="doc-branch">
              <select id="doc-branch" name="branch" required value={branchId} onChange={e=>setBranchId(e.target.value)} className={inputClass}>
                <option value="">Seleccionar...</option>
                {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.code} · {branch.name}</option>)}
              </select>
            </Field>
            <Field label="Serie" htmlFor="doc-series"><input id="doc-series" name="series" required pattern="[A-Za-z0-9]{1,8}" maxLength={8} className={inputClass} placeholder="F001" /></Field>
            <Field label="Número" htmlFor="doc-number"><input id="doc-number" name="number" required pattern="[0-9]{1,12}" maxLength={12} className={inputClass} /></Field>
            <Field label="Fecha del comprobante" htmlFor="doc-date"><input id="doc-date" name="date" type="date" required max={new Date().toLocaleDateString('en-CA')} className={inputClass} /></Field>
            <Field label={purchase ? 'RUC del proveedor' : 'RUC de Dyno'} htmlFor="doc-issuer"><input id="doc-issuer" name="issuer" required pattern="[0-9]{11}" maxLength={11} className={inputClass} /></Field>
          </div>
          <Field label={purchase ? 'Nombre del proveedor' : 'Nombre del cliente'} htmlFor="doc-party"><input id="doc-party" name="partyName" required minLength={2} maxLength={180} className={inputClass} /></Field>
          {!purchase && <Field label="RUC o DNI del cliente" htmlFor="doc-party-document"><input id="doc-party-document" name="partyDocument" required minLength={8} maxLength={11} inputMode="numeric" pattern="([0-9]{8}|[0-9]{11})" className={inputClass} /></Field>}
          {lines.map((line, index) => (
            <fieldset key={line.key} className="min-w-0 border border-black p-3">
              <legend>Producto {index + 1}</legend>
              <Field label="Producto" htmlFor={'line-product-' + line.key}>
                <select id={'line-product-' + line.key} value={line.product} required className={inputClass} onChange={e => changeLine(line.key, 'product', e.target.value)}>
                  <option value="">Seleccionar...</option>
                  {products.map(product => <option key={product.id} value={product.id} disabled={lines.some(other => other.key !== line.key && other.product === product.id)}>{product.code} · {product.name} ({product.unit})</option>)}
                </select>
              </Field>
              {!purchase && line.product && <p className="mt-2 text-sm">Stock disponible en su almacén: {calculateStock(movements,line.product,branchId)}</p>}
              {!purchase && Number(line.quantity)>calculateStock(movements,line.product,branchId) && <p role="alert" className="text-sm text-red-700">La cantidad supera el stock disponible.</p>}
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Field label="Cantidad recibida / entregada" htmlFor={'line-qty-' + line.key}><input id={'line-qty-' + line.key} type="number" required min="0.01" max={purchase ? 9999999999.99 : calculateStock(movements,line.product,branchId)} step="0.01" value={line.quantity} onChange={e => changeLine(line.key, 'quantity', e.target.value)} className={inputClass} /></Field>
                <Field label={purchase ? 'Costo unitario S/' : 'Precio de venta S/'} htmlFor={'line-price-' + line.key}><input id={'line-price-' + line.key} type="number" required min="0.0001" max="99999999.9999" step="0.0001" value={line.price} onChange={e => changeLine(line.key, 'price', e.target.value)} className={inputClass} /></Field>
              </div>
              {lines.length > 1 && <button type="button" className="mt-2 underline" onClick={() => setLines(lines.filter(item => item.key !== line.key))}>Quitar producto</button>}
            </fieldset>
          ))}
          <button type="button" disabled={lines.length >= 100} onClick={() => setLines([...lines, newLine()])} className="border border-black p-2">Agregar otro producto</button>
          <Field label="Total del comprobante S/" htmlFor="doc-total"><input id="doc-total" name="total" type="number" max="99999999999999.99" min="0" step="0.01" required className={inputClass} /></Field>
          <p className="text-xs">Adjunta el comprobante para registrar la operación.</p>
          <Field label="Comprobante · Foto o PDF (máx. 10 MB)" htmlFor="doc-file">
            <input id="doc-file" required className="block w-full rounded border border-slate-300 bg-slate-50 p-3 text-sm file:mr-3 file:rounded file:border-0 file:bg-black file:px-4 file:py-2 file:text-white" type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => setFile(event.target.files?.[0] ?? null)} />
          </Field>
          {totalWarning ? <div role="alert" className="flex flex-col gap-3 border border-amber-700 p-3">
            <p>El total no coincide con las líneas. Revisa los datos.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="border border-black p-3" onClick={() => setTotalWarning(false)}>Corregir</button>
              <button disabled={exceedsStock || !file} type="submit" name="continueReview" className="bg-black p-3 text-white">Registrar para revisión</button>
            </div>
          </div> : <button className="bg-black p-3 font-semibold text-white disabled:opacity-40" disabled={exceedsStock || !file} type="submit">{saving ? 'Registrando...' : 'Registrar operación'}</button>}
        </fieldset>
      </form>
    </Modal>
  );
}
