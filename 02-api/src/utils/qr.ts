import JSZip from 'jszip';
import QRCode from 'qrcode';

export function buildTableMenuUrl(publicAppUrl: string, slug: string, tableId: string, qrToken: string): string {
  const base = publicAppUrl.replace(/\/$/, '');
  return `${base}/r/${encodeURIComponent(slug)}?table=${encodeURIComponent(tableId)}&token=${encodeURIComponent(qrToken)}`;
}

export async function generateQrPngBuffer(url: string): Promise<Buffer> {
  return QRCode.toBuffer(url, {
    type: 'png',
    width: 512,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#18181b',
      light: '#ffffff',
    },
  });
}

export async function generateQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 360,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

export async function generateAllTablesQrZip(
  restaurantName: string,
  slug: string,
  publicAppUrl: string,
  tables: Array<{ id: string; table_number: string; floor_section: string; qr_token: string }>
): Promise<Buffer> {
  const zip = new JSZip();
  const folder = zip.folder(`${slug}-qr-codes`)!;

  const manifestLines = [`Restaurant: ${restaurantName}`, `Slug: ${slug}`, ''];
  for (const t of tables) {
    const url = buildTableMenuUrl(publicAppUrl, slug, t.id, t.qr_token);
    const png = await generateQrPngBuffer(url);
    const safeNum = t.table_number.replace(/[^a-zA-Z0-9_-]/g, '_');
    folder.file(`table-${safeNum}.png`, png);
    manifestLines.push(`Table ${t.table_number} (${t.floor_section}): ${url}`);
  }
  folder.file('qr-urls.txt', manifestLines.join('\n'));

  return zip.generateAsync({ type: 'nodebuffer' });
}
