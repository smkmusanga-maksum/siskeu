export type UserRole =
  | 'super_admin'
  | 'bendahara_ppdb'
  | 'bendahara_spp_1'
  | 'bendahara_spp_2'
  | 'bendahara_pengembangan';

export type PermissionKey =
  | 'ppdb'
  | 'spp_kampus_1'
  | 'spp_kampus_2'
  | 'pengembangan'
  | 'laporan'
  | 'import_excel'
  | 'master_data'
  | 'user_management';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  campus_scope: number | null;
  nip_niy: string | null;
  is_active: number;
  permissions: PermissionKey[];
  created_at?: string;
}

export interface SchoolProfile {
  id: number;
  name: string;
  npsn: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  city: string;
  logo_data_url: string;
  principal_name: string;
  principal_nip: string;
  principal_signature_url: string;
  treasurer_name: string;
  treasurer_nip: string;
  treasurer_signature_url: string;
  stamp_url: string;
}

export interface Campus {
  id: number;
  code: string;
  name: string;
  address: string;
}

export interface AcademicYear {
  id: number;
  name: string;
  is_active: number;
}

export interface Major {
  id: number;
  code: string;
  name: string;
}

export interface SchoolClass {
  id: number;
  name: string;
  grade_level: string;
  campus_id: number;
  major_id: number;
  academic_year_id: number;
  campus_name: string;
  major_code: string;
  major_name: string;
  academic_year_name: string;
}

export interface Student {
  id: number;
  nisn: string;
  full_name: string;
  gender: 'L' | 'P';
  campus_id: number;
  major_id: number;
  class_id: number;
  academic_year_id: number;
  enrollment_status: 'PPDB' | 'AKTIF' | 'LULUS';
  parent_name: string;
  parent_phone: string;
  campus_name: string;
  major_code: string;
  major_name: string;
  class_name: string;
  grade_level: string;
  academic_year_name: string;
}

export interface UniformItem {
  id: number;
  name: string;
  unit_price: number;
  is_active: number;
}

export interface UniformOrderItem {
  id: number;
  order_id: number;
  uniform_item_id: number;
  item_name: string;
  size: string;
  qty: number;
  unit_price: number;
  subtotal: number;
}

export interface PpdbOrder {
  id: number;
  student_id: number;
  nisn: string;
  student_name: string;
  campus_name: string;
  class_name: string;
  total_amount: number;
  notes: string;
  created_at: string;
  items: UniformOrderItem[];
}

export interface PpdbScholarship {
  id: number;
  student_id: number;
  nisn: string;
  student_name: string;
  campus_name: string;
  class_name: string;
  title: string;
  discount_type: 'FIXED' | 'PERCENT';
  discount_value: number;
  computed_amount: number;
  notes: string;
  created_at: string;
}

export interface Invoice {
  id: number;
  invoice_number: string;
  student_id: number;
  campus_id: number;
  academic_year_id: number;
  category: 'PPDB_SERAGAM' | 'SPP' | 'PENGEMBANGAN';
  title: string;
  billing_month: number | null;
  billing_year: number;
  gross_amount: number;
  discount_amount: number;
  net_amount: number;
  paid_amount: number;
  status: 'UNPAID' | 'PARTIAL' | 'PAID';
  due_date: string;
  nisn: string;
  student_name: string;
  campus_name: string;
  class_name: string;
  major_code: string;
  major_name: string;
}

export type ExpenseModuleKey =
  | 'PPDB'
  | 'SPP_KAMPUS_1'
  | 'SPP_KAMPUS_2'
  | 'PENGEMBANGAN'
  | 'UMUM';

export interface PaymentRecord {
  id: number;
  receipt_number: string;
  invoice_id: number;
  invoice_number: string;
  category: string;
  invoice_title: string;
  gross_amount?: number;
  discount_amount?: number;
  net_amount?: number;
  invoice_paid_amount?: number;
  invoice_status?: 'UNPAID' | 'PARTIAL' | 'PAID';
  student_id: number;
  nisn: string;
  student_name: string;
  campus_id: number;
  campus_name: string;
  class_name: string;
  major_code?: string;
  major_name?: string;
  amount: number;
  payment_method: 'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA';
  payment_date: string;
  notes: string;
  receiver_name: string;
  receiver_nip?: string | null;
  receiver_role?: UserRole | string;
}

export interface ExpenseRecord {
  id: number;
  voucher_number: string;
  module_key: ExpenseModuleKey;
  campus_id: number | null;
  campus_name?: string | null;
  category_label: string;
  title: string;
  recipient_name: string;
  amount: number;
  payment_method: 'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA';
  expense_date: string;
  notes: string;
  created_by: number;
  created_by_name: string;
  created_by_nip?: string | null;
  created_by_role?: UserRole | string;
  created_at?: string;
}

export interface ExpenseMonthlySummary {
  period_ym: string;
  year: number;
  month: number;
  tx_count: number;
  total_amount: number;
  ppdb_amount: number;
  spp1_amount: number;
  spp2_amount: number;
  pengembangan_amount: number;
  umum_amount: number;
}

export interface ExpenseYearlySummary {
  year: number;
  tx_count: number;
  total_amount: number;
  ppdb_amount: number;
  spp1_amount: number;
  spp2_amount: number;
  pengembangan_amount: number;
  umum_amount: number;
}

export interface ExpenseCategorySummary {
  category_label: string;
  tx_count: number;
  total_amount: number;
}

export interface ExpensesResponse {
  expenses: ExpenseRecord[];
  monthlySummary: ExpenseMonthlySummary[];
  yearlySummary: ExpenseYearlySummary[];
  categorySummary: ExpenseCategorySummary[];
  totals: {
    tx_count: number;
    total_amount: number;
    this_month_amount: number;
    this_year_amount: number;
  };
  allowedModules: ExpenseModuleKey[];
  allowedWriteModules: ExpenseModuleKey[];
  forcedCampusId: number | null;
}

export interface ReportSummaryRow {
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
  total_remaining: number;
  payment_status: 'PAID' | 'PARTIAL' | 'UNPAID' | 'NO_BILL';
}

export interface ReportScope {
  isIntegrated: boolean;
  canPpdb: boolean;
  canSpp: boolean;
  canSpp1: boolean;
  canSpp2: boolean;
  canPengembangan: boolean;
  forcedCampusId: number | null;
}

export interface StudentCardData {
  student: Student;
  invoices: Invoice[];
  payments: PaymentRecord[];
  uniformItems: UniformOrderItem[];
  scholarships: PpdbScholarship[];
}

export interface ClassStudentCardItem {
  student: Student;
  invoices: Invoice[];
  payments: PaymentRecord[];
  totals: {
    total_gross: number;
    total_discount: number;
    total_net: number;
    total_paid: number;
    total_remaining: number;
    payment_status: 'PAID' | 'PARTIAL' | 'UNPAID' | 'NO_BILL';
  };
}

export interface ClassStudentCardsResponse {
  schoolClass: SchoolClass & { academic_year_name: string };
  students: ClassStudentCardItem[];
  reportScope: ReportScope;
}

export interface ActivityLog {
  id: number;
  user_id: number;
  user_name: string;
  user_role: string;
  action: string;
  module: string;
  target_summary: string;
  created_at: string;
}
