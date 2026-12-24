// Copyright (c) 2024-2027 EVtivity. All rights reserved.
// SPDX-License-Identifier: BUSL-1.1

import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { API_BASE_URL } from './config';
import { authorizedTransfer } from './api';
import { invoicePdfFileName } from './invoices';

/**
 * Downloads an invoice PDF (GET /v1/portal/invoices/:id/pdf) into the cache
 * and opens the share sheet, so the driver can save, print or send it. Throws
 * when the download or the share fails, or when the driver signed out meanwhile.
 */
export async function shareInvoicePdf(invoice: {
  id: string;
  invoiceNumber: string;
}): Promise<void> {
  const target = new File(Paths.cache, invoicePdfFileName(invoice.invoiceNumber));
  const file = await authorizedTransfer((headers) =>
    File.downloadFileAsync(
      `${API_BASE_URL}/v1/portal/invoices/${encodeURIComponent(invoice.id)}/pdf`,
      target,
      { headers, idempotent: true },
    ),
  );
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: invoice.invoiceNumber,
  });
}
