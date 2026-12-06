import { Router } from 'express';
import { db } from '../db.ts';
import {
  checkInvoiceAccess,
  hasPermission,
  logActivity,
  requireAnyPermission,
  requireAuth,
  type AuthedRequest,
} from '../auth.ts';
import type { ExpenseModuleKey, InvoiceCategory, PaymentMethod } from '../types.ts';

export const financeRouter = Router();
financeRouter.use(requireAuth);

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

let invoiceSeq = 0;

function computeInvoiceStatus(netAmount: number, paidAmount: number, grossAmount: number): 'UNPAID' | 'PARTIAL' | 'PAID' {
  if (netAmount === 0 && grossAmount > 0) return 'PAID';
  if (paidAmount >= netAmount && netAmount > 0) return 'PAID';
  if (paidAmount > 0) return 'PARTIAL';
  return 'UNPAID';
}

function generateInvoiceNumber(prefix: string): string {
  invoiceSeq = (invoiceSeq + 1) % 10000;
  const year = new Date().getFullYear();
  const seqStr = String(invoiceSeq).padStart(4, '0');
  const rand = Math.floor(100 + Math.random() * 900);
  const ts = Date.now().toString().slice(-4);
  return `INV-${prefix}-${year}-${ts}${seqStr}${rand}`;
}

let receiptSeq = 0;
let voucherSeq = 0;

function generateReceiptNumber(): string {
  receiptSeq = (receiptSeq + 1) % 10000;
  const year = new Date().getFullYear();
  const seqStr = String(receiptSeq).padStart(4, '0');
  const rand = Math.floor(100 + Math.random() * 900);
  const ts = Date.now().toString().slice(-4);
  return `KW-${year}-${ts}${seqStr}${rand}`;
}

function generateExpenseVoucherNumber(dateStr?: string): string {
  voucherSeq = (voucherSeq + 1) % 10000;
  const year = dateStr && /^\d{4}/.test(dateStr) ? dateStr.slice(0, 4) : String(new Date().getFullYear());
  const seqStr = String(voucherSeq).padStart(4, '0');
  const rand = Math.floor(100 + Math.random() * 900);
  const ts = Date.now().toString().slice(-4);
  return `BKK-${year}-${ts}${seqStr}${rand}`;
}

function deriveExpenseAccess(user: NonNullable<AuthedRequest['user']>) {
  const isAdmin = user.role === 'super_admin';
  const allModules: ExpenseModuleKey[] = ['PPDB', 'SPP_KAMPUS_1', 'SPP_KAMPUS_2', 'PENGEMBANGAN', 'UMUM'];

  if (isAdmin) {
    return {
      isAdmin: true,
      allowedViewModules: allModules,
      allowedWriteModules: allModules,
      forcedCampusId: null as number | null,
      allowedSql: '1 = 1',
    };
  }

  const writeModules: ExpenseModuleKey[] = [];
  if (hasPermission(user, 'ppdb')) writeModules.push('PPDB');
  if (hasPermission(user, 'spp_kampus_1') && (user.campus_scope === null || user.campus_scope === 1)) {
    writeModules.push('SPP_KAMPUS_1');
  }
  if (hasPermission(user, 'spp_kampus_2') && (user.campus_scope === null || user.campus_scope === 2)) {
    writeModules.push('SPP_KAMPUS_2');
  }
  if (hasPermission(user, 'pengembangan')) writeModules.push('PENGEMBANGAN');

  if (writeModules.length === 0) {
    writeModules.push('UMUM');
  }

  const canIntegratedView = hasPermission(user, 'laporan');
  const viewModules = canIntegratedView ? allModules : writeModules;

  const hasCampusGlobal =
    canIntegratedView ||
    writeModules.includes('PPDB') ||
    writeModules.includes('PENGEMBANGAN') ||
    (writeModules.includes('SPP_KAMPUS_1') && writeModules.includes('SPP_KAMPUS_2'));

  let forcedCampusId: number | null = null;
  if (!hasCampusGlobal) {
    if (writeModules.includes('SPP_KAMPUS_1') && !writeModules.includes('SPP_KAMPUS_2')) forcedCampusId = 1;
    else if (writeModules.includes('SPP_KAMPUS_2') && !writeModules.includes('SPP_KAMPUS_1')) forcedCampusId = 2;
    else if (user.campus_scope !== null) forcedCampusId = user.campus_scope;
  }

  let allowedSql = '1 = 1';
  if (!canIntegratedView) {
    const clauses: string[] = [];
    for (const mod of writeModules) {
      if (mod === 'SPP_KAMPUS_1') clauses.push("(e.module_key = 'SPP_KAMPUS_1' AND (e.campus_id = 1 OR e.campus_id IS NULL))");
      else if (mod === 'SPP_KAMPUS_2') clauses.push("(e.module_key = 'SPP_KAMPUS_2' AND (e.campus_id = 2 OR e.campus_id IS NULL))");
      else if (mod === 'UMUM') clauses.push("(e.module_key = 'UMUM' AND e.created_by = ?)");
      else clauses.push(`e.module_key = '${mod}'`);
    }
    allowedSql = clauses.length > 0 ? `(${clauses.join(' OR ')})` : '1 = 0';
  }

  return {
    isAdmin: false,
    allowedViewModules: viewModules,
    allowedWriteModules: writeModules,
    forcedCampusId,
    allowedSql,
    needsCreatorParam: !canIntegratedView && writeModules.includes('UMUM'),
  };
}

function resolveBillingPeriods(params: {
  startMonth: number;
  startYear: number;
  monthCount?: number;
  endMonth?: number;
  endYear?: number;
}): { periods: Array<{ month: number; year: number }>; error?: string } {
  const startMonth = Math.trunc(params.startMonth);
  const startYear = Math.trunc(params.startYear);

  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    return { periods: [], error: 'Bulan awal harus antara 1 sampai 12.' };
  }
  if (!Number.isInteger(startYear) || startYear < 2000 || startYear > 2100) {
    return { periods: [], error: 'Tahun awal tidak valid.' };
  }

  let totalMonths = 1;

  if (params.endMonth !== undefined && params.endMonth !== null && params.endYear !== undefined && params.endYear !== null) {
    const endMonth = Math.trunc(params.endMonth);
    const endYear = Math.trunc(params.endYear);
    if (!Number.isInteger(endMonth) || endMonth < 1 || endMonth > 12) {
      return { periods: [], error: 'Bulan akhir harus antara 1 sampai 12.' };
    }
    if (!Number.isInteger(endYear) || endYear < 2000 || endYear > 2100) {
      return { periods: [], error: 'Tahun akhir tidak valid.' };
    }
    totalMonths = (endYear - startYear) * 12 + (endMonth - startMonth) + 1;
    if (totalMonths < 1) {
      return { periods: [], error: 'Bulan/Tahun akhir tidak boleh lebih awal dari Bulan/Tahun awal.' };
    }
    if (totalMonths > 36) {
      return { periods: [], error: 'Rentang waktu tagihan maksimal 36 bulan dalam satu kali pembuatan.' };
    }
  } else if (params.monthCount !== undefined && params.monthCount !== null) {
    const count = Math.trunc(params.monthCount);
    if (!Number.isInteger(count) || count < 1 || count > 36) {
      return { periods: [], error: 'Jumlah bulan tagihan harus antara 1 sampai 36 bulan.' };
    }
    totalMonths = count;
  }

  const periods: Array<{ month: number; year: number }> = [];
  for (let i = 0; i < totalMonths; i++) {
    const zeroBased = startMonth - 1 + i;
    const year = startYear + Math.floor(zeroBased / 12);
    const month = (zeroBased % 12) + 1;
    periods.push({ month, year });
  }

  return { periods };
}

function computeMonthlyDueDate(year: number, month: number, baseDueDate?: string): string {
  let dueDay = 20;
  if (baseDueDate && /^\d{4}-\d{2}-\d{2}$/.test(baseDueDate)) {
    const parsedDay = Number(baseDueDate.slice(8, 10));
    if (Number.isInteger(parsedDay) && parsedDay >= 1 && parsedDay <= 31) {
      dueDay = parsedDay;
    }
  }
  const maxDayInMonth = new Date(year, month, 0).getDate();
  const safeDay = Math.min(dueDay, maxDayInMonth);
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function formatPeriodTitle(baseTitle: string, month: number, year: number, isMulti: boolean): string {
  const clean = baseTitle.trim();
  if (!isMulti) return clean;
  return `${clean} — ${MONTH_NAMES_ID[month - 1]} ${year}`;
}

export function syncPpdbInvoiceForStudent(studentId: number, academicYearId: number, userId: number): void {
  const student = db.prepare('SELECT id, campus_id, full_name FROM students WHERE id = ?').get(studentId) as
    | { id: number; campus_id: number; full_name: string }
    | undefined;
  if (!student) return;

  const orderSumRow = db
    .prepare(
      'SELECT COALESCE(SUM(total_amount), 0) as total, MAX(id) as latest_order_id FROM ppdb_uniform_orders WHERE student_id = ? AND academic_year_id = ?'
    )
    .get(studentId, academicYearId) as { total: number; latest_order_id: number | null };

  const grossAmount = orderSumRow.total;

  const scholarships = db
    .prepare('SELECT id, discount_type, discount_value FROM ppdb_scholarships WHERE student_id = ? AND academic_year_id = ?')
    .all(studentId, academicYearId) as Array<{ id: number; discount_type: 'FIXED' | 'PERCENT'; discount_value: number }>;

  let totalDiscount = 0;
  const updateScholarshipStmt = db.prepare('UPDATE ppdb_scholarships SET computed_amount = ? WHERE id = ?');
  for (const sc of scholarships) {
    const comp =
      sc.discount_type === 'PERCENT'
        ? Math.round((grossAmount * Math.min(100, sc.discount_value)) / 100)
        : sc.discount_value;
    updateScholarshipStmt.run(comp, sc.id);
    totalDiscount += comp;
  }

  const cappedDiscount = Math.min(grossAmount, totalDiscount);
  const netAmount = Math.max(0, grossAmount - cappedDiscount);

  const existingInv = db
    .prepare(
      "SELECT id, paid_amount FROM invoices WHERE student_id = ? AND academic_year_id = ? AND category = 'PPDB_SERAGAM' LIMIT 1"
    )
    .get(studentId, academicYearId) as { id: number; paid_amount: number } | undefined;

  if (existingInv) {
    const status = computeInvoiceStatus(netAmount, existingInv.paid_amount, grossAmount);
    db.prepare(
      `UPDATE invoices SET gross_amount = ?, discount_amount = ?, net_amount = ?, status = ?, reference_order_id = ? WHERE id = ?`
    ).run(grossAmount, cappedDiscount, netAmount, status, orderSumRow.latest_order_id, existingInv.id);
  } else if (grossAmount > 0 || totalDiscount > 0) {
    const status = computeInvoiceStatus(netAmount, 0, grossAmount);
    const now = new Date();
    const due = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO invoices (
        invoice_number, student_id, campus_id, academic_year_id, category, title,
        billing_month, billing_year, gross_amount, discount_amount, net_amount, paid_amount,
        status, due_date, reference_order_id, created_by
      ) VALUES (?, ?, ?, ?, 'PPDB_SERAGAM', 'Tagihan Seragam & Perlengkapan PPDB', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      generateInvoiceNumber('PPDB'),
      studentId,
      student.campus_id,
      academicYearId,
      now.getMonth() + 1,
      now.getFullYear(),
      grossAmount,
      cappedDiscount,
      netAmount,
      status,
      due,
      orderSumRow.latest_order_id,
      userId
    );
  }
}

// --- Dashboard Overview (Per-User Revenue & Admin Overall Revenue) ---
financeRouter.get('/dashboard/overview', (req: AuthedRequest, res) => {
  const user = req.user!;
  const { month, year } = req.query as { month?: string; year?: string };

  const isAdmin = user.role === 'super_admin';

  // Build strict permission-based SQL filter for invoices (alias i) and payments (alias p joined with invoices i)
  const buildPermCondition = (invAlias: string, campusCol: string): string => {
    if (isAdmin) return '1 = 1';
    const allowed: string[] = [];
    if (hasPermission(user, 'ppdb')) {
      allowed.push(`${invAlias}.category = 'PPDB_SERAGAM'`);
    }
    if (hasPermission(user, 'pengembangan')) {
      allowed.push(`${invAlias}.category = 'PENGEMBANGAN'`);
    }
    if (hasPermission(user, 'spp_kampus_1')) {
      allowed.push(`(${invAlias}.category = 'SPP' AND ${campusCol} = 1)`);
    }
    if (hasPermission(user, 'spp_kampus_2')) {
      allowed.push(`(${invAlias}.category = 'SPP' AND ${campusCol} = 2)`);
    }
    return allowed.length > 0 ? `(${allowed.join(' OR ')})` : '1 = 0';
  };

  const invPermCond = buildPermCondition('i', 'i.campus_id');
  const payPermCond = buildPermCondition('i', 'p.campus_id');

  const invWhereParts: string[] = [invPermCond];
  const invParams: unknown[] = [];

  const payWhereParts: string[] = [payPermCond];
  const payParams: unknown[] = [];

  if (year && year !== 'ALL') {
    const yr = Number(year);
    if (Number.isInteger(yr)) {
      invWhereParts.push('i.billing_year = ?');
      invParams.push(yr);
      payWhereParts.push("strftime('%Y', p.payment_date) = ?");
      payParams.push(String(yr));
    }
  }
  if (month && month !== 'ALL') {
    const mo = Number(month);
    if (Number.isInteger(mo) && mo >= 1 && mo <= 12) {
      invWhereParts.push('i.billing_month = ?');
      invParams.push(mo);
      payWhereParts.push("strftime('%m', p.payment_date) = ?");
      payParams.push(String(mo).padStart(2, '0'));
    }
  }

  const invWhereSql = `WHERE ${invWhereParts.join(' AND ')}`;
  const payWhereSql = `WHERE ${payWhereParts.join(' AND ')}`;

  const totals = db
    .prepare(
      `SELECT
        COUNT(DISTINCT i.student_id) as billed_students,
        COALESCE(SUM(i.gross_amount), 0) as total_gross,
        COALESCE(SUM(i.discount_amount), 0) as total_discount,
        COALESCE(SUM(i.net_amount), 0) as total_net,
        COALESCE(SUM(i.paid_amount), 0) as total_paid,
        COALESCE(SUM(MAX(0, i.net_amount - i.paid_amount)), 0) as total_outstanding
       FROM invoices i ${invWhereSql}`
    )
    .get(...invParams) as Record<string, number>;

  // Actual cash revenue from payments table matching filter
  const revenueSummary = db
    .prepare(
      `SELECT
        COUNT(p.id) as transaction_count,
        COALESCE(SUM(p.amount), 0) as total_revenue
       FROM payments p
       JOIN invoices i ON p.invoice_id = i.id
       ${payWhereSql}`
    )
    .get(...payParams) as { transaction_count: number; total_revenue: number };

  // Personal revenue collected directly by this logged-in user (received_by = user.id)
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const thisMonthPrefix = now.toISOString().slice(0, 7);

  const personalStats = db
    .prepare(
      `SELECT
        COUNT(p.id) as receipt_count,
        COALESCE(SUM(p.amount), 0) as total_collected,
        COALESCE(SUM(CASE WHEN p.payment_date = ? THEN p.amount ELSE 0 END), 0) as today_collected,
        COALESCE(SUM(CASE WHEN substr(p.payment_date, 1, 7) = ? THEN p.amount ELSE 0 END), 0) as month_collected
       FROM payments p
       JOIN invoices i ON p.invoice_id = i.id
       ${payWhereSql} AND p.received_by = ?`
    )
    .get(todayStr, thisMonthPrefix, ...payParams, user.id) as {
    receipt_count: number;
    total_collected: number;
    today_collected: number;
    month_collected: number;
  };

  // Revenue by Category (splitting SPP Kampus 1 & SPP Kampus 2 for clarity in Admin)
  const byCategory = db
    .prepare(
      `SELECT
        CASE
          WHEN i.category = 'SPP' AND i.campus_id = 1 THEN 'SPP_KAMPUS_1'
          WHEN i.category = 'SPP' AND i.campus_id = 2 THEN 'SPP_KAMPUS_2'
          ELSE i.category
        END as bucket_key,
        i.category,
        COUNT(*) as invoice_count,
        COALESCE(SUM(i.net_amount), 0) as total_net,
        COALESCE(SUM(i.paid_amount), 0) as total_paid,
        COALESCE(SUM(MAX(0, i.net_amount - i.paid_amount)), 0) as total_outstanding
       FROM invoices i ${invWhereSql}
       GROUP BY bucket_key, i.category
       ORDER BY total_paid DESC`
    )
    .all(...invParams);

  // Revenue by Campus (respecting campus isolation for single-campus treasurers)
  const allowCampus1 =
    isAdmin || hasPermission(user, 'ppdb') || hasPermission(user, 'pengembangan') || hasPermission(user, 'spp_kampus_1');
  const allowCampus2 =
    isAdmin || hasPermission(user, 'ppdb') || hasPermission(user, 'pengembangan') || hasPermission(user, 'spp_kampus_2');

  const allowedCampusIds: number[] = [];
  if (allowCampus1) allowedCampusIds.push(1);
  if (allowCampus2) allowedCampusIds.push(2);

  const byCampus =
    allowedCampusIds.length > 0
      ? db
          .prepare(
            `SELECT
              c.id as campus_id,
              c.name as campus_name,
              (SELECT COUNT(*) FROM students s WHERE s.campus_id = c.id) as student_count,
              COALESCE((
                SELECT SUM(i.net_amount) FROM invoices i
                ${invWhereSql} AND i.campus_id = c.id
              ), 0) as total_net,
              COALESCE((
                SELECT SUM(p.amount) FROM payments p
                JOIN invoices i ON p.invoice_id = i.id
                ${payWhereSql} AND p.campus_id = c.id
              ), 0) as total_paid
             FROM campuses c
             WHERE c.id IN (${allowedCampusIds.map(() => '?').join(',')})
             ORDER BY c.id ASC`
          )
          .all(...invParams, ...payParams, ...allowedCampusIds)
      : [];

  // Revenue by Payment Method within user's scope
  const byMethod = db
    .prepare(
      `SELECT
        p.payment_method,
        COUNT(*) as tx_count,
        COALESCE(SUM(p.amount), 0) as total_amount
       FROM payments p
       JOIN invoices i ON p.invoice_id = i.id
       ${payWhereSql}
       GROUP BY p.payment_method
       ORDER BY total_amount DESC`
    )
    .all(...payParams);

  // Monthly revenue trend within user's scope
  const monthlyRevenue = db
    .prepare(
      `SELECT
        substr(p.payment_date, 1, 7) as period_ym,
        COUNT(*) as tx_count,
        COALESCE(SUM(p.amount), 0) as total_amount
       FROM payments p
       JOIN invoices i ON p.invoice_id = i.id
       ${payWhereSql}
       GROUP BY period_ym
       ORDER BY period_ym DESC
       LIMIT 6`
    )
    .all(...payParams);

  // Super Admin Exclusive: Overall Revenue Breakdown Per User / Bendahara
  let revenueByUser: Array<{
    user_id: number;
    name: string;
    email: string;
    role: string;
    campus_scope: number | null;
    tx_count: number;
    total_collected: number;
    ppdb_collected: number;
    spp_collected: number;
    pengembangan_collected: number;
  }> = [];

  if (isAdmin) {
    const payDateFilterParts: string[] = [];
    const payDateParams: unknown[] = [];
    if (year && year !== 'ALL' && Number.isInteger(Number(year))) {
      payDateFilterParts.push("strftime('%Y', p.payment_date) = ?");
      payDateParams.push(String(Number(year)));
    }
    if (month && month !== 'ALL' && Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12) {
      payDateFilterParts.push("strftime('%m', p.payment_date) = ?");
      payDateParams.push(String(Number(month)).padStart(2, '0'));
    }
    const dateJoinCond = payDateFilterParts.length > 0 ? `AND ${payDateFilterParts.join(' AND ')}` : '';

    revenueByUser = db
      .prepare(
        `SELECT
          u.id as user_id,
          u.name,
          u.email,
          u.role,
          u.campus_scope,
          COUNT(p.id) as tx_count,
          COALESCE(SUM(p.amount), 0) as total_collected,
          COALESCE(SUM(CASE WHEN i.category = 'PPDB_SERAGAM' THEN p.amount ELSE 0 END), 0) as ppdb_collected,
          COALESCE(SUM(CASE WHEN i.category = 'SPP' THEN p.amount ELSE 0 END), 0) as spp_collected,
          COALESCE(SUM(CASE WHEN i.category = 'PENGEMBANGAN' THEN p.amount ELSE 0 END), 0) as pengembangan_collected
         FROM users u
         LEFT JOIN payments p ON p.received_by = u.id ${dateJoinCond}
         LEFT JOIN invoices i ON p.invoice_id = i.id
         GROUP BY u.id
         ORDER BY total_collected DESC, u.id ASC`
      )
      .all(...payDateParams) as typeof revenueByUser;
  }

  const studentCountRow =
    allowedCampusIds.length > 0
      ? (db
          .prepare(
            `SELECT COUNT(*) as total FROM students s WHERE s.campus_id IN (${allowedCampusIds.map(() => '?').join(',')})`
          )
          .get(...allowedCampusIds) as { total: number })
      : { total: 0 };

  const recentPayments = db
    .prepare(
      `SELECT p.*, i.invoice_number, i.category, i.title as invoice_title,
              i.gross_amount, i.discount_amount, i.net_amount, i.paid_amount as invoice_paid_amount, i.status as invoice_status,
              s.full_name as student_name, s.nisn, cam.name as campus_name, c.name as class_name,
              m.code as major_code, m.name as major_name,
              u.name as receiver_name, u.nip_niy as receiver_nip, u.role as receiver_role
       FROM payments p
       JOIN invoices i ON p.invoice_id = i.id
       JOIN students s ON p.student_id = s.id
       JOIN campuses cam ON p.campus_id = cam.id
       JOIN classes c ON s.class_id = c.id
       JOIN majors m ON s.major_id = m.id
       LEFT JOIN users u ON p.received_by = u.id
       ${payWhereSql}
       ORDER BY p.id DESC LIMIT 10`
    )
    .all(...payParams);

  // Scoped Expense Summary matching period & RBAC scope
  const expAccess = deriveExpenseAccess(user);
  const expWhereParts: string[] = [expAccess.allowedSql];
  const expParams: unknown[] = expAccess.needsCreatorParam ? [user.id] : [];
  if (year && year !== 'ALL' && Number.isInteger(Number(year))) {
    expWhereParts.push("strftime('%Y', e.expense_date) = ?");
    expParams.push(String(Number(year)));
  }
  if (month && month !== 'ALL' && Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12) {
    expWhereParts.push("strftime('%m', e.expense_date) = ?");
    expParams.push(String(Number(month)).padStart(2, '0'));
  }
  const expAgg = db
    .prepare(
      `SELECT
        COUNT(e.id) as expense_count,
        COALESCE(SUM(e.amount), 0) as total_expenses,
        COALESCE(SUM(CASE WHEN substr(e.expense_date, 1, 7) = ? THEN e.amount ELSE 0 END), 0) as month_expenses
       FROM expenses e
       WHERE ${expWhereParts.join(' AND ')}`
    )
    .get(thisMonthPrefix, ...expParams) as {
    expense_count: number;
    total_expenses: number;
    month_expenses: number;
  };

  res.json({
    isAdmin,
    totals: {
      ...totals,
      total_students: studentCountRow.total,
      total_revenue: revenueSummary.total_revenue,
      transaction_count: revenueSummary.transaction_count,
    },
    personalStats,
    expenseSummary: {
      total_expenses: expAgg.total_expenses,
      expense_count: expAgg.expense_count,
      month_expenses: expAgg.month_expenses,
      net_cash_flow: revenueSummary.total_revenue - expAgg.total_expenses,
    },
    byCategory,
    byCampus,
    byMethod,
    monthlyRevenue,
    revenueByUser,
    recentPayments,
  });
});

// --- PPDB Module (Uniform Catalog, Orders, Scholarships) ---
financeRouter.get('/ppdb/overview', requireAnyPermission('ppdb'), (_req, res) => {
  const uniformItems = db.prepare('SELECT * FROM uniform_items ORDER BY id ASC').all();

  const orders = db
    .prepare(
      `SELECT o.*, s.nisn, s.full_name as student_name, cam.name as campus_name, c.name as class_name
       FROM ppdb_uniform_orders o
       JOIN students s ON o.student_id = s.id
       JOIN campuses cam ON s.campus_id = cam.id
       JOIN classes c ON s.class_id = c.id
       ORDER BY o.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const orderItemsStmt = db.prepare(
    `SELECT oi.*, ui.name as item_name
     FROM ppdb_uniform_order_items oi
     JOIN uniform_items ui ON oi.uniform_item_id = ui.id
     WHERE oi.order_id = ?`
  );

  const ordersWithItems = orders.map((o) => ({
    ...o,
    items: orderItemsStmt.all(o.id),
  }));

  const scholarships = db
    .prepare(
      `SELECT sc.*, s.nisn, s.full_name as student_name, cam.name as campus_name, c.name as class_name
       FROM ppdb_scholarships sc
       JOIN students s ON sc.student_id = s.id
       JOIN campuses cam ON s.campus_id = cam.id
       JOIN classes c ON s.class_id = c.id
       ORDER BY sc.id DESC`
    )
    .all();

  res.json({ uniformItems, orders: ordersWithItems, scholarships });
});

financeRouter.post('/ppdb/uniform-items', requireAnyPermission('ppdb', 'master_data'), (req: AuthedRequest, res) => {
  const { name, unit_price } = req.body as { name?: string; unit_price?: number };
  if (!name?.trim() || typeof unit_price !== 'number' || unit_price < 0) {
    res.status(400).json({ error: 'Nama item seragam dan harga satuan valid wajib diisi.' });
    return;
  }
  try {
    const info = db
      .prepare('INSERT INTO uniform_items (name, unit_price, is_active) VALUES (?, ?, 1)')
      .run(name.trim(), Math.round(unit_price));
    logActivity(req.user!, 'PPDB', 'CREATE_UNIFORM_ITEM', `Menambah item seragam ${name.trim()}`);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Item seragam dengan nama tersebut sudah ada.' });
  }
});

financeRouter.post('/ppdb/orders', requireAnyPermission('ppdb'), (req: AuthedRequest, res) => {
  const { student_id, notes, items } = req.body as {
    student_id?: number;
    notes?: string;
    items?: Array<{ uniform_item_id: number; size: string; qty: number }>;
  };

  if (!student_id || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ error: 'Pilih siswa dan minimal 1 item seragam.' });
    return;
  }

  const student = db.prepare('SELECT id, full_name, academic_year_id FROM students WHERE id = ?').get(student_id) as
    | { id: number; full_name: string; academic_year_id: number }
    | undefined;

  if (!student) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }

  try {
    const orderId = db.transaction(() => {
      let total = 0;
      const resolvedItems: Array<{
        uniform_item_id: number;
        size: string;
        qty: number;
        unit_price: number;
        subtotal: number;
      }> = [];

      const findItem = db.prepare('SELECT id, unit_price FROM uniform_items WHERE id = ?');
      for (const item of items) {
        const catalog = findItem.get(item.uniform_item_id) as { id: number; unit_price: number } | undefined;
        if (!catalog) {
          throw new Error('Item seragam tidak ditemukan di katalog.');
        }
        const qty = Math.max(1, Math.floor(Number(item.qty) || 1));
        const subtotal = catalog.unit_price * qty;
        total += subtotal;
        resolvedItems.push({
          uniform_item_id: catalog.id,
          size: String(item.size || 'L').trim() || 'L',
          qty,
          unit_price: catalog.unit_price,
          subtotal,
        });
      }

      const orderRes = db
        .prepare(
          'INSERT INTO ppdb_uniform_orders (student_id, academic_year_id, total_amount, notes, created_by) VALUES (?, ?, ?, ?, ?)'
        )
        .run(student.id, student.academic_year_id, total, (notes || '').trim(), req.user!.id);

      const newOrderId = Number(orderRes.lastInsertRowid);
      const insItem = db.prepare(
        'INSERT INTO ppdb_uniform_order_items (order_id, uniform_item_id, size, qty, unit_price, subtotal) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const ri of resolvedItems) {
        insItem.run(newOrderId, ri.uniform_item_id, ri.size, ri.qty, ri.unit_price, ri.subtotal);
      }

      syncPpdbInvoiceForStudent(student.id, student.academic_year_id, req.user!.id);
      return newOrderId;
    })();

    logActivity(req.user!, 'PPDB', 'CREATE_UNIFORM_ORDER', `Pesanan seragam untuk ${student.full_name}`);
    res.status(201).json({ id: orderId });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pesanan seragam.' });
  }
});

financeRouter.delete('/ppdb/orders/:id', requireAnyPermission('ppdb'), (req: AuthedRequest, res) => {
  const orderId = Number(req.params.id);
  const order = db
    .prepare('SELECT id, student_id, academic_year_id FROM ppdb_uniform_orders WHERE id = ?')
    .get(orderId) as { id: number; student_id: number; academic_year_id: number } | undefined;

  if (!order) {
    res.status(404).json({ error: 'Pesanan seragam tidak ditemukan.' });
    return;
  }

  db.transaction(() => {
    db.prepare('DELETE FROM ppdb_uniform_orders WHERE id = ?').run(orderId);
    syncPpdbInvoiceForStudent(order.student_id, order.academic_year_id, req.user!.id);
  })();

  logActivity(req.user!, 'PPDB', 'DELETE_UNIFORM_ORDER', `Menghapus pesanan seragam ID ${orderId}`);
  res.json({ ok: true });
});

financeRouter.post('/ppdb/scholarships', requireAnyPermission('ppdb'), (req: AuthedRequest, res) => {
  const { student_id, title, discount_type, discount_value, notes } = req.body as {
    student_id?: number;
    title?: string;
    discount_type?: 'FIXED' | 'PERCENT';
    discount_value?: number;
    notes?: string;
  };

  if (
    !student_id ||
    !title?.trim() ||
    !['FIXED', 'PERCENT'].includes(String(discount_type)) ||
    typeof discount_value !== 'number' ||
    discount_value <= 0
  ) {
    res.status(400).json({ error: 'Siswa, nama beasiswa, jenis potongan, dan nilai potongan valid wajib diisi.' });
    return;
  }

  if (discount_type === 'PERCENT' && discount_value > 100) {
    res.status(400).json({ error: 'Persentase potongan tidak boleh melebihi 100%.' });
    return;
  }

  const student = db.prepare('SELECT id, full_name, academic_year_id FROM students WHERE id = ?').get(student_id) as
    | { id: number; full_name: string; academic_year_id: number }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }

  const scholarshipId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO ppdb_scholarships (student_id, academic_year_id, title, discount_type, discount_value, computed_amount, notes, created_by)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(
        student.id,
        student.academic_year_id,
        title.trim(),
        discount_type,
        Math.round(discount_value),
        (notes || '').trim(),
        req.user!.id
      );

    syncPpdbInvoiceForStudent(student.id, student.academic_year_id, req.user!.id);
    return Number(info.lastInsertRowid);
  })();

  logActivity(req.user!, 'PPDB', 'ADD_SCHOLARSHIP', `Beasiswa "${title.trim()}" untuk ${student.full_name}`);
  res.status(201).json({ id: scholarshipId });
});

financeRouter.delete('/ppdb/scholarships/:id', requireAnyPermission('ppdb'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const sc = db
    .prepare('SELECT id, student_id, academic_year_id, title FROM ppdb_scholarships WHERE id = ?')
    .get(id) as { id: number; student_id: number; academic_year_id: number; title: string } | undefined;

  if (!sc) {
    res.status(404).json({ error: 'Data beasiswa tidak ditemukan.' });
    return;
  }

  db.transaction(() => {
    db.prepare('DELETE FROM ppdb_scholarships WHERE id = ?').run(id);
    syncPpdbInvoiceForStudent(sc.student_id, sc.academic_year_id, req.user!.id);
  })();

  logActivity(req.user!, 'PPDB', 'DELETE_SCHOLARSHIP', `Menghapus beasiswa "${sc.title}"`);
  res.json({ ok: true });
});

// --- Invoices & Campus-Isolated Billing ---
financeRouter.get('/invoices', (req: AuthedRequest, res) => {
  const user = req.user!;
  const { category, campus_id, status, billing_month, billing_year, student_id, search } = req.query as Record<
    string,
    string | undefined
  >;

  const where: string[] = [];
  const params: unknown[] = [];

  if (user.role !== 'super_admin') {
    const allowedConditions: string[] = [];
    if (hasPermission(user, 'ppdb')) {
      allowedConditions.push("i.category = 'PPDB_SERAGAM'");
    }
    if (hasPermission(user, 'pengembangan')) {
      allowedConditions.push("i.category = 'PENGEMBANGAN'");
    }
    if (hasPermission(user, 'spp_kampus_1')) {
      allowedConditions.push("(i.category = 'SPP' AND i.campus_id = 1)");
    }
    if (hasPermission(user, 'spp_kampus_2')) {
      allowedConditions.push("(i.category = 'SPP' AND i.campus_id = 2)");
    }

    if (allowedConditions.length === 0) {
      res.json({ invoices: [] });
      return;
    }
    where.push(`(${allowedConditions.join(' OR ')})`);
  }

  if (category && category !== 'ALL') {
    where.push('i.category = ?');
    params.push(category);
  }
  if (campus_id && campus_id !== 'ALL') {
    where.push('i.campus_id = ?');
    params.push(Number(campus_id));
  }
  if (status && status !== 'ALL') {
    where.push('i.status = ?');
    params.push(status);
  }
  if (billing_month && billing_month !== 'ALL') {
    where.push('i.billing_month = ?');
    params.push(Number(billing_month));
  }
  if (billing_year && billing_year !== 'ALL') {
    where.push('i.billing_year = ?');
    params.push(Number(billing_year));
  }
  if (student_id) {
    where.push('i.student_id = ?');
    params.push(Number(student_id));
  }
  if (search?.trim()) {
    where.push('(s.nisn LIKE ? OR s.full_name LIKE ? OR i.invoice_number LIKE ? OR i.title LIKE ?)');
    const q = `%${search.trim()}%`;
    params.push(q, q, q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const invoices = db
    .prepare(
      `SELECT i.*, s.nisn, s.full_name as student_name, cam.name as campus_name,
              c.name as class_name, m.code as major_code, m.name as major_name
       FROM invoices i
       JOIN students s ON i.student_id = s.id
       JOIN campuses cam ON i.campus_id = cam.id
       JOIN classes c ON s.class_id = c.id
       JOIN majors m ON s.major_id = m.id
       ${whereSql}
       ORDER BY i.id DESC`
    )
    .all(...params);

  res.json({ invoices });
});

financeRouter.post('/invoices', (req: AuthedRequest, res) => {
  const {
    student_id,
    category,
    title,
    billing_month,
    billing_year,
    month_count,
    end_month,
    end_year,
    gross_amount,
    discount_amount = 0,
    due_date,
  } = req.body as {
    student_id?: number;
    category?: InvoiceCategory;
    title?: string;
    billing_month?: number | null;
    billing_year?: number;
    month_count?: number;
    end_month?: number;
    end_year?: number;
    gross_amount?: number;
    discount_amount?: number;
    due_date?: string;
  };

  if (!student_id || !category || !title?.trim() || typeof gross_amount !== 'number' || gross_amount <= 0) {
    res.status(400).json({ error: 'Siswa, kategori, judul tagihan, dan nominal tagihan wajib diisi.' });
    return;
  }

  const student = db.prepare('SELECT id, full_name, campus_id, academic_year_id FROM students WHERE id = ?').get(student_id) as
    | { id: number; full_name: string; campus_id: number; academic_year_id: number }
    | undefined;

  if (!student) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }

  const access = checkInvoiceAccess(req.user!, category, student.campus_id);
  if (!access.allowed) {
    res.status(403).json({ error: access.reason });
    return;
  }

  const startMonth = billing_month || new Date().getMonth() + 1;
  const startYear = billing_year || new Date().getFullYear();

  const resolved =
    category === 'SPP'
      ? resolveBillingPeriods({
          startMonth,
          startYear,
          monthCount: month_count,
          endMonth: end_month,
          endYear: end_year,
        })
      : { periods: [{ month: startMonth, year: startYear }] };

  if (resolved.error) {
    res.status(400).json({ error: resolved.error });
    return;
  }

  const safeDiscount = Math.min(Math.round(gross_amount), Math.max(0, Math.round(Number(discount_amount) || 0)));
  const netAmount = Math.max(0, Math.round(gross_amount) - safeDiscount);
  const status = computeInvoiceStatus(netAmount, 0, Math.round(gross_amount));
  const prefix = category === 'PPDB_SERAGAM' ? 'PPDB' : category === 'SPP' ? 'SPP' : 'DEV';
  const isMulti = resolved.periods.length > 1;
  const defaultSingleDue = due_date || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  const result = db.transaction(() => {
    const checkSppDup = db.prepare(
      "SELECT id FROM invoices WHERE student_id = ? AND category = 'SPP' AND billing_month = ? AND billing_year = ?"
    );
    const ins = db.prepare(
      `INSERT INTO invoices (
        invoice_number, student_id, campus_id, academic_year_id, category, title,
        billing_month, billing_year, gross_amount, discount_amount, net_amount, paid_amount,
        status, due_date, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    );

    const createdIds: number[] = [];
    let skippedCount = 0;

    for (const p of resolved.periods) {
      if (category === 'SPP') {
        const dup = checkSppDup.get(student.id, p.month, p.year);
        if (dup) {
          skippedCount++;
          continue;
        }
      }

      const periodTitle = formatPeriodTitle(title, p.month, p.year, isMulti);
      const periodDue = isMulti ? computeMonthlyDueDate(p.year, p.month, due_date) : defaultSingleDue;

      const info = ins.run(
        generateInvoiceNumber(prefix),
        student.id,
        student.campus_id,
        student.academic_year_id,
        category,
        periodTitle,
        p.month,
        p.year,
        Math.round(gross_amount),
        safeDiscount,
        netAmount,
        status,
        periodDue,
        req.user!.id
      );
      createdIds.push(Number(info.lastInsertRowid));
    }

    return { createdIds, createdCount: createdIds.length, skippedCount };
  })();

  if (result.createdCount === 0 && result.skippedCount > 0) {
    res.status(409).json({
      error: isMulti
        ? 'Semua bulan pada rentang yang dipilih sudah memiliki tagihan SPP untuk siswa ini.'
        : 'Tagihan SPP untuk bulan & tahun tersebut sudah terdaftar pada siswa ini.',
    });
    return;
  }

  const firstPeriod = resolved.periods[0];
  const lastPeriod = resolved.periods[resolved.periods.length - 1];
  const periodDesc = isMulti
    ? ` (${resolved.periods.length} bulan: ${MONTH_NAMES_ID[firstPeriod.month - 1]} ${firstPeriod.year} – ${MONTH_NAMES_ID[lastPeriod.month - 1]} ${lastPeriod.year})`
    : '';

  logActivity(
    req.user!,
    category,
    'CREATE_INVOICE',
    `Tagihan "${title.trim()}"${periodDesc} untuk ${student.full_name} (${result.createdCount} dibuat, ${result.skippedCount} dilewati)`
  );
  res.status(201).json({
    id: result.createdIds[0],
    createdCount: result.createdCount,
    skippedCount: result.skippedCount,
    periodsCount: resolved.periods.length,
  });
});

financeRouter.post('/invoices/batch-generate', (req: AuthedRequest, res) => {
  const {
    category,
    campus_id,
    class_id,
    title,
    billing_month,
    billing_year,
    month_count,
    end_month,
    end_year,
    gross_amount,
    due_date,
  } = req.body as {
    category?: InvoiceCategory;
    campus_id?: number;
    class_id?: number | 'ALL';
    title?: string;
    billing_month?: number;
    billing_year?: number;
    month_count?: number;
    end_month?: number;
    end_year?: number;
    gross_amount?: number;
    due_date?: string;
  };

  if (!category || !campus_id || !title?.trim() || !billing_month || !billing_year || typeof gross_amount !== 'number' || gross_amount <= 0) {
    res.status(400).json({ error: 'Semua parameter generate tagihan massal wajib diisi dengan benar.' });
    return;
  }

  const access = checkInvoiceAccess(req.user!, category, Number(campus_id));
  if (!access.allowed) {
    res.status(403).json({ error: access.reason });
    return;
  }

  const resolved =
    category === 'SPP'
      ? resolveBillingPeriods({
          startMonth: billing_month,
          startYear: billing_year,
          monthCount: month_count,
          endMonth: end_month,
          endYear: end_year,
        })
      : { periods: [{ month: billing_month, year: billing_year }] };

  if (resolved.error) {
    res.status(400).json({ error: resolved.error });
    return;
  }

  const where = ['campus_id = ?'];
  const params: unknown[] = [Number(campus_id)];
  if (class_id && class_id !== 'ALL') {
    where.push('class_id = ?');
    params.push(Number(class_id));
  }

  const targetStudents = db
    .prepare(`SELECT id, campus_id, academic_year_id FROM students WHERE ${where.join(' AND ')}`)
    .all(...params) as Array<{ id: number; campus_id: number; academic_year_id: number }>;

  if (targetStudents.length === 0) {
    res.status(404).json({ error: 'Tidak ada siswa pada filter kampus/kelas tersebut.' });
    return;
  }

  const isMulti = resolved.periods.length > 1;

  const result = db.transaction(() => {
    let createdCount = 0;
    let skippedCount = 0;
    const checkSppDup = db.prepare(
      "SELECT id FROM invoices WHERE student_id = ? AND category = 'SPP' AND billing_month = ? AND billing_year = ?"
    );
    const checkOtherDup = db.prepare(
      'SELECT id FROM invoices WHERE student_id = ? AND category = ? AND billing_month = ? AND billing_year = ? AND title = ?'
    );
    const ins = db.prepare(
      `INSERT INTO invoices (
        invoice_number, student_id, campus_id, academic_year_id, category, title,
        billing_month, billing_year, gross_amount, discount_amount, net_amount, paid_amount,
        status, due_date, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, 'UNPAID', ?, ?)`
    );

    const prefix = category === 'SPP' ? 'SPP' : category === 'PENGEMBANGAN' ? 'DEV' : 'PPDB';
    const nominal = Math.round(gross_amount);
    const defaultDue = due_date || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    for (const s of targetStudents) {
      for (const p of resolved.periods) {
        const periodTitle = formatPeriodTitle(title, p.month, p.year, isMulti);
        const dup =
          category === 'SPP'
            ? checkSppDup.get(s.id, p.month, p.year)
            : checkOtherDup.get(s.id, category, p.month, p.year, periodTitle);
        if (dup) {
          skippedCount++;
          continue;
        }
        const periodDue = isMulti ? computeMonthlyDueDate(p.year, p.month, due_date) : defaultDue;

        ins.run(
          generateInvoiceNumber(prefix),
          s.id,
          s.campus_id,
          s.academic_year_id,
          category,
          periodTitle,
          p.month,
          p.year,
          nominal,
          nominal,
          periodDue,
          req.user!.id
        );
        createdCount++;
      }
    }
    return { createdCount, skippedCount, periodsCount: resolved.periods.length };
  })();

  const firstPeriod = resolved.periods[0];
  const lastPeriod = resolved.periods[resolved.periods.length - 1];
  const periodDesc = isMulti
    ? ` (${resolved.periods.length} bln: ${MONTH_NAMES_ID[firstPeriod.month - 1]} ${firstPeriod.year} – ${MONTH_NAMES_ID[lastPeriod.month - 1]} ${lastPeriod.year})`
    : '';

  logActivity(
    req.user!,
    category,
    'BATCH_INVOICE',
    `Generate massal "${title.trim()}"${periodDesc} Kampus ${campus_id}: ${result.createdCount} dibuat, ${result.skippedCount} dilewati`
  );
  res.status(201).json(result);
});

financeRouter.delete('/invoices/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const inv = db.prepare('SELECT id, category, campus_id, paid_amount, invoice_number FROM invoices WHERE id = ?').get(id) as
    | { id: number; category: string; campus_id: number; paid_amount: number; invoice_number: string }
    | undefined;

  if (!inv) {
    res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
    return;
  }

  const access = checkInvoiceAccess(req.user!, inv.category, inv.campus_id);
  if (!access.allowed) {
    res.status(403).json({ error: access.reason });
    return;
  }

  if (inv.paid_amount > 0 && req.user!.role !== 'super_admin') {
    res.status(400).json({ error: 'Tagihan yang sudah memiliki pembayaran hanya dapat dihapus oleh Super Admin.' });
    return;
  }

  db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
  logActivity(req.user!, inv.category, 'DELETE_INVOICE', `Menghapus tagihan ${inv.invoice_number}`);
  res.json({ ok: true });
});

// --- Payments Recording & History ---
const PAYMENT_DETAIL_SELECT = `
  SELECT p.*, i.invoice_number, i.category, i.title as invoice_title,
         i.gross_amount, i.discount_amount, i.net_amount, i.paid_amount as invoice_paid_amount, i.status as invoice_status,
         s.nisn, s.full_name as student_name, cam.name as campus_name, c.name as class_name,
         m.code as major_code, m.name as major_name,
         u.name as receiver_name, u.nip_niy as receiver_nip, u.role as receiver_role
  FROM payments p
  JOIN invoices i ON p.invoice_id = i.id
  JOIN students s ON p.student_id = s.id
  JOIN campuses cam ON p.campus_id = cam.id
  JOIN classes c ON s.class_id = c.id
  JOIN majors m ON s.major_id = m.id
  LEFT JOIN users u ON p.received_by = u.id
`;

financeRouter.get('/payments', (req: AuthedRequest, res) => {
  const user = req.user!;
  const { category, campus_id, month, year, payment_method, search } = req.query as Record<
    string,
    string | undefined
  >;
  const where: string[] = [];
  const params: unknown[] = [];

  if (user.role !== 'super_admin') {
    const allowedConditions: string[] = [];
    if (hasPermission(user, 'ppdb')) allowedConditions.push("i.category = 'PPDB_SERAGAM'");
    if (hasPermission(user, 'pengembangan')) allowedConditions.push("i.category = 'PENGEMBANGAN'");
    if (hasPermission(user, 'spp_kampus_1') && (user.campus_scope === null || user.campus_scope === 1)) {
      allowedConditions.push("(i.category = 'SPP' AND p.campus_id = 1)");
    }
    if (hasPermission(user, 'spp_kampus_2') && (user.campus_scope === null || user.campus_scope === 2)) {
      allowedConditions.push("(i.category = 'SPP' AND p.campus_id = 2)");
    }
    if (allowedConditions.length === 0) {
      res.json({ payments: [], totalAmount: 0, totalCount: 0 });
      return;
    }
    where.push(`(${allowedConditions.join(' OR ')})`);
  }

  if (category && category !== 'ALL') {
    where.push('i.category = ?');
    params.push(category);
  }
  if (campus_id && campus_id !== 'ALL') {
    where.push('p.campus_id = ?');
    params.push(Number(campus_id));
  }
  if (year && year !== 'ALL' && Number.isInteger(Number(year))) {
    where.push("strftime('%Y', p.payment_date) = ?");
    params.push(String(Number(year)));
  }
  if (month && month !== 'ALL' && Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12) {
    where.push("strftime('%m', p.payment_date) = ?");
    params.push(String(Number(month)).padStart(2, '0'));
  }
  if (payment_method && payment_method !== 'ALL') {
    where.push('p.payment_method = ?');
    params.push(payment_method);
  }
  if (search?.trim()) {
    const q = `%${search.trim()}%`;
    where.push('(p.receipt_number LIKE ? OR s.nisn LIKE ? OR s.full_name LIKE ? OR i.invoice_number LIKE ? OR i.title LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const payments = db
    .prepare(
      `${PAYMENT_DETAIL_SELECT}
       ${whereSql}
       ORDER BY p.payment_date DESC, p.id DESC LIMIT 300`
    )
    .all(...params) as Array<{ amount: number } & Record<string, unknown>>;

  const agg = db
    .prepare(
      `SELECT COUNT(p.id) as total_count, COALESCE(SUM(p.amount), 0) as total_amount
       FROM payments p
       JOIN invoices i ON p.invoice_id = i.id
       JOIN students s ON p.student_id = s.id
       ${whereSql}`
    )
    .get(...params) as { total_count: number; total_amount: number };

  res.json({
    payments,
    totalAmount: agg.total_amount,
    totalCount: agg.total_count,
  });
});

financeRouter.post('/payments', (req: AuthedRequest, res) => {
  const { invoice_id, amount, payment_method = 'TUNAI', payment_date, notes = '' } = req.body as {
    invoice_id?: number;
    amount?: number;
    payment_method?: PaymentMethod;
    payment_date?: string;
    notes?: string;
  };

  if (!invoice_id || typeof amount !== 'number' || amount <= 0) {
    res.status(400).json({ error: 'ID tagihan dan nominal pembayaran (> 0) wajib diisi.' });
    return;
  }

  const inv = db
    .prepare(
      `SELECT i.*, s.full_name as student_name
       FROM invoices i JOIN students s ON i.student_id = s.id
       WHERE i.id = ?`
    )
    .get(invoice_id) as
    | {
        id: number;
        invoice_number: string;
        student_id: number;
        campus_id: number;
        category: string;
        gross_amount: number;
        net_amount: number;
        paid_amount: number;
        student_name: string;
      }
    | undefined;

  if (!inv) {
    res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
    return;
  }

  const access = checkInvoiceAccess(req.user!, inv.category, inv.campus_id);
  if (!access.allowed) {
    res.status(403).json({ error: access.reason });
    return;
  }

  const remaining = Math.max(0, inv.net_amount - inv.paid_amount);
  const payAmount = Math.round(amount);
  if (payAmount > remaining) {
    res.status(400).json({ error: `Nominal pembayaran melebihi sisa tunggakan (Rp ${remaining.toLocaleString('id-ID')}).` });
    return;
  }

  const validMethod: PaymentMethod = ['TUNAI', 'TRANSFER_BANK', 'QRIS', 'VA'].includes(payment_method)
    ? payment_method
    : 'TUNAI';
  const payDate =
    payment_date && /^\d{4}-\d{2}-\d{2}$/.test(payment_date)
      ? payment_date
      : new Date().toISOString().slice(0, 10);
  const receiptNo = generateReceiptNumber();

  const paymentId = db.transaction(() => {
    const pRes = db
      .prepare(
        `INSERT INTO payments (receipt_number, invoice_id, student_id, campus_id, amount, payment_method, payment_date, notes, received_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(receiptNo, inv.id, inv.student_id, inv.campus_id, payAmount, validMethod, payDate, notes.trim(), req.user!.id);

    const newPaid = inv.paid_amount + payAmount;
    const newStatus = computeInvoiceStatus(inv.net_amount, newPaid, inv.gross_amount);
    db.prepare('UPDATE invoices SET paid_amount = ?, status = ? WHERE id = ?').run(newPaid, newStatus, inv.id);

    return Number(pRes.lastInsertRowid);
  })();

  const createdPayment = db.prepare(`${PAYMENT_DETAIL_SELECT} WHERE p.id = ?`).get(paymentId);

  logActivity(
    req.user!,
    inv.category,
    'RECORD_PAYMENT',
    `Pembayaran ${receiptNo} sebesar Rp ${payAmount.toLocaleString('id-ID')} (${inv.student_name})`
  );
  res.status(201).json({ id: paymentId, receipt_number: receiptNo, payment: createdPayment });
});

// --- Integrated Unified Financial Report & Task-Scoped Module Report ---
function buildReportAccessScope(user: NonNullable<AuthedRequest['user']>) {
  const isIntegrated = user.role === 'super_admin' || hasPermission(user, 'laporan');
  const canPpdb = isIntegrated || hasPermission(user, 'ppdb');
  const canPengembangan = isIntegrated || hasPermission(user, 'pengembangan');
  const canSpp1 =
    isIntegrated || (hasPermission(user, 'spp_kampus_1') && (user.campus_scope === null || user.campus_scope === 1));
  const canSpp2 =
    isIntegrated || (hasPermission(user, 'spp_kampus_2') && (user.campus_scope === null || user.campus_scope === 2));

  const allowedInvoiceClauses: string[] = [];
  if (canPpdb) allowedInvoiceClauses.push("i.category = 'PPDB_SERAGAM'");
  if (canPengembangan) allowedInvoiceClauses.push("i.category = 'PENGEMBANGAN'");
  if (canSpp1) allowedInvoiceClauses.push("(i.category = 'SPP' AND i.campus_id = 1)");
  if (canSpp2) allowedInvoiceClauses.push("(i.category = 'SPP' AND i.campus_id = 2)");

  const hasCampusGlobal = isIntegrated || canPpdb || canPengembangan || (canSpp1 && canSpp2);
  let forcedCampusId: number | null = null;
  if (!hasCampusGlobal) {
    if (canSpp1 && !canSpp2) forcedCampusId = 1;
    else if (canSpp2 && !canSpp1) forcedCampusId = 2;
    else if (user.campus_scope !== null) forcedCampusId = user.campus_scope;
  }

  return {
    isIntegrated,
    canPpdb,
    canPengembangan,
    canSpp1,
    canSpp2,
    canSpp: canSpp1 || canSpp2,
    forcedCampusId,
    allowedInvoiceSql: allowedInvoiceClauses.length > 0 ? `(${allowedInvoiceClauses.join(' OR ')})` : '1=0',
  };
}

financeRouter.get(
  '/reports/summary',
  requireAnyPermission('laporan', 'ppdb', 'spp_kampus_1', 'spp_kampus_2', 'pengembangan'),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    const scope = buildReportAccessScope(user);
    const { billing_month, billing_year, campus_id, major_id, class_id, payment_status, search } = req.query as Record<
      string,
      string | undefined
    >;

    const studentWhere: string[] = [];
    const studentParams: unknown[] = [];

    if (scope.forcedCampusId !== null) {
      studentWhere.push('s.campus_id = ?');
      studentParams.push(scope.forcedCampusId);
    } else if (campus_id && campus_id !== 'ALL') {
      studentWhere.push('s.campus_id = ?');
      studentParams.push(Number(campus_id));
    }

    if (major_id && major_id !== 'ALL') {
      studentWhere.push('s.major_id = ?');
      studentParams.push(Number(major_id));
    }
    if (class_id && class_id !== 'ALL') {
      studentWhere.push('s.class_id = ?');
      studentParams.push(Number(class_id));
    }
    if (search?.trim()) {
      studentWhere.push('(s.nisn LIKE ? OR s.full_name LIKE ?)');
      studentParams.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const invConditions: string[] = ['i.student_id = s.id', scope.allowedInvoiceSql];
    const invParams: unknown[] = [];
    if (billing_month && billing_month !== 'ALL') {
      invConditions.push('i.billing_month = ?');
      invParams.push(Number(billing_month));
    }
    if (billing_year && billing_year !== 'ALL') {
      invConditions.push('i.billing_year = ?');
      invParams.push(Number(billing_year));
    }

    const studentWhereSql = studentWhere.length > 0 ? `WHERE ${studentWhere.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT
          s.id as student_id,
          s.nisn,
          s.full_name,
          s.enrollment_status,
          cam.id as campus_id,
          cam.name as campus_name,
          m.code as major_code,
          m.name as major_name,
          c.id as class_id,
          c.name as class_name,
          COALESCE(SUM(CASE WHEN i.category = 'PPDB_SERAGAM' THEN i.gross_amount ELSE 0 END), 0) as ppdb_gross,
          COALESCE(SUM(CASE WHEN i.category = 'PPDB_SERAGAM' THEN i.discount_amount ELSE 0 END), 0) as scholarship_discount,
          COALESCE(SUM(CASE WHEN i.category = 'SPP' THEN i.net_amount ELSE 0 END), 0) as spp_total,
          COALESCE(SUM(CASE WHEN i.category = 'PENGEMBANGAN' THEN i.net_amount ELSE 0 END), 0) as pengembangan_total,
          COALESCE(SUM(i.gross_amount), 0) as total_gross,
          COALESCE(SUM(i.discount_amount), 0) as total_discount,
          COALESCE(SUM(i.net_amount), 0) as total_net,
          COALESCE(SUM(i.paid_amount), 0) as total_paid
         FROM students s
         JOIN campuses cam ON s.campus_id = cam.id
         JOIN majors m ON s.major_id = m.id
         JOIN classes c ON s.class_id = c.id
         LEFT JOIN invoices i ON ${invConditions.join(' AND ')}
         ${studentWhereSql}
         GROUP BY s.id
         ORDER BY cam.id ASC, c.name ASC, s.full_name ASC`
      )
      .all(...invParams, ...studentParams) as Array<{
      student_id: number;
      nisn: string;
      full_name: string;
      enrollment_status: string;
      campus_id: number;
      campus_name: string;
      major_code: string;
      major_name: string;
      class_id: number;
      class_name: string;
      ppdb_gross: number;
      scholarship_discount: number;
      spp_total: number;
      pengembangan_total: number;
      total_gross: number;
      total_discount: number;
      total_net: number;
      total_paid: number;
    }>;

    const enriched = rows
      .map((r) => {
        const totalNet = Number(r.total_net || 0);
        const totalPaid = Number(r.total_paid || 0);
        const remaining = Math.max(0, totalNet - totalPaid);
        const status =
          totalNet === 0 && Number(r.total_gross || 0) === 0
            ? 'NO_BILL'
            : remaining === 0
              ? 'PAID'
              : totalPaid > 0
                ? 'PARTIAL'
                : 'UNPAID';
        return {
          ...r,
          total_remaining: remaining,
          payment_status: status,
        };
      })
      .filter((r) => {
        if (!payment_status || payment_status === 'ALL') return true;
        if (payment_status === 'UNPAID') return r.payment_status === 'UNPAID' || r.payment_status === 'PARTIAL';
        return r.payment_status === payment_status;
      });

    const grandTotals = enriched.reduce(
      (acc, row) => {
        acc.ppdb_gross += Number(row.ppdb_gross);
        acc.scholarship_discount += Number(row.scholarship_discount);
        acc.spp_total += Number(row.spp_total);
        acc.pengembangan_total += Number(row.pengembangan_total);
        acc.total_net += Number(row.total_net);
        acc.total_paid += Number(row.total_paid);
        acc.total_remaining += Number(row.total_remaining);
        return acc;
      },
      {
        ppdb_gross: 0,
        scholarship_discount: 0,
        spp_total: 0,
        pengembangan_total: 0,
        total_net: 0,
        total_paid: 0,
        total_remaining: 0,
      }
    );

    res.json({
      rows: enriched,
      grandTotals,
      reportScope: {
        isIntegrated: scope.isIntegrated,
        canPpdb: scope.canPpdb,
        canSpp: scope.canSpp,
        canSpp1: scope.canSpp1,
        canSpp2: scope.canSpp2,
        canPengembangan: scope.canPengembangan,
        forcedCampusId: scope.forcedCampusId,
      },
    });
  }
);

financeRouter.get(
  '/reports/student-card/:studentId',
  requireAnyPermission('laporan', 'ppdb', 'spp_kampus_1', 'spp_kampus_2', 'pengembangan'),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    const scope = buildReportAccessScope(user);
    const studentId = Number(req.params.studentId);

    const student = db
      .prepare(
        `SELECT s.*, cam.name as campus_name, m.code as major_code, m.name as major_name,
                c.name as class_name, ay.name as academic_year_name
         FROM students s
         JOIN campuses cam ON s.campus_id = cam.id
         JOIN majors m ON s.major_id = m.id
         JOIN classes c ON s.class_id = c.id
         JOIN academic_years ay ON s.academic_year_id = ay.id
         WHERE s.id = ?`
      )
      .get(studentId) as { id: number; campus_id: number } | undefined;

    if (!student) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }

    if (scope.forcedCampusId !== null && student.campus_id !== scope.forcedCampusId) {
      res.status(403).json({ error: 'Akses ditolak. Siswa berada di luar cakupan kampus Anda.' });
      return;
    }

    const invoices = db
      .prepare(
        `SELECT * FROM invoices i
         WHERE i.student_id = ? AND ${scope.allowedInvoiceSql}
         ORDER BY i.billing_year DESC, i.billing_month DESC, i.id ASC`
      )
      .all(studentId);

    const payments = db
      .prepare(
        `SELECT p.*, i.invoice_number, i.category, i.title as invoice_title, u.name as receiver_name
         FROM payments p
         JOIN invoices i ON p.invoice_id = i.id
         LEFT JOIN users u ON p.received_by = u.id
         WHERE p.student_id = ? AND ${scope.allowedInvoiceSql}
         ORDER BY p.payment_date DESC, p.id DESC`
      )
      .all(studentId);

    const uniformItems = scope.canPpdb
      ? db
          .prepare(
            `SELECT oi.*, ui.name as item_name
             FROM ppdb_uniform_order_items oi
             JOIN ppdb_uniform_orders o ON oi.order_id = o.id
             JOIN uniform_items ui ON oi.uniform_item_id = ui.id
             WHERE o.student_id = ?`
          )
          .all(studentId)
      : [];

    const scholarships = scope.canPpdb
      ? db.prepare('SELECT * FROM ppdb_scholarships WHERE student_id = ? ORDER BY id DESC').all(studentId)
      : [];

    res.json({ student, invoices, payments, uniformItems, scholarships });
  }
);

financeRouter.get(
  '/reports/class-student-cards',
  requireAnyPermission('laporan', 'ppdb', 'spp_kampus_1', 'spp_kampus_2', 'pengembangan'),
  (req: AuthedRequest, res) => {
    const user = req.user!;
    const scope = buildReportAccessScope(user);
    const { class_id, billing_month, billing_year, payment_status } = req.query as Record<
      string,
      string | undefined
    >;

    const classId = Number(class_id);
    if (!Number.isInteger(classId) || classId <= 0) {
      res.status(400).json({ error: 'Pilih kelas terlebih dahulu untuk mengunduh laporan massal per kelas.' });
      return;
    }

    const schoolClass = db
      .prepare(
        `SELECT c.*, cam.name as campus_name, m.code as major_code, m.name as major_name, ay.name as academic_year_name
         FROM classes c
         JOIN campuses cam ON c.campus_id = cam.id
         JOIN majors m ON c.major_id = m.id
         JOIN academic_years ay ON c.academic_year_id = ay.id
         WHERE c.id = ?`
      )
      .get(classId) as
      | {
          id: number;
          name: string;
          grade_level: string;
          campus_id: number;
          campus_name: string;
          major_code: string;
          major_name: string;
          academic_year_name: string;
        }
      | undefined;

    if (!schoolClass) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }

    if (scope.forcedCampusId !== null && schoolClass.campus_id !== scope.forcedCampusId) {
      res.status(403).json({ error: 'Akses ditolak. Kelas berada di luar cakupan kampus Anda.' });
      return;
    }

    const students = db
      .prepare(
        `SELECT s.*, cam.name as campus_name, m.code as major_code, m.name as major_name,
                c.name as class_name, c.grade_level, ay.name as academic_year_name
         FROM students s
         JOIN campuses cam ON s.campus_id = cam.id
         JOIN majors m ON s.major_id = m.id
         JOIN classes c ON s.class_id = c.id
         JOIN academic_years ay ON s.academic_year_id = ay.id
         WHERE s.class_id = ?
         ORDER BY s.full_name ASC, s.nisn ASC`
      )
      .all(classId) as Array<{ id: number; nisn: string; full_name: string } & Record<string, unknown>>;

    if (students.length === 0) {
      res.status(404).json({ error: `Belum ada siswa terdaftar di kelas ${schoolClass.name}.` });
      return;
    }

    const invWhere: string[] = ['s.class_id = ?', scope.allowedInvoiceSql];
    const invParams: unknown[] = [classId];
    if (billing_month && billing_month !== 'ALL') {
      invWhere.push('i.billing_month = ?');
      invParams.push(Number(billing_month));
    }
    if (billing_year && billing_year !== 'ALL') {
      invWhere.push('i.billing_year = ?');
      invParams.push(Number(billing_year));
    }

    const allInvoices = db
      .prepare(
        `SELECT i.*
         FROM invoices i
         JOIN students s ON i.student_id = s.id
         WHERE ${invWhere.join(' AND ')}
         ORDER BY i.student_id ASC, i.billing_year ASC, i.billing_month ASC, i.id ASC`
      )
      .all(...invParams) as Array<{
      id: number;
      student_id: number;
      gross_amount: number;
      discount_amount: number;
      net_amount: number;
      paid_amount: number;
    } & Record<string, unknown>>;

    const allPayments = db
      .prepare(
        `SELECT p.*, i.invoice_number, i.category, i.title as invoice_title, u.name as receiver_name
         FROM payments p
         JOIN invoices i ON p.invoice_id = i.id
         JOIN students s ON i.student_id = s.id
         LEFT JOIN users u ON p.received_by = u.id
         WHERE ${invWhere.join(' AND ')}
         ORDER BY p.payment_date DESC, p.id DESC`
      )
      .all(...invParams) as Array<{ student_id: number } & Record<string, unknown>>;

    const invoicesByStudent = new Map<number, typeof allInvoices>();
    for (const inv of allInvoices) {
      const list = invoicesByStudent.get(inv.student_id) || [];
      list.push(inv);
      invoicesByStudent.set(inv.student_id, list);
    }

    const paymentsByStudent = new Map<number, typeof allPayments>();
    for (const pay of allPayments) {
      const list = paymentsByStudent.get(pay.student_id) || [];
      list.push(pay);
      paymentsByStudent.set(pay.student_id, list);
    }

    const studentCards = students
      .map((stu) => {
        const stuInvoices = invoicesByStudent.get(stu.id) || [];
        const stuPayments = paymentsByStudent.get(stu.id) || [];
        let totalGross = 0;
        let totalDiscount = 0;
        let totalNet = 0;
        let totalPaid = 0;

        for (const inv of stuInvoices) {
          totalGross += Number(inv.gross_amount || 0);
          totalDiscount += Number(inv.discount_amount || 0);
          totalNet += Number(inv.net_amount || 0);
          totalPaid += Number(inv.paid_amount || 0);
        }

        const totalRemaining = Math.max(0, totalNet - totalPaid);
        const status: 'PAID' | 'PARTIAL' | 'UNPAID' | 'NO_BILL' =
          totalNet === 0 && totalGross === 0
            ? 'NO_BILL'
            : totalRemaining === 0
              ? 'PAID'
              : totalPaid > 0
                ? 'PARTIAL'
                : 'UNPAID';

        return {
          student: stu,
          invoices: stuInvoices,
          payments: stuPayments,
          totals: {
            total_gross: totalGross,
            total_discount: totalDiscount,
            total_net: totalNet,
            total_paid: totalPaid,
            total_remaining: totalRemaining,
            payment_status: status,
          },
        };
      })
      .filter((entry) => {
        if (!payment_status || payment_status === 'ALL') return true;
        if (payment_status === 'UNPAID') {
          return entry.totals.payment_status === 'UNPAID' || entry.totals.payment_status === 'PARTIAL';
        }
        return entry.totals.payment_status === payment_status;
      });

    res.json({
      schoolClass,
      students: studentCards,
      reportScope: {
        isIntegrated: scope.isIntegrated,
        canPpdb: scope.canPpdb,
        canSpp: scope.canSpp,
        canSpp1: scope.canSpp1,
        canSpp2: scope.canSpp2,
        canPengembangan: scope.canPengembangan,
        forcedCampusId: scope.forcedCampusId,
      },
    });
  }
);

// --- Expenses (Catatan Pengeluaran & Rekap Bulanan/Tahunan) ---
const EXPENSE_DETAIL_SELECT = `
  SELECT e.*, cam.name as campus_name,
         u.name as created_by_name, u.nip_niy as created_by_nip, u.role as created_by_role
  FROM expenses e
  LEFT JOIN campuses cam ON e.campus_id = cam.id
  LEFT JOIN users u ON e.created_by = u.id
`;

financeRouter.get('/expenses', (req: AuthedRequest, res) => {
  const user = req.user!;
  const access = deriveExpenseAccess(user);
  const { month, year, module_key, campus_id, category_label, search } = req.query as Record<
    string,
    string | undefined
  >;

  const where: string[] = [access.allowedSql];
  const params: unknown[] = access.needsCreatorParam ? [user.id] : [];

  if (module_key && module_key !== 'ALL') {
    where.push('e.module_key = ?');
    params.push(module_key);
  }
  if (access.forcedCampusId !== null) {
    where.push('(e.campus_id = ? OR e.campus_id IS NULL)');
    params.push(access.forcedCampusId);
  } else if (campus_id && campus_id !== 'ALL') {
    where.push('e.campus_id = ?');
    params.push(Number(campus_id));
  }
  if (category_label && category_label !== 'ALL') {
    where.push('e.category_label = ?');
    params.push(category_label);
  }
  if (search?.trim()) {
    const q = `%${search.trim()}%`;
    where.push('(e.voucher_number LIKE ? OR e.title LIKE ? OR e.recipient_name LIKE ? OR e.notes LIKE ?)');
    params.push(q, q, q, q);
  }

  // Monthly & Yearly recaps filter by module/campus/category/search (yearly ignores month/year, monthly filters by year if selected)
  const recapBaseSql = where.join(' AND ');
  const recapBaseParams = [...params];

  const monthlyWhere = [...where];
  const monthlyParams = [...params];
  if (year && year !== 'ALL' && Number.isInteger(Number(year))) {
    monthlyWhere.push("strftime('%Y', e.expense_date) = ?");
    monthlyParams.push(String(Number(year)));
  }

  const monthlySummary = db
    .prepare(
      `SELECT
        substr(e.expense_date, 1, 7) as period_ym,
        CAST(strftime('%Y', e.expense_date) AS INTEGER) as year,
        CAST(strftime('%m', e.expense_date) AS INTEGER) as month,
        COUNT(e.id) as tx_count,
        COALESCE(SUM(e.amount), 0) as total_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'PPDB' THEN e.amount ELSE 0 END), 0) as ppdb_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'SPP_KAMPUS_1' THEN e.amount ELSE 0 END), 0) as spp1_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'SPP_KAMPUS_2' THEN e.amount ELSE 0 END), 0) as spp2_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'PENGEMBANGAN' THEN e.amount ELSE 0 END), 0) as pengembangan_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'UMUM' THEN e.amount ELSE 0 END), 0) as umum_amount
       FROM expenses e
       WHERE ${monthlyWhere.join(' AND ')}
       GROUP BY period_ym
       ORDER BY period_ym DESC`
    )
    .all(...monthlyParams);

  const yearlySummary = db
    .prepare(
      `SELECT
        CAST(strftime('%Y', e.expense_date) AS INTEGER) as year,
        COUNT(e.id) as tx_count,
        COALESCE(SUM(e.amount), 0) as total_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'PPDB' THEN e.amount ELSE 0 END), 0) as ppdb_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'SPP_KAMPUS_1' THEN e.amount ELSE 0 END), 0) as spp1_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'SPP_KAMPUS_2' THEN e.amount ELSE 0 END), 0) as spp2_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'PENGEMBANGAN' THEN e.amount ELSE 0 END), 0) as pengembangan_amount,
        COALESCE(SUM(CASE WHEN e.module_key = 'UMUM' THEN e.amount ELSE 0 END), 0) as umum_amount
       FROM expenses e
       WHERE ${recapBaseSql}
       GROUP BY year
       ORDER BY year DESC`
    )
    .all(...recapBaseParams);

  // Full list filters (including month & year)
  const listWhere = [...monthlyWhere];
  const listParams = [...monthlyParams];
  if (month && month !== 'ALL' && Number.isInteger(Number(month)) && Number(month) >= 1 && Number(month) <= 12) {
    listWhere.push("strftime('%m', e.expense_date) = ?");
    listParams.push(String(Number(month)).padStart(2, '0'));
  }

  const listWhereSql = `WHERE ${listWhere.join(' AND ')}`;
  const expenses = db
    .prepare(
      `${EXPENSE_DETAIL_SELECT}
       ${listWhereSql}
       ORDER BY e.expense_date DESC, e.id DESC`
    )
    .all(...listParams);

  const categorySummary = db
    .prepare(
      `SELECT e.category_label, COUNT(e.id) as tx_count, COALESCE(SUM(e.amount), 0) as total_amount
       FROM expenses e
       ${listWhereSql}
       GROUP BY e.category_label
       ORDER BY total_amount DESC`
    )
    .all(...listParams);

  const now = new Date();
  const thisMonthPrefix = now.toISOString().slice(0, 7);
  const thisYearPrefix = String(now.getFullYear());

  const totalsRow = db
    .prepare(
      `SELECT COUNT(e.id) as tx_count, COALESCE(SUM(e.amount), 0) as total_amount
       FROM expenses e
       ${listWhereSql}`
    )
    .get(...listParams) as { tx_count: number; total_amount: number };

  const currentPeriodAgg = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN substr(e.expense_date, 1, 7) = ? THEN e.amount ELSE 0 END), 0) as this_month_amount,
        COALESCE(SUM(CASE WHEN substr(e.expense_date, 1, 4) = ? THEN e.amount ELSE 0 END), 0) as this_year_amount
       FROM expenses e
       WHERE ${access.allowedSql}`
    )
    .get(thisMonthPrefix, thisYearPrefix, ...(access.needsCreatorParam ? [user.id] : [])) as {
    this_month_amount: number;
    this_year_amount: number;
  };

  res.json({
    expenses,
    monthlySummary,
    yearlySummary,
    categorySummary,
    totals: {
      tx_count: totalsRow.tx_count,
      total_amount: totalsRow.total_amount,
      this_month_amount: currentPeriodAgg.this_month_amount,
      this_year_amount: currentPeriodAgg.this_year_amount,
    },
    allowedModules: access.allowedViewModules,
    allowedWriteModules: access.allowedWriteModules,
    forcedCampusId: access.forcedCampusId,
  });
});

financeRouter.post('/expenses', (req: AuthedRequest, res) => {
  const user = req.user!;
  const access = deriveExpenseAccess(user);
  const {
    module_key,
    campus_id,
    category_label,
    title,
    recipient_name = '',
    amount,
    payment_method = 'TUNAI',
    expense_date,
    notes = '',
  } = req.body as {
    module_key?: ExpenseModuleKey;
    campus_id?: number | null;
    category_label?: string;
    title?: string;
    recipient_name?: string;
    amount?: number;
    payment_method?: PaymentMethod;
    expense_date?: string;
    notes?: string;
  };

  if (!title?.trim() || !category_label?.trim() || typeof amount !== 'number' || amount <= 0) {
    res.status(400).json({ error: 'Uraian pengeluaran, kategori, dan nominal (> 0) wajib diisi.' });
    return;
  }

  const targetModule: ExpenseModuleKey =
    module_key && access.allowedWriteModules.includes(module_key) ? module_key : access.allowedWriteModules[0];

  if (module_key && !access.allowedWriteModules.includes(module_key)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses mencatat pengeluaran untuk pos modul tersebut.' });
    return;
  }

  let effectiveCampusId: number | null = campus_id ? Number(campus_id) : null;
  if (targetModule === 'SPP_KAMPUS_1') effectiveCampusId = 1;
  else if (targetModule === 'SPP_KAMPUS_2') effectiveCampusId = 2;
  else if (access.forcedCampusId !== null) effectiveCampusId = access.forcedCampusId;

  const validDate =
    expense_date && /^\d{4}-\d{2}-\d{2}$/.test(expense_date)
      ? expense_date
      : new Date().toISOString().slice(0, 10);
  const validMethod: PaymentMethod = ['TUNAI', 'TRANSFER_BANK', 'QRIS', 'VA'].includes(payment_method)
    ? payment_method
    : 'TUNAI';
  const voucherNo = generateExpenseVoucherNumber(validDate);
  const nominal = Math.round(amount);

  const info = db
    .prepare(
      `INSERT INTO expenses (
        voucher_number, module_key, campus_id, category_label, title, recipient_name,
        amount, payment_method, expense_date, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      voucherNo,
      targetModule,
      effectiveCampusId,
      category_label.trim(),
      title.trim(),
      recipient_name.trim(),
      nominal,
      validMethod,
      validDate,
      notes.trim(),
      user.id
    );

  const created = db.prepare(`${EXPENSE_DETAIL_SELECT} WHERE e.id = ?`).get(Number(info.lastInsertRowid));
  logActivity(
    user,
    `PENGELUARAN_${targetModule}`,
    'CREATE_EXPENSE',
    `Mencatat pengeluaran ${voucherNo} (${title.trim()}) sebesar Rp ${nominal.toLocaleString('id-ID')}`
  );
  res.status(201).json({ id: Number(info.lastInsertRowid), voucher_number: voucherNo, expense: created });
});

financeRouter.put('/expenses/:id', (req: AuthedRequest, res) => {
  const user = req.user!;
  const access = deriveExpenseAccess(user);
  const id = Number(req.params.id);

  const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as
    | {
        id: number;
        voucher_number: string;
        module_key: ExpenseModuleKey;
        campus_id: number | null;
        created_by: number | null;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Catatan pengeluaran tidak ditemukan.' });
    return;
  }

  if (!access.isAdmin && !access.allowedWriteModules.includes(existing.module_key)) {
    res.status(403).json({ error: 'Akses ditolak untuk mengubah pengeluaran pada modul ini.' });
    return;
  }
  if (!access.isAdmin && existing.module_key === 'UMUM' && existing.created_by !== user.id) {
    res.status(403).json({ error: 'Anda hanya dapat mengubah catatan pengeluaran yang Anda buat.' });
    return;
  }
  if (access.forcedCampusId !== null && existing.campus_id !== null && existing.campus_id !== access.forcedCampusId) {
    res.status(403).json({ error: 'Akses ditolak. Pengeluaran berada di luar cakupan kampus Anda.' });
    return;
  }

  const {
    module_key,
    campus_id,
    category_label,
    title,
    recipient_name = '',
    amount,
    payment_method = 'TUNAI',
    expense_date,
    notes = '',
  } = req.body as {
    module_key?: ExpenseModuleKey;
    campus_id?: number | null;
    category_label?: string;
    title?: string;
    recipient_name?: string;
    amount?: number;
    payment_method?: PaymentMethod;
    expense_date?: string;
    notes?: string;
  };

  if (!title?.trim() || !category_label?.trim() || typeof amount !== 'number' || amount <= 0) {
    res.status(400).json({ error: 'Uraian pengeluaran, kategori, dan nominal (> 0) wajib diisi.' });
    return;
  }

  const targetModule: ExpenseModuleKey =
    module_key && access.allowedWriteModules.includes(module_key) ? module_key : existing.module_key;

  if (module_key && !access.allowedWriteModules.includes(module_key)) {
    res.status(403).json({ error: 'Anda tidak memiliki hak akses memindahkan ke pos modul tersebut.' });
    return;
  }

  let effectiveCampusId: number | null = campus_id !== undefined ? (campus_id ? Number(campus_id) : null) : existing.campus_id;
  if (targetModule === 'SPP_KAMPUS_1') effectiveCampusId = 1;
  else if (targetModule === 'SPP_KAMPUS_2') effectiveCampusId = 2;
  else if (access.forcedCampusId !== null) effectiveCampusId = access.forcedCampusId;

  const validDate =
    expense_date && /^\d{4}-\d{2}-\d{2}$/.test(expense_date)
      ? expense_date
      : new Date().toISOString().slice(0, 10);
  const validMethod: PaymentMethod = ['TUNAI', 'TRANSFER_BANK', 'QRIS', 'VA'].includes(payment_method)
    ? payment_method
    : 'TUNAI';
  const nominal = Math.round(amount);

  db.prepare(
    `UPDATE expenses SET
      module_key = ?, campus_id = ?, category_label = ?, title = ?, recipient_name = ?,
      amount = ?, payment_method = ?, expense_date = ?, notes = ?
     WHERE id = ?`
  ).run(
    targetModule,
    effectiveCampusId,
    category_label.trim(),
    title.trim(),
    recipient_name.trim(),
    nominal,
    validMethod,
    validDate,
    notes.trim(),
    id
  );

  const updated = db.prepare(`${EXPENSE_DETAIL_SELECT} WHERE e.id = ?`).get(id);
  logActivity(
    user,
    `PENGELUARAN_${targetModule}`,
    'UPDATE_EXPENSE',
    `Memperbarui pengeluaran ${existing.voucher_number} (${title.trim()})`
  );
  res.json({ expense: updated });
});

financeRouter.delete('/expenses/:id', (req: AuthedRequest, res) => {
  const user = req.user!;
  const access = deriveExpenseAccess(user);
  const id = Number(req.params.id);

  const existing = db.prepare('SELECT id, voucher_number, module_key, campus_id, title, created_by FROM expenses WHERE id = ?').get(id) as
    | {
        id: number;
        voucher_number: string;
        module_key: ExpenseModuleKey;
        campus_id: number | null;
        title: string;
        created_by: number | null;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Catatan pengeluaran tidak ditemukan.' });
    return;
  }

  if (!access.isAdmin && !access.allowedWriteModules.includes(existing.module_key)) {
    res.status(403).json({ error: 'Akses ditolak untuk menghapus pengeluaran pada modul ini.' });
    return;
  }
  if (!access.isAdmin && existing.module_key === 'UMUM' && existing.created_by !== user.id) {
    res.status(403).json({ error: 'Anda hanya dapat menghapus catatan pengeluaran yang Anda buat.' });
    return;
  }
  if (access.forcedCampusId !== null && existing.campus_id !== null && existing.campus_id !== access.forcedCampusId) {
    res.status(403).json({ error: 'Akses ditolak. Pengeluaran berada di luar cakupan kampus Anda.' });
    return;
  }

  db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  logActivity(
    user,
    `PENGELUARAN_${existing.module_key}`,
    'DELETE_EXPENSE',
    `Menghapus pengeluaran ${existing.voucher_number} (${existing.title})`
  );
  res.json({ ok: true });
});
