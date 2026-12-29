import { authenticatedFetch } from '../auth';

export async function downloadProtectedExport(format: 'csv' | 'json'): Promise<void> {
  const res = await authenticatedFetch(`/api/orders/export?format=${format}`);
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crypto-mcp-orders.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
