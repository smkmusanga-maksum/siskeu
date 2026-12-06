import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  AuthUser,
  ClassStudentCardsResponse,
  ExpenseCategorySummary,
  ExpenseMonthlySummary,
  ExpenseRecord,
  ExpenseYearlySummary,
  PaymentRecord,
  ReportScope,
  ReportSummaryRow,
  SchoolProfile,
  StudentCardData,
} from '../types';
import {
  categoryLabel,
  expenseModuleLabel,
  formatIndonesianDate,
  formatRupiah,
  getReportMeta,
  MONTHS_ID,
  paymentMethodLabel,
  statusLabel,
  terbilangRupiah,
} from './formatters';

const FULL_REPORT_SCOPE: ReportScope = {
  isIntegrated: true,
  canPpdb: true,
  canSpp: true,
  canSpp1: true,
  canSpp2: true,
  canPengembangan: true,
  forcedCampusId: null,
};

function dataUrlToUint8Array(dataUrl?: string): { bytes: Uint8Array; type: 'png' | 'jpg' } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const parts = dataUrl.split(',');
  if (parts.length !== 2) return null;
  const mime = parts[0];
  const type = mime.includes('png') ? 'png' : 'jpg';
  const binary = atob(parts[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, type };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

interface SignatoryOverride {
  officerName?: string | null;
  officerNip?: string | null;
  officerRole?: string | null;
}

function resolveSignatories(
  profile: SchoolProfile,
  activeUser?: AuthUser | null,
  override?: SignatoryOverride
) {
  const principalName = profile.principal_name || '';
  const principalNip = profile.principal_nip ? `NIP/NIY. ${profile.principal_nip}` : 'NIP/NIY. -';

  const hasNonAdminOfficer = Boolean(
    override?.officerName && override?.officerRole && override.officerRole !== 'super_admin'
  );
  const useActiveAsTreasurer = !hasNonAdminOfficer && activeUser && activeUser.role !== 'super_admin';

  const treasurerTitle = hasNonAdminOfficer || useActiveAsTreasurer ? 'Bendahara Terkait' : 'Bendahara Utama';
  const treasurerName = hasNonAdminOfficer
    ? String(override!.officerName)
    : useActiveAsTreasurer
      ? activeUser!.name
      : profile.treasurer_name || activeUser?.name || '';
  const treasurerNipRaw = hasNonAdminOfficer
    ? override?.officerNip || profile.treasurer_nip
    : useActiveAsTreasurer
      ? activeUser!.nip_niy || profile.treasurer_nip
      : profile.treasurer_nip;
  const treasurerNip = treasurerNipRaw ? `NIP/NIY. ${treasurerNipRaw}` : 'NIP/NIY. -';

  return {
    principalName,
    principalNip,
    treasurerTitle,
    treasurerName,
    treasurerNip,
  };
}

// ==========================================
// 1. EXCEL EXPORTS (.xlsx)
// ==========================================
export function exportReportToExcel(
  rows: ReportSummaryRow[],
  grandTotals: Record<string, number>,
  profile: SchoolProfile,
  filterSubtitle: string,
  scope: ReportScope = FULL_REPORT_SCOPE
): void {
  const meta = getReportMeta(scope);
  const headerCols: string[] = ['No', 'NISN', 'Nama Siswa', 'Kampus', 'Kelas', 'Jurusan'];
  if (scope.canPpdb) {
    headerCols.push('PPDB / Seragam', 'Potongan Beasiswa');
  }
  if (scope.canSpp) {
    headerCols.push('SPP');
  }
  if (scope.canPengembangan) {
    headerCols.push('Pengembangan');
  }
  headerCols.push('Total Tagihan Bersih', 'Sudah Dibayar', 'Sisa Tunggakan', 'Status');

  const sheetData: Array<Array<string | number>> = [
    [profile.name.toUpperCase()],
    [profile.address],
    [`Telp: ${profile.phone || '-'} | Email: ${profile.email || '-'}`],
    [''],
    [meta.docTitle],
    [filterSubtitle],
    [''],
    headerCols,
  ];

  rows.forEach((r, idx) => {
    const rowArr: Array<string | number> = [
      idx + 1,
      r.nisn,
      r.full_name,
      r.campus_name,
      r.class_name,
      r.major_code,
    ];
    if (scope.canPpdb) {
      rowArr.push(r.ppdb_gross, r.scholarship_discount);
    }
    if (scope.canSpp) {
      rowArr.push(r.spp_total);
    }
    if (scope.canPengembangan) {
      rowArr.push(r.pengembangan_total);
    }
    rowArr.push(r.total_net, r.total_paid, r.total_remaining, statusLabel(r.payment_status));
    sheetData.push(rowArr);
  });

  const totalRow: Array<string | number> = ['', '', 'TOTAL KESELURUHAN', '', '', ''];
  if (scope.canPpdb) {
    totalRow.push(grandTotals.ppdb_gross || 0, grandTotals.scholarship_discount || 0);
  }
  if (scope.canSpp) {
    totalRow.push(grandTotals.spp_total || 0);
  }
  if (scope.canPengembangan) {
    totalRow.push(grandTotals.pengembangan_total || 0);
  }
  totalRow.push(grandTotals.total_net || 0, grandTotals.total_paid || 0, grandTotals.total_remaining || 0, '');
  sheetData.push(totalRow);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  const cols: Array<{ wch: number }> = [
    { wch: 5 },
    { wch: 14 },
    { wch: 26 },
    { wch: 18 },
    { wch: 12 },
    { wch: 10 },
  ];
  if (scope.canPpdb) cols.push({ wch: 16 }, { wch: 18 });
  if (scope.canSpp) cols.push({ wch: 15 });
  if (scope.canPengembangan) cols.push({ wch: 16 });
  cols.push({ wch: 20 }, { wch: 16 }, { wch: 16 }, { wch: 14 });
  ws['!cols'] = cols;
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Keuangan');
  XLSX.writeFile(wb, `Laporan_Rekap_Keuangan_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportStudentCardToExcel(
  card: StudentCardData,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): void {
  const { student, invoices, payments } = card;
  const sig = resolveSignatories(profile, activeUser);
  const printDate = formatIndonesianDate();

  const rows: Array<Array<string | number>> = [
    [profile.name.toUpperCase()],
    ['KARTU TAGIHAN & RINCIAN PEMBAYARAN SISWA'],
    [''],
    ['NISN', student.nisn, 'Kampus', student.campus_name],
    ['Nama Siswa', student.full_name, 'Kelas / Jurusan', `${student.class_name} (${student.major_code})`],
    ['Tahun Ajaran', student.academic_year_name, 'Status', student.enrollment_status],
    [''],
    ['RINCIAN TAGIHAN'],
    ['No Tagihan', 'Kategori', 'Uraian Tagihan', 'Tagihan Awal', 'Beasiswa/Potongan', 'Tagihan Bersih', 'Dibayar', 'Sisa', 'Status'],
  ];

  for (const inv of invoices) {
    rows.push([
      inv.invoice_number,
      categoryLabel(inv.category),
      inv.title,
      inv.gross_amount,
      inv.discount_amount,
      inv.net_amount,
      inv.paid_amount,
      Math.max(0, inv.net_amount - inv.paid_amount),
      statusLabel(inv.status),
    ]);
  }

  rows.push([''], ['RIWAYAT PEMBAYARAN']);
  rows.push(['No Kwitansi', 'Tanggal', 'Tagihan', 'Metode', 'Nominal Dibayar', 'Petugas']);
  for (const pay of payments) {
    rows.push([
      pay.receipt_number,
      pay.payment_date,
      pay.invoice_title,
      pay.payment_method,
      pay.amount,
      pay.receiver_name || '-',
    ]);
  }

  rows.push(
    [''],
    ['Mengetahui,', '', '', '', '', `${profile.city ? `${profile.city}, ` : ''}${printDate}`],
    ['Kepala Sekolah', '', '', '', '', sig.treasurerTitle],
    [''],
    [''],
    [sig.principalName, '', '', '', '', sig.treasurerName],
    [sig.principalNip, '', '', '', '', sig.treasurerNip]
  );

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 18 },
    { wch: 34 },
    { wch: 15 },
    { wch: 18 },
    { wch: 16 },
    { wch: 15 },
    { wch: 15 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Kartu_Tagihan');
  XLSX.writeFile(wb, `Kartu_Tagihan_${student.nisn}_${student.full_name.replace(/\s+/g, '_')}.xlsx`);
}

// ==========================================
// 2. PDF EXPORTS (.pdf) WITH KOP SURAT & TTD
// ==========================================
function drawPdfKopSurat(doc: jsPDF, profile: SchoolProfile): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;

  if (profile.logo_data_url) {
    try {
      const fmt = profile.logo_data_url.includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(profile.logo_data_url, fmt, marginX, 10, 20, 20);
    } catch {
      // ignore invalid image
    }
  }

  const textCenterX = pageWidth / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(profile.name.toUpperCase(), textCenterX, 15, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const npsnLine = profile.npsn ? `NPSN: ${profile.npsn} · ` : '';
  doc.text(`${npsnLine}${profile.address}`, textCenterX, 20.5, { align: 'center' });
  doc.text(
    `Telp: ${profile.phone || '-'} · Email: ${profile.email || '-'} · Web: ${profile.website || '-'}`,
    textCenterX,
    25.5,
    { align: 'center' }
  );

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.line(marginX, 31, pageWidth - marginX, 31);
  doc.setLineWidth(0.25);
  doc.line(marginX, 32.3, pageWidth - marginX, 32.3);

  return 38;
}

function drawPdfSignatureFooter(
  doc: jsPDF,
  startY: number,
  profile: SchoolProfile,
  activeUser?: AuthUser | null,
  options: { compact?: boolean; dateStr?: string; override?: SignatoryOverride } = {}
): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  const compact = Boolean(options.compact);
  const blockHeight = compact ? 33 : 38;
  let y = startY + (compact ? 4.5 : 8);
  if (y + blockHeight > pageHeight - 10) {
    doc.addPage();
    y = 18;
  }

  const sig = resolveSignatories(profile, activeUser, options.override);
  const leftX = compact ? 18 : 24;
  const rightX = pageWidth - (compact ? 74 : 78);
  const printDate = formatIndonesianDate(options.dateStr);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compact ? 8 : 9);
  doc.setTextColor(15, 23, 42);

  const lineGap = compact ? 4 : 4.5;
  doc.text('Mengetahui,', leftX, y);
  doc.text('Kepala Sekolah', leftX, y + lineGap);

  doc.text(`${profile.city ? `${profile.city}, ` : ''}${printDate}`, rightX, y);
  doc.text(sig.treasurerTitle, rightX, y + lineGap);

  const imgTop = y + (compact ? 5 : 6);
  const stampSize = compact ? 17 : 22;
  const sigW = compact ? 28 : 34;
  const sigH = compact ? 13 : 16;

  if (profile.stamp_url) {
    try {
      const fmt = profile.stamp_url.includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(profile.stamp_url, fmt, leftX - 4, imgTop, stampSize, stampSize);
    } catch {
      // ignore
    }
  }
  if (profile.principal_signature_url) {
    try {
      const fmt = profile.principal_signature_url.includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(profile.principal_signature_url, fmt, leftX + 2, imgTop + 1, sigW, sigH);
    } catch {
      // ignore
    }
  }
  if (profile.treasurer_signature_url) {
    try {
      const fmt = profile.treasurer_signature_url.includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(profile.treasurer_signature_url, fmt, rightX + 2, imgTop + 1, sigW, sigH);
    } catch {
      // ignore
    }
  }

  const nameY = y + (compact ? 22 : 27);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 8 : 9);
  doc.text(sig.principalName, leftX, nameY);
  doc.text(sig.treasurerName, rightX, nameY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(compact ? 7.5 : 8.5);
  doc.text(sig.principalNip, leftX, nameY + 4);
  doc.text(sig.treasurerNip, rightX, nameY + 4);

  return nameY + 8;
}

export function exportReportToPdf(
  rows: ReportSummaryRow[],
  grandTotals: Record<string, number>,
  profile: SchoolProfile,
  filterSubtitle: string,
  activeUser?: AuthUser | null,
  scope: ReportScope = FULL_REPORT_SCOPE
): void {
  const meta = getReportMeta(scope);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  let y = drawPdfKopSurat(doc, profile);

  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(meta.docTitle, pageWidth / 2, y, { align: 'center' });
  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(filterSubtitle, pageWidth / 2, y, { align: 'center' });
  y += 5;

  const headRow: string[] = ['No', 'NISN', 'Nama Siswa', 'Kampus / Kelas'];
  if (scope.canPpdb) headRow.push('PPDB / Seragam', 'Beasiswa');
  if (scope.canSpp) headRow.push('SPP');
  if (scope.canPengembangan) headRow.push('Pengembangan');
  headRow.push('Total Bersih', 'Terbayar', 'Tunggakan', 'Status');

  const body = rows.map((r, idx) => {
    const row: string[] = [
      String(idx + 1),
      r.nisn,
      r.full_name,
      `${r.campus_name.replace('Kampus ', 'K')}\n${r.class_name}`,
    ];
    if (scope.canPpdb) {
      row.push(formatRupiah(r.ppdb_gross), formatRupiah(r.scholarship_discount));
    }
    if (scope.canSpp) row.push(formatRupiah(r.spp_total));
    if (scope.canPengembangan) row.push(formatRupiah(r.pengembangan_total));
    row.push(
      formatRupiah(r.total_net),
      formatRupiah(r.total_paid),
      formatRupiah(r.total_remaining),
      statusLabel(r.payment_status)
    );
    return row;
  });

  const totalRow: string[] = ['', '', 'TOTAL KESELURUHAN', ''];
  if (scope.canPpdb) {
    totalRow.push(
      formatRupiah(grandTotals.ppdb_gross || 0),
      formatRupiah(grandTotals.scholarship_discount || 0)
    );
  }
  if (scope.canSpp) totalRow.push(formatRupiah(grandTotals.spp_total || 0));
  if (scope.canPengembangan) totalRow.push(formatRupiah(grandTotals.pengembangan_total || 0));
  totalRow.push(
    formatRupiah(grandTotals.total_net || 0),
    formatRupiah(grandTotals.total_paid || 0),
    formatRupiah(grandTotals.total_remaining || 0),
    ''
  );
  body.push(totalRow);

  const columnStyles: Record<number, { halign?: 'left' | 'center' | 'right'; cellWidth?: number; fontStyle?: 'bold' | 'normal' }> = {
    0: { halign: 'center', cellWidth: 8 },
  };
  const numericStartIdx = 4;
  const totalCols = headRow.length;
  for (let c = numericStartIdx; c < totalCols - 1; c++) {
    const isTotalNetOrRemaining = c === totalCols - 4 || c === totalCols - 2;
    columnStyles[c] = isTotalNetOrRemaining ? { halign: 'right', fontStyle: 'bold' } : { halign: 'right' };
  }
  columnStyles[totalCols - 1] = { halign: 'center' };

  autoTable(doc, {
    startY: y,
    head: [headRow],
    body,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
    columnStyles,
    didParseCell(data) {
      if (data.row.index === body.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [241, 245, 249];
      }
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 40;
  drawPdfSignatureFooter(doc, finalY, profile, activeUser);
  doc.save(`Laporan_Rekap_Keuangan_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportStudentCardToPdf(
  card: StudentCardData,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): void {
  const { student, invoices, payments } = card;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawPdfKopSurat(doc, profile);

  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('KARTU TAGIHAN & RINCIAN KEUANGAN SISWA', pageWidth / 2, y, { align: 'center' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`NISN: ${student.nisn}`, 14, y);
  doc.text(`Kampus: ${student.campus_name}`, 110, y);
  y += 5;
  doc.text(`Nama Siswa: ${student.full_name}`, 14, y);
  doc.text(`Kelas / Jurusan: ${student.class_name} (${student.major_code})`, 110, y);
  y += 5;
  doc.text(`Tahun Ajaran: ${student.academic_year_name}`, 14, y);
  doc.text(`Status Siswa: ${student.enrollment_status}`, 110, y);
  y += 6;

  const invRows = invoices.map((inv) => [
    inv.invoice_number,
    categoryLabel(inv.category),
    inv.title,
    formatRupiah(inv.gross_amount),
    formatRupiah(inv.discount_amount),
    formatRupiah(inv.net_amount),
    formatRupiah(inv.paid_amount),
    formatRupiah(Math.max(0, inv.net_amount - inv.paid_amount)),
    statusLabel(inv.status),
  ]);

  autoTable(doc, {
    startY: y,
    head: [['No Tagihan', 'Pos', 'Uraian', 'Tagihan', 'Beasiswa', 'Bersih', 'Dibayar', 'Sisa', 'Status']],
    body: invRows.length > 0 ? invRows : [['-', '-', 'Belum ada tagihan', '-', '-', '-', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'center' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 30) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Riwayat Pembayaran Tercatat', 14, y);
  y += 3;

  const payRows = payments.map((p) => [
    p.receipt_number,
    formatIndonesianDate(p.payment_date),
    p.invoice_title,
    p.payment_method,
    formatRupiah(p.amount),
    p.receiver_name || '-',
  ]);

  autoTable(doc, {
    startY: y,
    head: [['No Kwitansi', 'Tanggal', 'Tagihan', 'Metode', 'Nominal', 'Petugas']],
    body: payRows.length > 0 ? payRows : [['-', '-', 'Belum ada riwayat pembayaran', '-', '-', '-']],
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [51, 65, 85], textColor: 255 },
    columnStyles: { 4: { halign: 'right', fontStyle: 'bold' } },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 30;
  drawPdfSignatureFooter(doc, finalY, profile, activeUser);
  doc.save(`Kartu_Tagihan_${student.nisn}_${student.full_name.replace(/\s+/g, '_')}.pdf`);
}

// ==========================================
// 3. WORD EXPORTS (.docx) WITH KOP SURAT & TTD
// ==========================================
function buildDocxKopSurat(profile: SchoolProfile): Array<Paragraph | Table> {
  const logoImg = dataUrlToUint8Array(profile.logo_data_url);
  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };

  const kopTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.DOUBLE, size: 12, color: '0F172A' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 14, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: logoImg
              ? [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new ImageRun({
                        data: logoImg.bytes,
                        type: logoImg.type,
                        transformation: { width: 56, height: 56 },
                      }),
                    ],
                  }),
                ]
              : [new Paragraph('')],
          }),
          new TableCell({
            width: { size: 86, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: profile.name.toUpperCase(), bold: true, size: 28, color: '0F172A' }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `${profile.npsn ? `NPSN: ${profile.npsn} · ` : ''}${profile.address}`,
                    size: 18,
                    color: '334155',
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: 120 },
                children: [
                  new TextRun({
                    text: `Telp: ${profile.phone || '-'} · Email: ${profile.email || '-'} · ${profile.website || ''}`,
                    size: 17,
                    color: '475569',
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  return [kopTable, new Paragraph({ text: '', spacing: { after: 160 } })];
}

function buildDocxSignatureBlock(
  profile: SchoolProfile,
  activeUser?: AuthUser | null,
  options: { compact?: boolean; dateStr?: string; override?: SignatoryOverride } = {}
): Table {
  const sig = resolveSignatories(profile, activeUser, options.override);
  const printDate = formatIndonesianDate(options.dateStr);
  const principalImg = dataUrlToUint8Array(profile.principal_signature_url);
  const treasurerImg = dataUrlToUint8Array(profile.treasurer_signature_url);
  const compact = Boolean(options.compact);
  const fontSize = compact ? 17 : 19;
  const nipFontSize = compact ? 16 : 18;

  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };

  const makeSigImageParagraph = (img: { bytes: Uint8Array; type: 'png' | 'jpg' } | null) =>
    img
      ? new Paragraph({
          spacing: { before: compact ? 50 : 80, after: compact ? 50 : 80 },
          children: [
            new ImageRun({
              data: img.bytes,
              type: img.type,
              transformation: { width: compact ? 92 : 110, height: compact ? 42 : 50 },
            }),
          ],
        })
      : new Paragraph({ text: '', spacing: { before: compact ? 280 : 420, after: compact ? 140 : 200 } });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({ children: [new TextRun({ text: 'Mengetahui,', size: fontSize })] }),
              new Paragraph({ children: [new TextRun({ text: 'Kepala Sekolah', size: fontSize })] }),
              makeSigImageParagraph(principalImg),
              new Paragraph({ children: [new TextRun({ text: sig.principalName, bold: true, size: fontSize })] }),
              new Paragraph({ children: [new TextRun({ text: sig.principalNip, size: nipFontSize, color: '475569' })] }),
            ],
          }),
          new TableCell({
            width: { size: 50, type: WidthType.PERCENTAGE },
            borders: noBorder,
            children: [
              new Paragraph({
                children: [new TextRun({ text: `${profile.city ? `${profile.city}, ` : ''}${printDate}`, size: fontSize })],
              }),
              new Paragraph({ children: [new TextRun({ text: sig.treasurerTitle, size: fontSize })] }),
              makeSigImageParagraph(treasurerImg),
              new Paragraph({ children: [new TextRun({ text: sig.treasurerName, bold: true, size: fontSize })] }),
              new Paragraph({ children: [new TextRun({ text: sig.treasurerNip, size: nipFontSize, color: '475569' })] }),
            ],
          }),
        ],
      }),
    ],
  });
}

function makeCell(text: string, opts: { bold?: boolean; right?: boolean; header?: boolean } = {}): TableCell {
  return new TableCell({
    shading: opts.header ? { fill: '0F766E' } : undefined,
    children: [
      new Paragraph({
        alignment: opts.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts.bold || opts.header,
            size: 16,
            color: opts.header ? 'FFFFFF' : '0F172A',
          }),
        ],
      }),
    ],
  });
}

export async function exportReportToDocx(
  rows: ReportSummaryRow[],
  grandTotals: Record<string, number>,
  profile: SchoolProfile,
  filterSubtitle: string,
  activeUser?: AuthUser | null,
  scope: ReportScope = FULL_REPORT_SCOPE
): Promise<void> {
  const meta = getReportMeta(scope);
  const headerCells: TableCell[] = [
    makeCell('No', { header: true }),
    makeCell('NISN / Nama Siswa', { header: true }),
    makeCell('Kampus / Kelas', { header: true }),
  ];
  if (scope.canPpdb) {
    headerCells.push(makeCell('PPDB Seragam', { header: true, right: true }), makeCell('Beasiswa', { header: true, right: true }));
  }
  if (scope.canSpp) headerCells.push(makeCell('SPP', { header: true, right: true }));
  if (scope.canPengembangan) headerCells.push(makeCell('Pengembangan', { header: true, right: true }));
  headerCells.push(
    makeCell('Total Bersih', { header: true, right: true }),
    makeCell('Dibayar', { header: true, right: true }),
    makeCell('Tunggakan', { header: true, right: true }),
    makeCell('Status', { header: true })
  );

  const headerRow = new TableRow({ children: headerCells });

  const dataRows = rows.map((r, i) => {
    const cells: TableCell[] = [
      makeCell(String(i + 1)),
      makeCell(`${r.nisn} - ${r.full_name}`),
      makeCell(`${r.campus_name} / ${r.class_name}`),
    ];
    if (scope.canPpdb) {
      cells.push(makeCell(formatRupiah(r.ppdb_gross), { right: true }), makeCell(formatRupiah(r.scholarship_discount), { right: true }));
    }
    if (scope.canSpp) cells.push(makeCell(formatRupiah(r.spp_total), { right: true }));
    if (scope.canPengembangan) cells.push(makeCell(formatRupiah(r.pengembangan_total), { right: true }));
    cells.push(
      makeCell(formatRupiah(r.total_net), { right: true, bold: true }),
      makeCell(formatRupiah(r.total_paid), { right: true }),
      makeCell(formatRupiah(r.total_remaining), { right: true, bold: true }),
      makeCell(statusLabel(r.payment_status))
    );
    return new TableRow({ children: cells });
  });

  const totalCells: TableCell[] = [
    makeCell('', { bold: true }),
    makeCell('TOTAL KESELURUHAN', { bold: true }),
    makeCell('', { bold: true }),
  ];
  if (scope.canPpdb) {
    totalCells.push(
      makeCell(formatRupiah(grandTotals.ppdb_gross || 0), { right: true, bold: true }),
      makeCell(formatRupiah(grandTotals.scholarship_discount || 0), { right: true, bold: true })
    );
  }
  if (scope.canSpp) totalCells.push(makeCell(formatRupiah(grandTotals.spp_total || 0), { right: true, bold: true }));
  if (scope.canPengembangan) {
    totalCells.push(makeCell(formatRupiah(grandTotals.pengembangan_total || 0), { right: true, bold: true }));
  }
  totalCells.push(
    makeCell(formatRupiah(grandTotals.total_net || 0), { right: true, bold: true }),
    makeCell(formatRupiah(grandTotals.total_paid || 0), { right: true, bold: true }),
    makeCell(formatRupiah(grandTotals.total_remaining || 0), { right: true, bold: true }),
    makeCell('', { bold: true })
  );
  const totalRow = new TableRow({ children: totalCells });

  const doc = new Document({
    sections: [
      {
        properties: { page: { size: { orientation: 'landscape' } } },
        children: [
          ...buildDocxKopSurat(profile),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: meta.docTitle,
                bold: true,
                size: 24,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: [new TextRun({ text: filterSubtitle, size: 18, color: '475569' })],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [headerRow, ...dataRows, totalRow],
          }),
          new Paragraph({ text: '', spacing: { after: 280 } }),
          buildDocxSignatureBlock(profile, activeUser),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `Laporan_Rekap_Keuangan_${new Date().toISOString().slice(0, 10)}.docx`);
}

export async function exportStudentCardToDocx(
  card: StudentCardData,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): Promise<void> {
  const { student, invoices, payments } = card;

  const invHeader = new TableRow({
    children: [
      makeCell('No Tagihan', { header: true }),
      makeCell('Pos Tagihan', { header: true }),
      makeCell('Uraian', { header: true }),
      makeCell('Bersih', { header: true, right: true }),
      makeCell('Dibayar', { header: true, right: true }),
      makeCell('Sisa', { header: true, right: true }),
      makeCell('Status', { header: true }),
    ],
  });

  const invRows = invoices.map(
    (inv) =>
      new TableRow({
        children: [
          makeCell(inv.invoice_number),
          makeCell(categoryLabel(inv.category)),
          makeCell(inv.title),
          makeCell(formatRupiah(inv.net_amount), { right: true }),
          makeCell(formatRupiah(inv.paid_amount), { right: true }),
          makeCell(formatRupiah(Math.max(0, inv.net_amount - inv.paid_amount)), { right: true, bold: true }),
          makeCell(statusLabel(inv.status)),
        ],
      })
  );

  const payHeader = new TableRow({
    children: [
      makeCell('No Kwitansi', { header: true }),
      makeCell('Tanggal', { header: true }),
      makeCell('Tagihan', { header: true }),
      makeCell('Metode', { header: true }),
      makeCell('Nominal', { header: true, right: true }),
    ],
  });

  const payRows = payments.map(
    (p) =>
      new TableRow({
        children: [
          makeCell(p.receipt_number),
          makeCell(formatIndonesianDate(p.payment_date)),
          makeCell(p.invoice_title),
          makeCell(p.payment_method),
          makeCell(formatRupiah(p.amount), { right: true, bold: true }),
        ],
      })
  );

  const doc = new Document({
    sections: [
      {
        children: [
          ...buildDocxKopSurat(profile),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [
              new TextRun({ text: 'KARTU TAGIHAN & RINCIAN PEMBAYARAN SISWA', bold: true, size: 24 }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun({ text: `NISN: ${student.nisn}   ·   Nama: ${student.full_name}`, bold: true, size: 19 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: `Kampus: ${student.campus_name}   ·   Kelas: ${student.class_name} (${student.major_code})   ·   TA: ${student.academic_year_name}`,
                size: 18,
                color: '475569',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [new TextRun({ text: 'Daftar Tagihan Siswa', bold: true, size: 20 })],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [invHeader, ...(invRows.length ? invRows : [new TableRow({ children: [makeCell('Belum ada tagihan')] })])],
          }),
          new Paragraph({
            spacing: { before: 220, after: 80 },
            children: [new TextRun({ text: 'Riwayat Pembayaran', bold: true, size: 20 })],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [payHeader, ...(payRows.length ? payRows : [new TableRow({ children: [makeCell('Belum ada pembayaran')] })])],
          }),
          new Paragraph({ text: '', spacing: { after: 280 } }),
          buildDocxSignatureBlock(profile, activeUser),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `Kartu_Tagihan_${student.nisn}_${student.full_name.replace(/\s+/g, '_')}.docx`);
}

// ==========================================
// 4. BULK PER-CLASS STUDENT CARDS (1 FILE = 1 PAGE PER STUDENT WITH KOP & TTD)
// ==========================================
function classSlug(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function makeUniqueSheetName(base: string, used: Set<string>): string {
  const cleaned = base.replace(/[:\\/?*\[\]]/g, '').trim() || 'Siswa';
  let candidate = cleaned.slice(0, 31);
  let counter = 2;
  while (used.has(candidate)) {
    const suffix = `_${counter++}`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate);
  return candidate;
}

export function exportClassStudentCardsToExcel(
  data: ClassStudentCardsResponse,
  profile: SchoolProfile,
  filterSubtitle: string,
  activeUser?: AuthUser | null
): void {
  const { schoolClass, students, reportScope } = data;
  const meta = getReportMeta(reportScope);
  const sig = resolveSignatories(profile, activeUser);
  const printDate = formatIndonesianDate();

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>(['Ringkasan_Kelas']);

  const summaryRows: Array<Array<string | number>> = [
    [profile.name.toUpperCase()],
    [profile.address],
    [`Telp: ${profile.phone || '-'} | Email: ${profile.email || '-'}`],
    [''],
    [`RINGKASAN TAGIHAN PER SISWA — KELAS ${schoolClass.name.toUpperCase()}`],
    [`${meta.docTitle} · ${schoolClass.campus_name} (${schoolClass.major_code}) · ${filterSubtitle}`],
    [''],
    ['No', 'NISN', 'Nama Siswa', 'Tagihan Awal', 'Beasiswa/Potongan', 'Tagihan Bersih', 'Sudah Dibayar', 'Sisa Tunggakan', 'Status'],
  ];

  let classGross = 0;
  let classDiscount = 0;
  let classNet = 0;
  let classPaid = 0;
  let classRemaining = 0;

  students.forEach((item, idx) => {
    const { student, invoices, payments, totals } = item;
    classGross += totals.total_gross;
    classDiscount += totals.total_discount;
    classNet += totals.total_net;
    classPaid += totals.total_paid;
    classRemaining += totals.total_remaining;

    summaryRows.push([
      idx + 1,
      student.nisn,
      student.full_name,
      totals.total_gross,
      totals.total_discount,
      totals.total_net,
      totals.total_paid,
      totals.total_remaining,
      statusLabel(totals.payment_status),
    ]);

    const studentRows: Array<Array<string | number>> = [
      [profile.name.toUpperCase()],
      [`${profile.npsn ? `NPSN: ${profile.npsn} · ` : ''}${profile.address}`],
      [`Telp: ${profile.phone || '-'} | Email: ${profile.email || '-'} | ${profile.website || ''}`],
      [''],
      ['KARTU TAGIHAN & RINCIAN KEUANGAN SISWA'],
      [`${meta.docTitle} · ${filterSubtitle}`],
      [''],
      ['NISN', student.nisn, '', 'Kampus', student.campus_name],
      ['Nama Siswa', student.full_name, '', 'Kelas / Jurusan', `${schoolClass.name} (${schoolClass.major_code})`],
      ['Tahun Ajaran', schoolClass.academic_year_name, '', 'Status Tagihan', statusLabel(totals.payment_status)],
      [''],
      ['RINCIAN TAGIHAN'],
      ['No Tagihan', 'Pos Tagihan', 'Uraian Tagihan', 'Jatuh Tempo', 'Tagihan Awal', 'Beasiswa/Potongan', 'Tagihan Bersih', 'Dibayar', 'Sisa', 'Status'],
    ];

    if (invoices.length === 0) {
      studentRows.push(['-', '-', 'Belum ada tagihan pada periode/modul ini', '-', 0, 0, 0, 0, 0, '-']);
    } else {
      for (const inv of invoices) {
        studentRows.push([
          inv.invoice_number,
          categoryLabel(inv.category),
          inv.title,
          inv.due_date,
          inv.gross_amount,
          inv.discount_amount,
          inv.net_amount,
          inv.paid_amount,
          Math.max(0, inv.net_amount - inv.paid_amount),
          statusLabel(inv.status),
        ]);
      }
    }

    studentRows.push([
      '',
      '',
      'TOTAL TAGIHAN SISWA',
      '',
      totals.total_gross,
      totals.total_discount,
      totals.total_net,
      totals.total_paid,
      totals.total_remaining,
      statusLabel(totals.payment_status),
    ]);

    studentRows.push([''], ['RIWAYAT PEMBAYARAN TERCATAT']);
    studentRows.push(['No Kwitansi', 'Tanggal', 'Tagihan', 'Metode', 'Nominal Dibayar', 'Petugas']);
    if (payments.length === 0) {
      studentRows.push(['-', '-', 'Belum ada riwayat pembayaran', '-', 0, '-']);
    } else {
      for (const pay of payments) {
        studentRows.push([
          pay.receipt_number,
          pay.payment_date,
          pay.invoice_title,
          pay.payment_method,
          pay.amount,
          pay.receiver_name || '-',
        ]);
      }
    }

    studentRows.push(
      [''],
      ['Mengetahui,', '', '', '', '', '', `${profile.city ? `${profile.city}, ` : ''}${printDate}`],
      ['Kepala Sekolah', '', '', '', '', '', sig.treasurerTitle],
      [''],
      [''],
      [sig.principalName, '', '', '', '', '', sig.treasurerName],
      [sig.principalNip, '', '', '', '', '', sig.treasurerNip]
    );

    const wsStudent = XLSX.utils.aoa_to_sheet(studentRows);
    wsStudent['!cols'] = [
      { wch: 22 },
      { wch: 18 },
      { wch: 32 },
      { wch: 14 },
      { wch: 15 },
      { wch: 17 },
      { wch: 16 },
      { wch: 15 },
      { wch: 15 },
      { wch: 13 },
    ];
    const sheetName = makeUniqueSheetName(`${idx + 1}_${student.full_name}`, usedSheetNames);
    XLSX.utils.book_append_sheet(wb, wsStudent, sheetName);
  });

  summaryRows.push(
    ['', '', `TOTAL KELAS ${schoolClass.name}`, classGross, classDiscount, classNet, classPaid, classRemaining, ''],
    [''],
    ['Mengetahui,', '', '', '', '', `${profile.city ? `${profile.city}, ` : ''}${printDate}`],
    ['Kepala Sekolah', '', '', '', '', sig.treasurerTitle],
    [''],
    [''],
    [sig.principalName, '', '', '', '', sig.treasurerName],
    [sig.principalNip, '', '', '', '', sig.treasurerNip]
  );

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 28 },
    { wch: 15 },
    { wch: 17 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan_Kelas');

  XLSX.writeFile(
    wb,
    `Laporan_Per_Siswa_Kelas_${classSlug(schoolClass.name)}_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportClassStudentCardsToPdf(
  data: ClassStudentCardsResponse,
  profile: SchoolProfile,
  filterSubtitle: string,
  activeUser?: AuthUser | null
): void {
  const { schoolClass, students, reportScope } = data;
  const meta = getReportMeta(reportScope);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  students.forEach((item, idx) => {
    if (idx > 0) {
      doc.addPage();
    }

    const { student, invoices, payments, totals } = item;
    let y = drawPdfKopSurat(doc, profile);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('KARTU TAGIHAN & RINCIAN KEUANGAN SISWA', pageWidth / 2, y, { align: 'center' });
    y += 4.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(`${meta.docTitle} · ${filterSubtitle}`, pageWidth / 2, y, { align: 'center' });
    y += 6.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(`NISN: ${student.nisn}`, 14, y);
    doc.text(`Kampus: ${student.campus_name}`, 110, y);
    y += 5;
    doc.setFont('helvetica', 'bold');
    doc.text(`Nama Siswa: ${student.full_name}`, 14, y);
    doc.setFont('helvetica', 'normal');
    doc.text(`Kelas / Jurusan: ${schoolClass.name} (${schoolClass.major_code})`, 110, y);
    y += 5;
    doc.text(`Tahun Ajaran: ${schoolClass.academic_year_name}`, 14, y);
    doc.text(`Status Tagihan: ${statusLabel(totals.payment_status)}`, 110, y);
    y += 6;

    const invRows =
      invoices.length > 0
        ? invoices.map((inv) => [
            inv.invoice_number,
            categoryLabel(inv.category),
            inv.title,
            formatRupiah(inv.gross_amount),
            formatRupiah(inv.discount_amount),
            formatRupiah(inv.net_amount),
            formatRupiah(inv.paid_amount),
            formatRupiah(Math.max(0, inv.net_amount - inv.paid_amount)),
            statusLabel(inv.status),
          ])
        : [['-', '-', 'Belum ada tagihan pada periode/modul ini', '-', '-', '-', '-', '-', '-']];

    if (invoices.length > 0) {
      invRows.push([
        '',
        '',
        'TOTAL TAGIHAN SISWA',
        formatRupiah(totals.total_gross),
        formatRupiah(totals.total_discount),
        formatRupiah(totals.total_net),
        formatRupiah(totals.total_paid),
        formatRupiah(totals.total_remaining),
        statusLabel(totals.payment_status),
      ]);
    }

    autoTable(doc, {
      startY: y,
      head: [['No Tagihan', 'Pos', 'Uraian', 'Tagihan', 'Beasiswa', 'Bersih', 'Dibayar', 'Sisa', 'Status']],
      body: invRows,
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [15, 23, 42] },
      headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'right', fontStyle: 'bold' },
        6: { halign: 'right' },
        7: { halign: 'right', fontStyle: 'bold' },
        8: { halign: 'center' },
      },
      didParseCell(cellData) {
        if (invoices.length > 0 && cellData.section === 'body' && cellData.row.index === invRows.length - 1) {
          cellData.cell.styles.fontStyle = 'bold';
          cellData.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 28) + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('Riwayat Pembayaran Tercatat', 14, y);
    y += 2.5;

    const payRows =
      payments.length > 0
        ? payments.map((p) => [
            p.receipt_number,
            formatIndonesianDate(p.payment_date),
            p.invoice_title,
            p.payment_method,
            formatRupiah(p.amount),
            p.receiver_name || '-',
          ])
        : [['-', '-', 'Belum ada riwayat pembayaran', '-', '-', '-']];

    autoTable(doc, {
      startY: y,
      head: [['No Kwitansi', 'Tanggal', 'Tagihan', 'Metode', 'Nominal', 'Petugas']],
      body: payRows,
      theme: 'grid',
      margin: { left: 14, right: 14 },
      styles: { fontSize: 7.3, cellPadding: 1.7, textColor: [15, 23, 42] },
      headStyles: { fillColor: [51, 65, 85], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 4: { halign: 'right', fontStyle: 'bold' } },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 20;
    drawPdfSignatureFooter(doc, finalY, profile, activeUser);
  });

  doc.save(`Laporan_Per_Siswa_Kelas_${classSlug(schoolClass.name)}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportClassStudentCardsToDocx(
  data: ClassStudentCardsResponse,
  profile: SchoolProfile,
  filterSubtitle: string,
  activeUser?: AuthUser | null
): Promise<void> {
  const { schoolClass, students, reportScope } = data;
  const meta = getReportMeta(reportScope);

  const sections = students.map((item) => {
    const { student, invoices, payments, totals } = item;

    const invHeader = new TableRow({
      children: [
        makeCell('No Tagihan', { header: true }),
        makeCell('Pos Tagihan', { header: true }),
        makeCell('Uraian', { header: true }),
        makeCell('Tagihan', { header: true, right: true }),
        makeCell('Beasiswa', { header: true, right: true }),
        makeCell('Bersih', { header: true, right: true }),
        makeCell('Dibayar', { header: true, right: true }),
        makeCell('Sisa', { header: true, right: true }),
        makeCell('Status', { header: true }),
      ],
    });

    const invRows =
      invoices.length > 0
        ? invoices.map(
            (inv) =>
              new TableRow({
                children: [
                  makeCell(inv.invoice_number),
                  makeCell(categoryLabel(inv.category)),
                  makeCell(inv.title),
                  makeCell(formatRupiah(inv.gross_amount), { right: true }),
                  makeCell(formatRupiah(inv.discount_amount), { right: true }),
                  makeCell(formatRupiah(inv.net_amount), { right: true, bold: true }),
                  makeCell(formatRupiah(inv.paid_amount), { right: true }),
                  makeCell(formatRupiah(Math.max(0, inv.net_amount - inv.paid_amount)), { right: true, bold: true }),
                  makeCell(statusLabel(inv.status)),
                ],
              })
          )
        : [
            new TableRow({
              children: [
                makeCell('-'),
                makeCell('-'),
                makeCell('Belum ada tagihan pada periode/modul ini'),
                makeCell(formatRupiah(0), { right: true }),
                makeCell(formatRupiah(0), { right: true }),
                makeCell(formatRupiah(0), { right: true }),
                makeCell(formatRupiah(0), { right: true }),
                makeCell(formatRupiah(0), { right: true }),
                makeCell('-'),
              ],
            }),
          ];

    const invTotalRow =
      invoices.length > 0
        ? [
            new TableRow({
              children: [
                makeCell('', { bold: true }),
                makeCell('', { bold: true }),
                makeCell('TOTAL TAGIHAN SISWA', { bold: true }),
                makeCell(formatRupiah(totals.total_gross), { right: true, bold: true }),
                makeCell(formatRupiah(totals.total_discount), { right: true, bold: true }),
                makeCell(formatRupiah(totals.total_net), { right: true, bold: true }),
                makeCell(formatRupiah(totals.total_paid), { right: true, bold: true }),
                makeCell(formatRupiah(totals.total_remaining), { right: true, bold: true }),
                makeCell(statusLabel(totals.payment_status), { bold: true }),
              ],
            }),
          ]
        : [];

    const payHeader = new TableRow({
      children: [
        makeCell('No Kwitansi', { header: true }),
        makeCell('Tanggal', { header: true }),
        makeCell('Tagihan', { header: true }),
        makeCell('Metode', { header: true }),
        makeCell('Nominal', { header: true, right: true }),
      ],
    });

    const payRows =
      payments.length > 0
        ? payments.map(
            (p) =>
              new TableRow({
                children: [
                  makeCell(p.receipt_number),
                  makeCell(formatIndonesianDate(p.payment_date)),
                  makeCell(p.invoice_title),
                  makeCell(p.payment_method),
                  makeCell(formatRupiah(p.amount), { right: true, bold: true }),
                ],
              })
          )
        : [
            new TableRow({
              children: [
                makeCell('-'),
                makeCell('-'),
                makeCell('Belum ada riwayat pembayaran'),
                makeCell('-'),
                makeCell(formatRupiah(0), { right: true }),
              ],
            }),
          ];

    return {
      children: [
        ...buildDocxKopSurat(profile),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: 'KARTU TAGIHAN & RINCIAN KEUANGAN SISWA', bold: true, size: 24 }),
          ],
        }),
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 160 },
          children: [
            new TextRun({ text: `${meta.docTitle} · ${filterSubtitle}`, size: 17, color: '475569' }),
          ],
        }),
        new Paragraph({
          children: [
            new TextRun({ text: `NISN: ${student.nisn}   ·   Nama: ${student.full_name}`, bold: true, size: 19 }),
          ],
        }),
        new Paragraph({
          spacing: { after: 140 },
          children: [
            new TextRun({
              text: `Kampus: ${student.campus_name}   ·   Kelas: ${schoolClass.name} (${schoolClass.major_code})   ·   TA: ${schoolClass.academic_year_name}   ·   Status: ${statusLabel(totals.payment_status)}`,
              size: 18,
              color: '475569',
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: 80 },
          children: [new TextRun({ text: 'Daftar Tagihan Siswa', bold: true, size: 20 })],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [invHeader, ...invRows, ...invTotalRow],
        }),
        new Paragraph({
          spacing: { before: 200, after: 80 },
          children: [new TextRun({ text: 'Riwayat Pembayaran Tercatat', bold: true, size: 20 })],
        }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [payHeader, ...payRows],
        }),
        new Paragraph({ text: '', spacing: { after: 220 } }),
        buildDocxSignatureBlock(profile, activeUser),
      ],
    };
  });

  const doc = new Document({ sections });

  const blob = await Packer.toBlob(doc);
  triggerDownload(
    blob,
    `Laporan_Per_Siswa_Kelas_${classSlug(schoolClass.name)}_${new Date().toISOString().slice(0, 10)}.docx`
  );
}

// ==========================================
// 5. KWITANSI PEMBAYARAN SISWA & BUKTI PENGELUARAN (PDF & DOCX)
// ==========================================
export function exportPaymentReceiptToPdf(
  payment: PaymentRecord,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawPdfKopSurat(doc, profile);
  const pageWidth = doc.internal.pageSize.getWidth();
  const txDate = formatIndonesianDate(payment.payment_date);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('BUKTI PEMBAYARAN / KWITANSI RESMI', pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`No. Kwitansi: ${payment.receipt_number}   ·   Tanggal: ${txDate}`, pageWidth / 2, y, { align: 'center' });
  y += 7;

  const infoRows: string[][] = [
    ['Telah Diterima Dari', `${payment.student_name} (NISN: ${payment.nisn})`],
    ['Unit Kampus / Kelas', `${payment.campus_name} · ${payment.class_name}${payment.major_code ? ` (${payment.major_code})` : ''}`],
    ['Pos & Nomor Tagihan', `${categoryLabel(payment.category)} · ${payment.invoice_number}`],
    ['Untuk Pembayaran', payment.invoice_title],
    ['Tanggal Pembayaran', txDate],
    ['Metode Pembayaran', paymentMethodLabel(payment.payment_method)],
    ['Keterangan', payment.notes || '-'],
  ];

  autoTable(doc, {
    startY: y,
    body: infoRows,
    theme: 'grid',
    margin: { left: 14, right: 14 },
    styles: { fontSize: 9, cellPadding: 2.5, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { cellWidth: 'auto' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 40) + 5;

  // Nominal & Terbilang box
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.5);
  doc.roundedRect(14, y, pageWidth - 28, 20, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 118, 110);
  doc.text('JUMLAH DIBAYAR', 19, y + 6.5);
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(formatRupiah(payment.amount), pageWidth - 19, y + 7.5, { align: 'right' });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Terbilang: ${terbilangRupiah(payment.amount)}`, 19, y + 14.5);
  y += 24;

  if (typeof payment.net_amount === 'number' && typeof payment.invoice_paid_amount === 'number') {
    const remaining = Math.max(0, payment.net_amount - payment.invoice_paid_amount);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Ringkasan Tagihan ${payment.invoice_number}: Total Bersih ${formatRupiah(payment.net_amount)} · Total Terbayar ${formatRupiah(payment.invoice_paid_amount)} · Sisa Tunggakan ${formatRupiah(remaining)} (${statusLabel(payment.invoice_status || (remaining === 0 ? 'PAID' : 'PARTIAL'))})`,
      14,
      y
    );
    y += 5;
  }

  drawPdfSignatureFooter(doc, y, profile, activeUser, {
    dateStr: payment.payment_date,
    override: {
      officerName: payment.receiver_name,
      officerNip: payment.receiver_nip,
      officerRole: payment.receiver_role,
    },
  });

  doc.save(`Kwitansi_${payment.receipt_number}_${payment.nisn}.pdf`);
}

export async function exportPaymentReceiptToDocx(
  payment: PaymentRecord,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): Promise<void> {
  const txDate = formatIndonesianDate(payment.payment_date);
  const makeKVRow = (label: string, value: string, highlight = false) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: 32, type: WidthType.PERCENTAGE },
          shading: { fill: 'F8FAFC' },
          children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 18 })] })],
        }),
        new TableCell({
          width: { size: 68, type: WidthType.PERCENTAGE },
          shading: highlight ? { fill: 'F0FDFA' } : undefined,
          children: [
            new Paragraph({
              children: [new TextRun({ text: value, bold: highlight, size: highlight ? 22 : 18, color: highlight ? '0F766E' : '0F172A' })],
            }),
          ],
        }),
      ],
    });

  const detailRows: TableRow[] = [
    makeKVRow('Nomor Kwitansi', payment.receipt_number),
    makeKVRow('Tanggal Pembayaran', txDate),
    makeKVRow('Telah Diterima Dari', `${payment.student_name} (NISN: ${payment.nisn})`),
    makeKVRow('Kampus / Kelas', `${payment.campus_name} · ${payment.class_name}${payment.major_code ? ` (${payment.major_code})` : ''}`),
    makeKVRow('Pos & Nomor Tagihan', `${categoryLabel(payment.category)} · ${payment.invoice_number}`),
    makeKVRow('Uraian Pembayaran', payment.invoice_title),
    makeKVRow('Metode Pembayaran', paymentMethodLabel(payment.payment_method)),
    makeKVRow('Keterangan', payment.notes || '-'),
    makeKVRow('Nominal Dibayar', formatRupiah(payment.amount), true),
    makeKVRow('Terbilang', terbilangRupiah(payment.amount)),
  ];

  const summaryNote =
    typeof payment.net_amount === 'number' && typeof payment.invoice_paid_amount === 'number'
      ? `Status Tagihan ${payment.invoice_number}: Total Bersih ${formatRupiah(payment.net_amount)} · Total Terbayar ${formatRupiah(payment.invoice_paid_amount)} · Sisa ${formatRupiah(Math.max(0, payment.net_amount - payment.invoice_paid_amount))} (${statusLabel(payment.invoice_status || 'PARTIAL')})`
      : '';

  const doc = new Document({
    sections: [
      {
        children: [
          ...buildDocxKopSurat(profile),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'BUKTI PEMBAYARAN / KWITANSI RESMI', bold: true, size: 25 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 180 },
            children: [
              new TextRun({
                text: `No. Kwitansi: ${payment.receipt_number}   ·   Tanggal: ${txDate}`,
                size: 18,
                color: '475569',
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: detailRows,
          }),
          ...(summaryNote
            ? [
                new Paragraph({
                  spacing: { before: 120 },
                  children: [new TextRun({ text: summaryNote, size: 17, color: '475569' })],
                }),
              ]
            : []),
          new Paragraph({ text: '', spacing: { after: 240 } }),
          buildDocxSignatureBlock(profile, activeUser, {
            dateStr: payment.payment_date,
            override: {
              officerName: payment.receiver_name,
              officerNip: payment.receiver_nip,
              officerRole: payment.receiver_role,
            },
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `Kwitansi_${payment.receipt_number}_${payment.nisn}.docx`);
}

export function exportExpenseReceiptToPdf(
  expense: ExpenseRecord,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = drawPdfKopSurat(doc, profile);
  const pageWidth = doc.internal.pageSize.getWidth();
  const txDate = formatIndonesianDate(expense.expense_date);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('BUKTI PENGELUARAN KAS / KWITANSI KELUAR', pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`No. Bukti: ${expense.voucher_number}   ·   Tanggal: ${txDate}`, pageWidth / 2, y, { align: 'center' });
  y += 7;

  const infoRows: string[][] = [
    ['Pos / Modul Keuangan', expenseModuleLabel(expense.module_key)],
    ['Unit Kampus', expense.campus_name || 'Semua / Lintas Kampus'],
    ['Kategori Pengeluaran', expense.category_label],
    ['Uraian Pengeluaran', expense.title],
    ['Dibayarkan Kepada', expense.recipient_name || '-'],
    ['Tanggal Transaksi', txDate],
    ['Metode Pembayaran', paymentMethodLabel(expense.payment_method)],
    ['Catatan / Keterangan', expense.notes || '-'],
  ];

  autoTable(doc, {
    startY: y,
    body: infoRows,
    theme: 'grid',
    margin: { left: 14, right: 14 },
    styles: { fontSize: 9, cellPadding: 2.5, textColor: [15, 23, 42] },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold', fillColor: [248, 250, 252] },
      1: { cellWidth: 'auto' },
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 40) + 5;

  doc.setFillColor(255, 247, 237);
  doc.setDrawColor(194, 65, 12);
  doc.setLineWidth(0.5);
  doc.roundedRect(14, y, pageWidth - 28, 20, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(194, 65, 12);
  doc.text('TOTAL PENGELUARAN', 19, y + 6.5);
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(formatRupiah(expense.amount), pageWidth - 19, y + 7.5, { align: 'right' });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Terbilang: ${terbilangRupiah(expense.amount)}`, 19, y + 14.5);
  y += 24;

  drawPdfSignatureFooter(doc, y, profile, activeUser, {
    dateStr: expense.expense_date,
    override: {
      officerName: expense.created_by_name,
      officerNip: expense.created_by_nip,
      officerRole: expense.created_by_role,
    },
  });

  doc.save(`Bukti_Pengeluaran_${expense.voucher_number}.pdf`);
}

export async function exportExpenseReceiptToDocx(
  expense: ExpenseRecord,
  profile: SchoolProfile,
  activeUser?: AuthUser | null
): Promise<void> {
  const txDate = formatIndonesianDate(expense.expense_date);
  const makeKVRow = (label: string, value: string, highlight = false) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: 32, type: WidthType.PERCENTAGE },
          shading: { fill: 'F8FAFC' },
          children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 18 })] })],
        }),
        new TableCell({
          width: { size: 68, type: WidthType.PERCENTAGE },
          shading: highlight ? { fill: 'FFF7ED' } : undefined,
          children: [
            new Paragraph({
              children: [new TextRun({ text: value, bold: highlight, size: highlight ? 22 : 18, color: highlight ? 'C2410C' : '0F172A' })],
            }),
          ],
        }),
      ],
    });

  const detailRows: TableRow[] = [
    makeKVRow('Nomor Bukti Keluar', expense.voucher_number),
    makeKVRow('Tanggal Transaksi', txDate),
    makeKVRow('Pos / Modul Keuangan', expenseModuleLabel(expense.module_key)),
    makeKVRow('Unit Kampus', expense.campus_name || 'Semua / Lintas Kampus'),
    makeKVRow('Kategori Pengeluaran', expense.category_label),
    makeKVRow('Uraian Pengeluaran', expense.title),
    makeKVRow('Dibayarkan Kepada', expense.recipient_name || '-'),
    makeKVRow('Metode Pembayaran', paymentMethodLabel(expense.payment_method)),
    makeKVRow('Catatan', expense.notes || '-'),
    makeKVRow('Jumlah Pengeluaran', formatRupiah(expense.amount), true),
    makeKVRow('Terbilang', terbilangRupiah(expense.amount)),
  ];

  const doc = new Document({
    sections: [
      {
        children: [
          ...buildDocxKopSurat(profile),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: 'BUKTI PENGELUARAN KAS / KWITANSI KELUAR', bold: true, size: 25 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 180 },
            children: [
              new TextRun({
                text: `No. Bukti: ${expense.voucher_number}   ·   Tanggal: ${txDate}`,
                size: 18,
                color: '475569',
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: detailRows,
          }),
          new Paragraph({ text: '', spacing: { after: 240 } }),
          buildDocxSignatureBlock(profile, activeUser, {
            dateStr: expense.expense_date,
            override: {
              officerName: expense.created_by_name,
              officerNip: expense.created_by_nip,
              officerRole: expense.created_by_role,
            },
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `Bukti_Pengeluaran_${expense.voucher_number}.docx`);
}

// ==========================================
// 6. REKAP PENGELUARAN BULANAN & TAHUNAN (EXCEL, PDF, DOCX)
// ==========================================
function monthNameId(month: number): string {
  return MONTHS_ID.find((m) => m.value === month)?.label || String(month);
}

export function exportExpensesRecapToExcel(params: {
  mode: 'monthly' | 'yearly';
  monthlySummary: ExpenseMonthlySummary[];
  yearlySummary: ExpenseYearlySummary[];
  expenses: ExpenseRecord[];
  categorySummary: ExpenseCategorySummary[];
  profile: SchoolProfile;
  filterSubtitle: string;
}): void {
  const { mode, monthlySummary, yearlySummary, expenses, categorySummary, profile, filterSubtitle } = params;
  const wb = XLSX.utils.book_new();

  const recapRows: Array<Array<string | number>> = [
    [profile.name.toUpperCase()],
    [mode === 'monthly' ? 'REKAPITULASI PENGELUARAN BULANAN' : 'REKAPITULASI PENGELUARAN TAHUNAN'],
    [filterSubtitle],
    [''],
  ];

  if (mode === 'monthly') {
    recapRows.push([
      'No',
      'Bulan / Tahun',
      'Jumlah Transaksi',
      'PPDB',
      'SPP Kampus 1',
      'SPP Kampus 2',
      'Pengembangan',
      'Umum',
      'Total Pengeluaran',
    ]);
    let sumTx = 0;
    let sumPpdb = 0;
    let sumSpp1 = 0;
    let sumSpp2 = 0;
    let sumDev = 0;
    let sumUmum = 0;
    let sumTotal = 0;
    monthlySummary.forEach((m, idx) => {
      sumTx += m.tx_count;
      sumPpdb += m.ppdb_amount;
      sumSpp1 += m.spp1_amount;
      sumSpp2 += m.spp2_amount;
      sumDev += m.pengembangan_amount;
      sumUmum += m.umum_amount;
      sumTotal += m.total_amount;
      recapRows.push([
        idx + 1,
        `${monthNameId(m.month)} ${m.year}`,
        m.tx_count,
        m.ppdb_amount,
        m.spp1_amount,
        m.spp2_amount,
        m.pengembangan_amount,
        m.umum_amount,
        m.total_amount,
      ]);
    });
    recapRows.push(['', 'TOTAL KESELURUHAN', sumTx, sumPpdb, sumSpp1, sumSpp2, sumDev, sumUmum, sumTotal]);
  } else {
    recapRows.push([
      'No',
      'Tahun',
      'Jumlah Transaksi',
      'PPDB',
      'SPP Kampus 1',
      'SPP Kampus 2',
      'Pengembangan',
      'Umum',
      'Total Pengeluaran',
    ]);
    let sumTx = 0;
    let sumPpdb = 0;
    let sumSpp1 = 0;
    let sumSpp2 = 0;
    let sumDev = 0;
    let sumUmum = 0;
    let sumTotal = 0;
    yearlySummary.forEach((y, idx) => {
      sumTx += y.tx_count;
      sumPpdb += y.ppdb_amount;
      sumSpp1 += y.spp1_amount;
      sumSpp2 += y.spp2_amount;
      sumDev += y.pengembangan_amount;
      sumUmum += y.umum_amount;
      sumTotal += y.total_amount;
      recapRows.push([
        idx + 1,
        y.year,
        y.tx_count,
        y.ppdb_amount,
        y.spp1_amount,
        y.spp2_amount,
        y.pengembangan_amount,
        y.umum_amount,
        y.total_amount,
      ]);
    });
    recapRows.push(['', 'TOTAL KESELURUHAN', sumTx, sumPpdb, sumSpp1, sumSpp2, sumDev, sumUmum, sumTotal]);
  }

  const wsRecap = XLSX.utils.aoa_to_sheet(recapRows);
  wsRecap['!cols'] = [
    { wch: 5 },
    { wch: 22 },
    { wch: 16 },
    { wch: 15 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRecap, mode === 'monthly' ? 'Rekap_Bulanan' : 'Rekap_Tahunan');

  const detailRows: Array<Array<string | number>> = [
    ['DAFTAR RINCIAN TRANSAKSI PENGELUARAN'],
    [filterSubtitle],
    [''],
    ['No', 'No Bukti', 'Tanggal', 'Pos Modul', 'Kampus', 'Kategori', 'Uraian Pengeluaran', 'Penerima', 'Metode', 'Nominal', 'Petugas'],
  ];
  expenses.forEach((e, idx) => {
    detailRows.push([
      idx + 1,
      e.voucher_number,
      e.expense_date,
      expenseModuleLabel(e.module_key),
      e.campus_name || 'Lintas Kampus',
      e.category_label,
      e.title,
      e.recipient_name || '-',
      paymentMethodLabel(e.payment_method),
      e.amount,
      e.created_by_name,
    ]);
  });
  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
  wsDetail['!cols'] = [
    { wch: 5 },
    { wch: 18 },
    { wch: 13 },
    { wch: 22 },
    { wch: 15 },
    { wch: 24 },
    { wch: 32 },
    { wch: 22 },
    { wch: 15 },
    { wch: 16 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetail, 'Rincian_Transaksi');

  if (categorySummary.length > 0) {
    const catRows: Array<Array<string | number>> = [
      ['REKAP BERDASARKAN KATEGORI'],
      [''],
      ['Kategori Pengeluaran', 'Jumlah Transaksi', 'Total Nominal'],
      ...categorySummary.map((c) => [c.category_label, c.tx_count, c.total_amount]),
    ];
    const wsCat = XLSX.utils.aoa_to_sheet(catRows);
    wsCat['!cols'] = [{ wch: 30 }, { wch: 18 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, wsCat, 'Per_Kategori');
  }

  XLSX.writeFile(wb, `Rekap_Pengeluaran_${mode === 'monthly' ? 'Bulanan' : 'Tahunan'}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportExpensesRecapToPdf(params: {
  mode: 'monthly' | 'yearly';
  monthlySummary: ExpenseMonthlySummary[];
  yearlySummary: ExpenseYearlySummary[];
  expenses: ExpenseRecord[];
  profile: SchoolProfile;
  filterSubtitle: string;
  activeUser?: AuthUser | null;
}): void {
  const { mode, monthlySummary, yearlySummary, expenses, profile, filterSubtitle, activeUser } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  let y = drawPdfKopSurat(doc, profile);
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(
    mode === 'monthly' ? 'LAPORAN REKAPITULASI PENGELUARAN BULANAN' : 'LAPORAN REKAPITULASI PENGELUARAN TAHUNAN',
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(filterSubtitle, pageWidth / 2, y, { align: 'center' });
  y += 5;

  const recapHead = [
    [
      'No',
      mode === 'monthly' ? 'Bulan / Tahun' : 'Tahun',
      'Jml Transaksi',
      'PPDB',
      'SPP Kampus 1',
      'SPP Kampus 2',
      'Pengembangan',
      'Umum',
      'Total Pengeluaran',
    ],
  ];

  const rowsSource: Array<ExpenseMonthlySummary | ExpenseYearlySummary> =
    mode === 'monthly' ? monthlySummary : yearlySummary;
  const recapBody = rowsSource.map((row, idx) => [
    String(idx + 1),
    mode === 'monthly' && 'month' in row
      ? `${monthNameId(Number(row.month))} ${row.year}`
      : String(row.year),
    String(row.tx_count),
    formatRupiah(row.ppdb_amount),
    formatRupiah(row.spp1_amount),
    formatRupiah(row.spp2_amount),
    formatRupiah(row.pengembangan_amount),
    formatRupiah(row.umum_amount),
    formatRupiah(row.total_amount),
  ]);

  const totalTx = rowsSource.reduce((s, r) => s + r.tx_count, 0);
  const totalPpdb = rowsSource.reduce((s, r) => s + r.ppdb_amount, 0);
  const totalSpp1 = rowsSource.reduce((s, r) => s + r.spp1_amount, 0);
  const totalSpp2 = rowsSource.reduce((s, r) => s + r.spp2_amount, 0);
  const totalDev = rowsSource.reduce((s, r) => s + r.pengembangan_amount, 0);
  const totalUmum = rowsSource.reduce((s, r) => s + r.umum_amount, 0);
  const totalGrand = rowsSource.reduce((s, r) => s + r.total_amount, 0);

  recapBody.push([
    '',
    'TOTAL KESELURUHAN',
    String(totalTx),
    formatRupiah(totalPpdb),
    formatRupiah(totalSpp1),
    formatRupiah(totalSpp2),
    formatRupiah(totalDev),
    formatRupiah(totalUmum),
    formatRupiah(totalGrand),
  ]);

  autoTable(doc, {
    startY: y,
    head: recapHead,
    body: recapBody,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      2: { halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell(data) {
      if (data.row.index === recapBody.length - 1) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [241, 245, 249];
      }
    },
  });

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 30) + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Rincian Catatan Pengeluaran Tercatat', 14, y);
  y += 3;

  const detailBody =
    expenses.length > 0
      ? expenses.map((e, idx) => [
          String(idx + 1),
          e.voucher_number,
          formatIndonesianDate(e.expense_date),
          expenseModuleLabel(e.module_key),
          e.category_label,
          e.title,
          e.recipient_name || '-',
          formatRupiah(e.amount),
        ])
      : [['-', '-', '-', '-', '-', 'Belum ada data pengeluaran', '-', '-']];

  autoTable(doc, {
    startY: y,
    head: [['No', 'No Bukti', 'Tanggal', 'Pos Modul', 'Kategori', 'Uraian Pengeluaran', 'Penerima', 'Nominal']],
    body: detailBody,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [15, 23, 42] },
    headStyles: { fillColor: [51, 65, 85], textColor: 255, fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      7: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y + 30;
  drawPdfSignatureFooter(doc, finalY, profile, activeUser);
  doc.save(`Rekap_Pengeluaran_${mode === 'monthly' ? 'Bulanan' : 'Tahunan'}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportExpensesRecapToDocx(params: {
  mode: 'monthly' | 'yearly';
  monthlySummary: ExpenseMonthlySummary[];
  yearlySummary: ExpenseYearlySummary[];
  expenses: ExpenseRecord[];
  profile: SchoolProfile;
  filterSubtitle: string;
  activeUser?: AuthUser | null;
}): Promise<void> {
  const { mode, monthlySummary, yearlySummary, expenses, profile, filterSubtitle, activeUser } = params;
  const rowsSource: Array<ExpenseMonthlySummary | ExpenseYearlySummary> =
    mode === 'monthly' ? monthlySummary : yearlySummary;

  const recapHeader = new TableRow({
    children: [
      makeCell('No', { header: true }),
      makeCell(mode === 'monthly' ? 'Bulan / Tahun' : 'Tahun', { header: true }),
      makeCell('Transaksi', { header: true, right: true }),
      makeCell('PPDB', { header: true, right: true }),
      makeCell('SPP K1', { header: true, right: true }),
      makeCell('SPP K2', { header: true, right: true }),
      makeCell('Pengembangan', { header: true, right: true }),
      makeCell('Total', { header: true, right: true }),
    ],
  });

  const recapRows = rowsSource.map(
    (row, idx) =>
      new TableRow({
        children: [
          makeCell(String(idx + 1)),
          makeCell(
            mode === 'monthly' && 'month' in row
              ? `${monthNameId(Number(row.month))} ${row.year}`
              : String(row.year)
          ),
          makeCell(String(row.tx_count), { right: true }),
          makeCell(formatRupiah(row.ppdb_amount), { right: true }),
          makeCell(formatRupiah(row.spp1_amount), { right: true }),
          makeCell(formatRupiah(row.spp2_amount), { right: true }),
          makeCell(formatRupiah(row.pengembangan_amount), { right: true }),
          makeCell(formatRupiah(row.total_amount), { right: true, bold: true }),
        ],
      })
  );

  const detailHeader = new TableRow({
    children: [
      makeCell('No Bukti', { header: true }),
      makeCell('Tanggal', { header: true }),
      makeCell('Pos Modul', { header: true }),
      makeCell('Kategori', { header: true }),
      makeCell('Uraian Pengeluaran', { header: true }),
      makeCell('Penerima', { header: true }),
      makeCell('Nominal', { header: true, right: true }),
    ],
  });

  const detailRows =
    expenses.length > 0
      ? expenses.map(
          (e) =>
            new TableRow({
              children: [
                makeCell(e.voucher_number),
                makeCell(formatIndonesianDate(e.expense_date)),
                makeCell(expenseModuleLabel(e.module_key)),
                makeCell(e.category_label),
                makeCell(e.title),
                makeCell(e.recipient_name || '-'),
                makeCell(formatRupiah(e.amount), { right: true, bold: true }),
              ],
            })
        )
      : [new TableRow({ children: [makeCell('Belum ada catatan pengeluaran')] })];

  const doc = new Document({
    sections: [
      {
        properties: { page: { size: { orientation: 'landscape' } } },
        children: [
          ...buildDocxKopSurat(profile),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: mode === 'monthly' ? 'LAPORAN REKAPITULASI PENGELUARAN BULANAN' : 'LAPORAN REKAPITULASI PENGELUARAN TAHUNAN',
                bold: true,
                size: 24,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 180 },
            children: [new TextRun({ text: filterSubtitle, size: 18, color: '475569' })],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [recapHeader, ...recapRows],
          }),
          new Paragraph({
            spacing: { before: 240, after: 80 },
            children: [new TextRun({ text: 'Rincian Catatan Pengeluaran', bold: true, size: 20 })],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [detailHeader, ...detailRows],
          }),
          new Paragraph({ text: '', spacing: { after: 260 } }),
          buildDocxSignatureBlock(profile, activeUser),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(
    blob,
    `Rekap_Pengeluaran_${mode === 'monthly' ? 'Bulanan' : 'Tahunan'}_${new Date().toISOString().slice(0, 10)}.docx`
  );
}

