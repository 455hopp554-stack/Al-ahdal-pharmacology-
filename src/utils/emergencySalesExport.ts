import * as XLSX from 'xlsx';
import type {
  EmergencyCatalogItem,
  EmergencyCatalogStatus,
  EmergencyPriceSource,
  EmergencySale,
  EmergencySaleItem,
  TitanSyncStatus,
} from '../types/pharmacology';
import {
  computeEmergencySaleAggregates,
  getEmergencyItemDisplayName,
  isEmergencyItemNamed,
  isEmergencyPriceDefined,
} from '../db/database';

export function translateCatalogStatus(status: EmergencyCatalogStatus): string {
  return status === 'in_database' ? 'موجود في قاعدة البيانات' : 'غير موجود (صنف مؤقت)';
}

export function translatePriceSource(source: EmergencyPriceSource): string {
  if (source === 'saved') return 'السعر المحفوظ';
  if (source === 'google') return 'البحث الإلكتروني (Google)';
  if (source === 'unspecified') return 'السعر غير محدد';
  return 'الإدخال اليدوي';
}

export function translateTitanStatus(status: TitanSyncStatus): string {
  if (status === 'entered_in_titan') return 'تم إدخاله في تيتان';
  if (status === 'reviewed') return 'تمت مراجعته';
  return 'لم يتم إدخاله';
}

export function formatEmergencyItemClipboardText(
  item: EmergencySaleItem,
  sale?: EmergencySale
): string {
  const specs = [item.strength, item.dosageForm, item.packSize].filter(Boolean).join(' • ');
  const priceDefined = isEmergencyPriceDefined(item);
  const displayName = isEmergencyItemNamed(item)
    ? item.brandName
    : getEmergencyItemDisplayName(item);
  const barcodeText =
    item.hasBarcode && item.barcode
      ? `${item.barcode}${item.barcodeValid === false ? ' [تنبيه: باركود غير قياسي]' : ''}`
      : 'صنف بدون باركود';

  const lines = [
    `الاسم التجاري: ${displayName}`,
    item.genericName ? `الاسم العلمي: ${item.genericName}` : '',
    specs ? `التركيز والشكل: ${specs}` : '',
    `الباركود: ${barcodeText}`,
    `سعر الوحدة: ${priceDefined ? `${Number(item.unitPrice).toFixed(2)} ر.س` : 'السعر غير محدد'}`,
    `الكمية: ${item.quantity}`,
    `الإجمالي قبل الخصم: ${priceDefined && item.grossTotal !== null ? `${item.grossTotal.toFixed(2)} ر.س` : 'غير محسوب (السعر غير محدد)'}`,
    `الخصم: ${priceDefined ? `${item.lineDiscount.toFixed(2)} ر.س` : '0.00 ر.س'}`,
    `الصافي النهائي: ${priceDefined && item.netTotal !== null ? `${item.netTotal.toFixed(2)} ر.س` : 'غير محسوب (السعر غير محدد)'}`,
    `تاريخ البيع: ${item.saleDateDisplay}`,
    `وقت البيع: ${item.saleTimeLocal}`,
    `رقم الفاتورة: ${item.receiptNumber}`,
    `حالة القاعدة: ${translateCatalogStatus(item.catalogStatus)}`,
    `مصدر السعر: ${translatePriceSource(item.priceSource)}${item.priceSourceNote ? ` (${item.priceSourceNote})` : ''}`,
    `حالة تيتان: ${translateTitanStatus(item.titanStatus)}`,
    item.itemNotes ? `ملاحظات الصنف: ${item.itemNotes}` : '',
    sale?.notes ? `ملاحظات الفاتورة: ${sale.notes}` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

export function buildEmergencySalesWorkbook(input: {
  sales: EmergencySale[];
  items: EmergencySaleItem[];
  title?: string;
}): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const saleMap = new Map(input.sales.map((s) => [s.id, s]));

  // Sheet 1: Detailed Items Sheet (preserving barcodes as strict text cells so leading zeros stay intact)
  const itemHeaders = [
    'رقم الفاتورة',
    'تاريخ البيع',
    'وقت البيع',
    'الاسم التجاري',
    'الاسم العلمي',
    'التركيز والشكل الصيدلاني',
    'رقم الباركود',
    'الكمية',
    'سعر الوحدة (ر.س)',
    'الإجمالي قبل الخصم',
    'الخصم',
    'الصافي النهائي',
    'حالة الصنف في قاعدة البيانات',
    'مصدر السعر',
    'حالة الإدخال في تيتان',
    'تاريخ الإدخال في تيتان',
    'ملاحظات الصنف',
  ];

  const aoaItems: unknown[][] = [itemHeaders];
  for (const item of input.items) {
    const specs = [item.strength, item.dosageForm, item.packSize].filter(Boolean).join(' • ');
    const sale = saleMap.get(item.saleId);
    const barcodeValue = item.hasBarcode && item.barcode ? item.barcode : 'بدون باركود';
    const priceDefined = isEmergencyPriceDefined(item);
    const displayName = isEmergencyItemNamed(item) ? item.brandName : 'بدون اسم';
    const barcodeNote =
      item.barcodeValid === false
        ? `[تنبيه: ${item.barcodeWarning || 'باركود غير قياسي'}]`
        : '';
    const notesCombined = [barcodeNote, item.itemNotes, sale?.notes].filter(Boolean).join(' | ') || '—';

    aoaItems.push([
      item.receiptNumber,
      item.saleDateDisplay,
      item.saleTimeLocal,
      displayName,
      item.genericName || '—',
      specs || '—',
      barcodeValue,
      item.quantity,
      priceDefined ? Number(Number(item.unitPrice).toFixed(2)) : 'السعر غير محدد',
      priceDefined && item.grossTotal !== null ? Number(item.grossTotal.toFixed(2)) : 'غير محسوب',
      priceDefined ? Number(item.lineDiscount.toFixed(2)) : 0,
      priceDefined && item.netTotal !== null ? Number(item.netTotal.toFixed(2)) : 'غير محسوب',
      translateCatalogStatus(item.catalogStatus),
      translatePriceSource(item.priceSource),
      translateTitanStatus(item.titanStatus),
      item.titanEnteredAt ? item.titanEnteredAt.slice(0, 19).replace('T', ' ') : '—',
      notesCombined,
    ]);
  }

  const wsItems = XLSX.utils.aoa_to_sheet(aoaItems);
  wsItems['!views'] = [{ RTL: true }];
  wsItems['!cols'] = [
    { wch: 20 },
    { wch: 14 },
    { wch: 12 },
    { wch: 26 },
    { wch: 24 },
    { wch: 24 },
    { wch: 22 },
    { wch: 10 },
    { wch: 17 },
    { wch: 18 },
    { wch: 12 },
    { wch: 17 },
    { wch: 24 },
    { wch: 22 },
    { wch: 20 },
    { wch: 20 },
    { wch: 30 },
  ];

  // Force barcode column (col index 6 = G) and date/time/receipt text cells as explicit text format '@'
  for (let r = 1; r <= input.items.length; r++) {
    for (const colIdx of [0, 1, 2, 6]) {
      const ref = XLSX.utils.encode_cell({ r, c: colIdx });
      const cell = wsItems[ref];
      if (cell) {
        cell.t = 's';
        cell.v = String(cell.v ?? '');
        cell.z = '@';
      }
    }
    for (const numColIdx of [8, 9, 10, 11]) {
      const ref = XLSX.utils.encode_cell({ r, c: numColIdx });
      const cell = wsItems[ref];
      if (cell && cell.t === 'n') {
        cell.z = '#,##0.00';
      }
    }
  }

  XLSX.utils.book_append_sheet(wb, wsItems, 'كشف الأصناف والمبيعات');

  // Sheet 2: Summary & Titan Reconciliation Breakdown
  const aggs = computeEmergencySaleAggregates(input.items);

  const pendingItems = input.items.filter((i) => i.titanStatus === 'pending');
  const reviewedItems = input.items.filter((i) => i.titanStatus === 'reviewed');
  const enteredItems = input.items.filter((i) => i.titanStatus === 'entered_in_titan');
  const unknownItems = input.items.filter((i) => i.catalogStatus === 'temporary_unknown');

  const pricedSumFor = (list: EmergencySaleItem[]) =>
    Number(
      list
        .filter((i) => isEmergencyPriceDefined(i))
        .reduce((s, i) => s + (i.netTotal ?? 0), 0)
        .toFixed(2)
    );

  const summaryRows: unknown[][] = [
    [input.title || 'ملخص مبيعات الطوارئ ومطابقة نظام تيتان'],
    ['تاريخ التصدير', new Date().toLocaleString('en-GB')],
    [],
    ['البند', 'العدد / القيمة'],
    ['عدد الفواتير المشمولة', new Set(input.items.map((i) => i.saleId)).size],
    ['عدد بنود الأصناف', input.items.length],
    ['إجمالي الوحدات المباعة', aggs.totalUnits],
    [
      'إجمالي المبيعات قبل الخصم (ر.س)',
      aggs.hasIncompletePrices ? 'الإجمالي غير مكتمل' : Number(aggs.pricedSubtotalGross.toFixed(2)),
    ],
    ['إجمالي الخصومات (ر.س)', Number(aggs.discountTotal.toFixed(2))],
    [
      'صافي المبيعات النهائي (ر.س)',
      aggs.hasIncompletePrices ? 'الإجمالي غير مكتمل' : Number(aggs.pricedSubtotalNet.toFixed(2)),
    ],
    ...(aggs.hasIncompletePrices
      ? [
          ['مجموع الأصناف المسعّرة قبل الخصم (ر.س)', Number(aggs.pricedSubtotalGross.toFixed(2))],
          ['صافي الأصناف المسعّرة (ر.س)', Number(aggs.pricedSubtotalNet.toFixed(2))],
          ['بنود لم يتم تحديد أسعارها', aggs.unpricedItemsCount],
        ]
      : []),
    ['بنود لم تتم إضافة أسمائها', aggs.unnamedItemsCount],
    [],
    ['حالة الإدخال في تيتان', 'عدد البنود', 'صافي المسعّر (ر.س)'],
    ['لم يتم إدخاله', pendingItems.length, pricedSumFor(pendingItems)],
    ['تمت مراجعته', reviewedItems.length, pricedSumFor(reviewedItems)],
    ['تم إدخاله في تيتان', enteredItems.length, pricedSumFor(enteredItems)],
    ['أصناف مؤقتة تحتاج استكمال في القاعدة', unknownItems.length, ''],
    [],
    ['رقم الفاتورة', 'التاريخ', 'الوقت', 'عدد الأصناف', 'الوحدات', 'الصافي (ر.س)', 'الحالة', 'المسجل'],
  ];

  for (const s of input.sales) {
    const netCell =
      s.hasIncompletePrices || s.netTotal === null
        ? `الإجمالي غير مكتمل (مسعّر ${(s.pricedSubtotalNet ?? 0).toFixed(2)})`
        : Number(s.netTotal.toFixed(2));
    summaryRows.push([
      s.receiptNumber,
      s.saleDateDisplay,
      s.saleTimeLocal,
      s.itemCount,
      s.totalUnits,
      netCell,
      s.status === 'edited' ? 'معدّلة' : 'محفوظة',
      s.createdByName,
    ]);
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!views'] = [{ RTL: true }];
  wsSummary['!cols'] = [
    { wch: 38 },
    { wch: 24 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
    { wch: 14 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص المبيعات وتيتان');

  return wb;
}

export function exportEmergencySalesXlsx(input: {
  sales: EmergencySale[];
  items: EmergencySaleItem[];
  filename?: string;
  title?: string;
}): void {
  const wb = buildEmergencySalesWorkbook(input);
  const dateTag = new Date().toISOString().slice(0, 10);
  const safeName = input.filename || `emergency-sales-titan-${dateTag}.xlsx`;
  XLSX.writeFile(wb, safeName);
}

export function exportEmergencyCatalogXlsx(input: {
  catalogItems: EmergencyCatalogItem[];
  filename?: string;
}): void {
  const wb = XLSX.utils.book_new();
  const headers = [
    'رقم الباركود',
    'صلاحية الباركود',
    'الاسم التجاري',
    'الاسم العلمي',
    'التركيز',
    'الشكل الصيدلاني',
    'العبوة',
    'السعر (ر.س)',
    'تاريخ الإضافة',
    'الوقت',
    'ملاحظات',
  ];
  const aoa: unknown[][] = [headers];
  for (const item of input.catalogItems) {
    aoa.push([
      item.barcode,
      item.barcodeValid ? 'صالح للمسح' : `غير قياسي (${item.barcodeWarning || 'تنبيه'})`,
      isEmergencyItemNamed(item) ? item.brandName : 'بدون اسم',
      item.genericName || '—',
      item.strength || '—',
      item.dosageForm || '—',
      item.packSize || '—',
      item.unitPrice !== null && item.unitPrice !== undefined
        ? Number(Number(item.unitPrice).toFixed(2))
        : 'السعر غير محدد',
      item.addedDateDisplay,
      item.addedTimeLocal,
      item.notes || '—',
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ RTL: true }];
  ws['!cols'] = [
    { wch: 22 },
    { wch: 28 },
    { wch: 24 },
    { wch: 22 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
  ];
  for (let r = 1; r <= input.catalogItems.length; r++) {
    for (const colIdx of [0, 8, 9]) {
      const ref = XLSX.utils.encode_cell({ r, c: colIdx });
      const cell = ws[ref];
      if (cell) {
        cell.t = 's';
        cell.v = String(cell.v ?? '');
        cell.z = '@';
      }
    }
    const priceCell = ws[XLSX.utils.encode_cell({ r, c: 7 })];
    if (priceCell && priceCell.t === 'n') {
      priceCell.z = '#,##0.00';
    }
  }
  XLSX.utils.book_append_sheet(wb, ws, 'الأصناف المكودة للطوارئ');
  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, input.filename || `emergency-catalog-${dateTag}.xlsx`);
}

export function buildEmergencySalesCsvContent(items: EmergencySaleItem[]): string {
  const headers = [
    'رقم الفاتورة',
    'تاريخ البيع',
    'وقت البيع',
    'الاسم التجاري',
    'الاسم العلمي',
    'التركيز والشكل',
    'الباركود',
    'الكمية',
    'سعر الوحدة',
    'الإجمالي',
    'الخصم',
    'الصافي',
    'حالة القاعدة',
    'مصدر السعر',
    'حالة تيتان',
    'ملاحظات الصنف',
  ];

  const escapeCsv = (val: unknown): string => {
    const str = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = [headers.map(escapeCsv).join(',')];
  for (const item of items) {
    const specs = [item.strength, item.dosageForm, item.packSize].filter(Boolean).join(' • ');
    const priceDefined = isEmergencyPriceDefined(item);
    rows.push(
      [
        item.receiptNumber,
        item.saleDateDisplay,
        item.saleTimeLocal,
        isEmergencyItemNamed(item) ? item.brandName : 'بدون اسم',
        item.genericName || '—',
        specs || '—',
        item.hasBarcode && item.barcode ? item.barcode : 'بدون باركود',
        item.quantity,
        priceDefined ? Number(item.unitPrice).toFixed(2) : 'السعر غير محدد',
        priceDefined && item.grossTotal !== null ? item.grossTotal.toFixed(2) : 'غير محسوب',
        priceDefined ? item.lineDiscount.toFixed(2) : '0.00',
        priceDefined && item.netTotal !== null ? item.netTotal.toFixed(2) : 'غير محسوب',
        translateCatalogStatus(item.catalogStatus),
        translatePriceSource(item.priceSource),
        translateTitanStatus(item.titanStatus),
        [
          item.barcodeValid === false ? `[تنبيه: ${item.barcodeWarning || 'باركود غير قياسي'}]` : '',
          item.itemNotes || '',
        ]
          .filter(Boolean)
          .join(' '),
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return `\uFEFF${rows.join('\n')}`;
}

export function exportEmergencySalesCsv(input: {
  items: EmergencySaleItem[];
  filename?: string;
}): void {
  const csv = buildEmergencySalesCsvContent(input.items);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const dateTag = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = input.filename || `emergency-sales-${dateTag}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

