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

export type InvoiceCategory = 'PPDB_SERAGAM' | 'SPP' | 'PENGEMBANGAN';
export type InvoiceStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type PaymentMethod = 'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA';
export type ExpenseModuleKey = 'PPDB' | 'SPP_KAMPUS_1' | 'SPP_KAMPUS_2' | 'PENGEMBANGAN' | 'UMUM';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  campus_scope: number | null;
  nip_niy: string | null;
  is_active: number;
  permissions: PermissionKey[];
}

export const ALL_PERMISSIONS: PermissionKey[] = [
  'ppdb',
  'spp_kampus_1',
  'spp_kampus_2',
  'pengembangan',
  'laporan',
  'import_excel',
  'master_data',
  'user_management',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  super_admin: [...ALL_PERMISSIONS],
  bendahara_ppdb: ['ppdb', 'import_excel'],
  bendahara_spp_1: ['spp_kampus_1', 'import_excel'],
  bendahara_spp_2: ['spp_kampus_2', 'import_excel'],
  bendahara_pengembangan: ['pengembangan', 'import_excel'],
};

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  bendahara_ppdb: 'Bendahara 1 (PPDB)',
  bendahara_spp_1: 'Bendahara 2 (SPP Kampus 1)',
  bendahara_spp_2: 'Bendahara 3 (SPP Kampus 2)',
  bendahara_pengembangan: 'Bendahara 4 (Pengembangan)',
};
