import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readAllRows } from '../readAllRows';

const range = vi.hoisted(() => vi.fn());
const order = vi.hoisted(() => vi.fn());
const select = vi.hoisted(() => vi.fn());

vi.mock('../supabaseClient', () => ({
  supabase: { from: () => ({ select }) },
}));

beforeEach(() => {
  vi.clearAllMocks();
  select.mockReturnValue({ order });
  order.mockReturnValue({ order, range });
});

describe('Paginación de movimientos y documentos', () => {
  it('recupera las páginas restantes después de las primeras 500 filas', async () => {
    const first = Array.from({ length: 500 }, (_, id) => ({ id }));
    range.mockResolvedValueOnce({ data: first, error: null });
    range.mockResolvedValueOnce({ data: [{ id: 500 }], error: null });
    const result = await readAllRows('movimientos', 'creado_en');
    expect(result.data).toHaveLength(501);
    expect(range.mock.calls).toEqual([[0, 499], [500, 999]]);
  });

  it('descarta el resultado parcial cuando una página falla', async () => {
    range.mockResolvedValueOnce({ data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null });
    range.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'denegado' } });
    const result = await readAllRows('documentos_comerciales');
    expect(result.data).toEqual([]);
    expect(result.error?.code).toBe('42501');
  });
});
