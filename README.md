# Siskeu Sekolah

Sistem Informasi Keuangan Sekolah (SPP, Dana Pengembangan, PPDB & Seragam, Pengeluaran, Pembayaran, serta Laporan Terpadu & Per Siswa).

## Persiapan Upload ke GitHub

File sensitif dan data lokal sudah otomatis dikecualikan melalui `.gitignore`:
- `data/` dan seluruh file database `*.db`, `*.db-wal`, `*.db-shm`, `*.sqlite*`
- `.env` dan variasi `.env.*` (kecuali `.env.example`)
- `node_modules/`, `dist/`, dan aset sementara

Pastikan tidak ada file `.env` atau folder `data/` yang ikut ter-commit sebelum melakukan `git push`.

## Menjalankan di Lokal

```bash
npm install
npm run dev
```

Aplikasi berjalan pada `http://localhost:3000`.

## Deployment / Hosting Produksi

1. **Build & Start Command**:
   - Install: `npm install`
   - Build: `npm run build`
   - Start: `NODE_ENV=production npm start`

2. **Environment Variables di Panel Hosting** (jangan simpan rahasia di repositori):
   - `NODE_ENV=production`
   - `PORT=3000` (atau sesuai port yang diberikan platform hosting)
   - `SESSION_SECRET` — **wajib diisi** string acak panjang (minimal 32 karakter, misalnya dari `openssl rand -hex 32`) agar sesi login tidak ter-reset saat server restart.
   - `DATA_DIR` — arahkan ke persistent volume/disk di hosting (misal `/var/data/siskeu`) agar database SQLite (`siskeu.db`) tidak hilang saat deploy ulang.

3. **Pengaturan Awal Setelah Online**:
   - Buka halaman login, tarik tali lampu ke bawah untuk memunculkan formulir aktivasi/login.
   - Masuk sebagai Admin dan lengkapi **Identitas Sekolah, Kepala Sekolah, Bendahara Utama, serta Tanda Tangan / Stempel** di menu **Master Data**.
