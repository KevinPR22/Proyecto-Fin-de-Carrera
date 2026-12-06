// Tipos compartidos del Sistema de Gestión de Inventario Multialmacén.
// Compras, ventas documentadas y operaciones de almacén.

export type Unit = 'Cajas' | 'Yardas' | 'Unidades';

export type Role = 'ENCARGADO' | 'GERENTE';

export type MovementType =
  | 'ENTRADA'
  | 'SALIDA'
  | 'TRANSFERENCIA_ENTRADA'
  | 'TRANSFERENCIA_SALIDA'
  | 'AJUSTE_ENTRADA'
  | 'AJUSTE_SALIDA';

export type AdjustmentStatus = 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';

export interface Branch {
  id: string;
  code: string;
  name: string;
  address?: string;
  active: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  branchId: string | null;
}

export interface Category {
  id: string;
  name: string;
}

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string;
  categoryId: string | null;
  unit: Unit;
  active: boolean;
}

export interface Movement {
  id: string;
  productId: string;
  branchId: string;
  type: MovementType;
  quantity: number;
  unitCost: number;
  date: string;
  userId: string;
  transferId?: string;
  adjustmentId?: string;
  documentLineId?: string;
  operationId?: string;
  historical?: boolean;
  reference?: string;
}

export interface MinStock {
  productId: string;
  branchId: string;
  quantity: number;
}

export interface Adjustment {
  id: string;
  productId: string;
  branchId: string;
  type: 'ENTRADA' | 'SALIDA';
  quantity: number;
  reason: string;
  status: AdjustmentStatus;
  requestedBy: string;
  reviewedBy?: string;
  reviewedAt?: string;
  date: string;
}

/** Fila del Kardex valorizado por Promedio Ponderado */
export interface KardexRow {
  movementId: string;
  date: string;
  type: MovementType;
  reference?: string;
  inQty: number;
  outQty: number;
  unitCost: number;
  balanceQty: number;
  averageCost: number;
  balanceValue: number;
}

export interface StockAlert {
  product: Product;
  branch: Branch;
  stock: number;
  minimum: number;
}

export type TabType =
  | 'dashboard'
  | 'products'
  | 'purchases'
  | 'sales'
  | 'movements'
  | 'kardex'
  | 'adjustments'
  | 'reports'
  | 'branches'
  | 'settings';

export interface Notification {
  id: number;
  message: string;
  type: 'success' | 'error';
}


export type CommercialOperation = 'COMPRA' | 'VENTA';

export interface CommercialDocument {
  id: string;
  operacion: CommercialOperation;
  tipo: 'FACTURA' | 'BOLETA';
  serie: string;
  numero: string;
  emisor_documento: string;
  tercero_nombre: string;
  tercero_documento: string;
  fecha: string;
  id_sucursal: string;
  moneda: 'PEN';
  archivo: string | null;
  total_declarado?: number | null;
  estado: 'REGISTRADO' | 'VALIDADO' | 'ANULADO';
  creado_por: string;
  creado_en: string;
  motivo_anulacion?: string;
}

export interface DocumentLine {
  id: string;
  id_documento: string;
  id_producto: string;
  cantidad: number;
  precio_unitario: number;
}

export interface DocumentReview {
  id: string;
  id_documento: string;
  resultado: 'CONFORME' | 'OBSERVADO';
  comentario: string;
  revisado_por: string;
  revisado_en: string;
  cantidad_movimientos: number;
  detalle: { id_producto: string; documentado: number; registrado: number }[];
}
