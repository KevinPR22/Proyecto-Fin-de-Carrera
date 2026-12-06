import { readAllRows } from '../lib/readAllRows';
import { atom } from 'nanostores';
import { supabase } from '../lib/supabaseClient';
import { notify, describeDbError } from './notificationStore';
import { reloadMovements } from './inventoryStore';
import { $profile } from './authStore';
import type { CommercialDocument, DocumentLine, DocumentReview } from '../types';

export const $documents = atom<CommercialDocument[]>([]);
export const $documentLines = atom<DocumentLine[]>([]);
export const $documentsError = atom('');
export const $documentAlerts = atom<{id:string; motivos:string[]}[]>([]);
export const $documentThreshold = atom(5000);

export const $documentReviews = atom<DocumentReview[]>([]);

export async function loadDocuments(): Promise<void> {
  const [documents, lines, reviews, alerts, control] = await Promise.all([
    readAllRows<CommercialDocument>('documentos_comerciales', 'creado_en'),
    readAllRows<DocumentLine>('documento_lineas'),
    readAllRows<DocumentReview>('documento_revisiones', 'revisado_en'),
    readAllRows<{id:string;motivos:string[]}>('documento_alertas'),
    supabase.from('control_comprobantes').select('umbral').eq('id',true).single(),
  ]);
  if (documents.error || lines.error || reviews.error || alerts.error || control.error) {
    $documents.set([]);
    $documentLines.set([]);
    $documentReviews.set([]);
    $documentAlerts.set([]);
    const error = documents.error || lines.error || reviews.error || alerts.error || control.error;
    const missingSchema = error?.code === 'PGRST205' || error?.code === '42P01';
    $documentsError.set(missingSchema
      ? 'La base conectada todavía no tiene las tablas nuevas de comprobantes y revisión. Prepare una copia de pruebas y aplique las migraciones 001 a 008 antes de registrar operaciones.'
      : 'No se pudieron cargar los comprobantes. Compruebe la conexión y vuelva a iniciar sesión.');
    return;
  }
  $documents.set(documents.data.toReversed());
  $documentAlerts.set(alerts.data);
  $documentThreshold.set(Number(control.data?.umbral ?? 5000));
  $documentReviews.set(reviews.data.toReversed());
  $documentLines.set((lines.data ?? []).map(line => ({
    ...line, cantidad: Number(line.cantidad), precio_unitario: Number(line.precio_unitario),
  })) as DocumentLine[]);
  $documentsError.set('');
}

export const DOCUMENT_FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
};

export async function createDocument(
  id: string, details: Record<string, unknown>, lines: Omit<DocumentLine, 'id' | 'id_documento'>[], file: File | null,
): Promise<boolean> {
  if (!file) { notify('Adjunte el comprobante antes de registrar', 'error'); return false; }
  const extension = file ? DOCUMENT_FILE_TYPES[file.type] : null;
  if (file && (!extension || file.size === 0 || file.size > 10 * 1024 * 1024)) {
    notify('Adjunte un PDF, JPG o PNG de hasta 10 MB', 'error');
    return false;
  }
  const profile = $profile.get();
  if (!profile) { notify('Inicie sesión para adjuntar el comprobante', 'error'); return false; }
  const path = file ? profile.id + '/' + id + '/comprobante.' + extension : null;
  const upload = file && path ? await supabase.storage.from('comprobantes').upload(path, file, { upsert: false }) : {error:null};
  // En un reintento se conserva el archivo ya cargado bajo el mismo UUID.
  if (upload.error && upload.error.statusCode !== '409') {
    notify(upload.error.message, 'error');
    return false;
  }
  const { error } = await supabase.rpc('registrar_comprobante_movimientos', {
    p_id: id, p_datos: { ...details, archivo: path }, p_lineas: lines,
  });
  if (error) {
    await reloadMovements();
    notify(describeDbError(error), 'error');
    return false;
  }
  await Promise.all([loadDocuments(), reloadMovements()]);
  notify('Comprobante y movimiento registrados. La revisión del gerente se realiza por separado');
  return true;
}

export async function confirmDocumentLine(line: string, quantity: number, operation: string): Promise<boolean> {
  const { error } = await supabase.rpc('confirmar_linea_documento', {
    p_linea: line, p_cantidad: quantity, p_operacion: operation,
  });
  if (error) {
    await reloadMovements();
    notify(describeDbError(error), 'error');
    return false;
  }
  await Promise.all([reloadMovements(), loadDocuments()]);
  notify('Operación registrada y vinculada al comprobante');
  return true;
}

export async function openDocumentFile(document: CommercialDocument): Promise<void> {
  if (!document.archivo) { notify('Este comprobante no tiene adjunto', 'error'); return; }
  const { data, error } = await supabase.storage.from('comprobantes').download(document.archivo);
  if (error) {
    notify(error.message, 'error');
    return;
  }
  const url = URL.createObjectURL(data);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = document.tipo + '-' + document.serie + '-' + document.numero + '.' + document.archivo.split('.').pop();
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function cancelDocument(id: string, reason: string): Promise<boolean> {
  const { error } = await supabase.rpc('anular_documento_comercial', { p_documento: id, p_motivo: reason });
  if (error) {
    notify(describeDbError(error), 'error');
    return false;
  }
  await loadDocuments();
  notify('Comprobante anulado con su motivo registrado');
  return true;
}

export async function reviewDocument(id: string, documentId: string, result: DocumentReview['resultado'], comment: string, movementCount: number): Promise<boolean> {
  const { error } = await supabase.rpc('revisar_documento_comercial', {
    p_id: id, p_documento: documentId, p_resultado: result, p_comentario: comment, p_movimientos: movementCount,
  });
  if (error) { notify(describeDbError(error), 'error'); return false; }
  await loadDocuments();
  notify('Revisión guardada con las cantidades consultadas y su responsable');
  return true;
}

export async function saveDocumentThreshold(value:number):Promise<boolean>{
 const {error}=await supabase.from('control_comprobantes').update({umbral:value}).eq('id',true);
 if(error){notify(describeDbError(error),'error');return false;}
 await loadDocuments();notify('Umbral guardado');return true;
}
