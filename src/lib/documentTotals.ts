/** Compara al confirmar, con la tolerancia de un céntimo utilizada en la base. */
export function hasDocumentTotalMismatch(lines: { quantity: string; price: string }[], declared: string): boolean {
  if (!Number.isFinite(Number(declared)) || lines.some(line => !Number.isFinite(Number(line.quantity)) || !Number.isFinite(Number(line.price)))) return true;
  // Cantidad con 2 decimales y precio con 4: productos en millonésimas exactas.
  const sum = lines.reduce((total, line) => total + BigInt(Math.round(Number(line.quantity) * 100)) * BigInt(Math.round(Number(line.price) * 10000)), 0n);
  const stated = BigInt(Math.round(Number(declared) * 100)) * 10000n;
  const difference = sum > stated ? sum - stated : stated - sum;
  return difference > 10000n;
}
