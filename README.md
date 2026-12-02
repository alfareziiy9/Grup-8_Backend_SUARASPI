# 🏛️ SUARASPI — Platform Aspirasi & Lapor Warga RT

**SUARASPI** adalah platform layanan digital tingkat RT berbasis web (*Full-Stack* **React 19 + Express 5 + PostgreSQL + Supabase Storage**) untuk menampung aspirasi dan keluhan lingkungan, layanan pengajuan surat pengantar pribadi secara privat, dokumentasi rapat terbuka & kegiatan warga, serta manajemen Data Kartu Keluarga (KK) secara transparan dan aman.

Seluruh identitas wilayah (nama platform, RT/RW, Kelurahan, Kecamatan, Kota, Ketua RT, alamat sekretariat, kontak, hingga nama Grup WA) dikelola secara dinamis melalui tabel `rt_profile` — dengan konfigurasi default untuk **RT 14 RW 13, Kelurahan Sidotopo Wetan, Kecamatan Kenjeran, Kota Surabaya**.

---

## 📋 Daftar Isi
1. [Fitur Utama](#-fitur-utama)
2. [Detail Alur Pengguna (End-to-End)](#-detail-alur-pengguna-end-to-end)
3. [Arsitektur & Struktur Proyek](#️-arsitektur--struktur-proyek)
4. [Ringkasan Endpoint REST API](#-ringkasan-endpoint-rest-api)
5. [Cara Menjalankan Secara Lokal](#-cara-menjalankan-secara-lokal)
6. [Deployment Produksi (Vercel + Supabase)](#-deployment-produksi-vercel--supabase)

---

## ✨ Fitur Utama

### 1. Autentikasi Dua Jalur & Navigasi Berbasis Peran
- **Warga**: Daftar & masuk menggunakan **Nomor WhatsApp + Password** (tanpa wajib email; registrasi cukup *Nama Lengkap + Nomor WA + Password*).
- **Pengurus RT (`ketua_rt` / `sekretaris_rt` / `admin`)**: Masuk 2 tahap (**Email + Password → PIN Keamanan 6 Digit**).
- **Navigasi Adaptif**: Setelah login, menu `Beranda` disembunyikan dari Navbar dan pengguna langsung diarahkan ke ruang kerjanya (`/warga` untuk Warga, `/admin` untuk Pengurus RT), sementara ringkasan statistik publik tetap dapat dibuka secara eksplisit melalui `/beranda`.

### 2. Laporan Lingkungan (Publik) & Pengajuan Surat Pengantar RT (Privat)
- **Laporan Lingkungan Publik**: Tampil transparan di `/laporan`, mendukung mode **Warga Anonim**, dukungan (*upvote*), pencatatan multi-saluran (`Web`, `WhatsApp`, `Tatap Muka`, `Rapat Terbuka`), pihak penghubung (`assigned_party`), serta **Keputusan Akhir** wajib saat status ditutup (`Selesai` / `Ditolak`).
- **Pengajuan Surat Pribadi (Privat)**: Dilengkapi **8 Jenis Keperluan Surat**:
  1. *Surat Pengantar KTP/KK*
  2. *Surat Keterangan Domisili*
  3. *Surat Keterangan Tidak Mampu (SKTM)*
  4. *Surat Pengantar Nikah*
  5. *Surat Keterangan Usaha (SKU)*
  6. *Surat Pengantar SKCK*
  7. *Surat Keterangan Kematian*
  8. *Lainnya*
  - Khusus warga yang akunnya sudah **tertaut Data Induk KK** (warga belum tertaut tetap dapat mengirim **Laporan Lingkungan Publik**, sedangkan pengajuan surat privat diblokir dengan `HTTP 403` & ajakan menautkan KK). Otomatis *auto-fill* + berbadge **Warga Terverifikasi KK**.
- **Lampiran Surat Bertandatangan (Supabase Storage Private Signed URL)**: Ketua RT dapat melampirkan file surat bertanda tangan (`PDF/JPG/PNG/WEBP`, maks. `3 MB`) melalui Multer `memoryStorage()` → bucket privat **`suaraspi-private`** di Supabase Storage (`attachment_url = NULL` di database) yang hanya dapat diakses melalui **Signed URL sementara (berlaku 5 menit)**.
- **Bukti Foto Sebelum & Sesudah (*Before–After*)**: Kompresi foto otomatis di sisi klien (*HTML5 Canvas* → `WEBP`/`JPEG` maks. `1280px`), unggah **1–2 foto kondisi awal** saat warga melapor & **1–2 foto bukti penyelesaian** saat Ketua RT menindaklanjuti/menyelesaikan laporan, ditampilkan berdampingan lengkap dengan *lightbox zoom*.
- **Integrasi WhatsApp Praktis**: Tombol **Salin / Bagikan Update ke WhatsApp (`wa.me`)** dengan format pesan rapi siap tempel ke Grup WA warga tanpa biaya API pihak ketiga.

### 3. Manajemen Data Keluarga (KK), Impor Massal & Keamanan Data Sensitif
- **Pencocokan Mandiri Skenario A + Anti-Brute Force**: Warga mengajukan penautan KK lewat `16 digit No. KK + 16 digit NIK + Tanggal Lahir` (dibatasi maks. **5 percobaan/jam per akun**, HTTP `429`). Backend mencocokkan otomatis dengan master RT dan memasukkannya ke antrean persetujuan 1-klik Ketua RT berbadge **Data Cocok di Master RT**.
- **Pembagian Hak Akses dalam KK**: Relasi 1:1 `family_members.user_id` memungkinkan beberapa akun dalam 1 KK (Suami, Istri, Anak dewasa), sedangkan pengajuan perubahan data induk KK dan penghapusan anggota hanya diperbolehkan bagi **Kepala Keluarga** atau anggota yang diberi izin (`can_manage_family`).
- **Impor Massal CSV / Excel (`.xlsx` & `.csv`)**: Template resmi berformat Teks (`@`) pada kolom `no_kk` & `nik` agar Excel tidak merusak 16 digit menjadi notasi ilmiah, pratinjau validasi + deteksi duplikat, mode default *Safe Merge / Skip* plus opsi centang *Perbarui data bila sudah ada*, dieksekusi dalam transaksi PostgreSQL (`BEGIN`...`COMMIT`).
- **Keamanan NIK & No. KK**: *Masking* server-side secara default (`357817**********`), tombol **ikon mata (*on-demand reveal*)** otomatis tersamar kembali setelah **60 detik**, batas intip warga biasa hanya untuk **No. KK + NIK pribadinya** (Kepala Keluarga/berizin dapat melihat seluruh NIK KK), serta **Log Aktivitas Akses KK (`admin_audit_logs`)** yang merekam setiap akses/perubahan tanpa menyimpan angka NIK/No. KK mentah.

### 4. Dashboard Pengurus RT & Agenda Kegiatan
- **Filter Default `"Perlu Tindakan / Belum Tuntas"`** pada tab Laporan agar Ketua RT fokus pada antrean aktif (`Menunggu`, `Diverifikasi`, `Diteruskan`, `Diproses`), terpisah dari tab `Riwayat` (`Selesai`, `Ditolak`) dan `Semua`.
- **Agenda Rapat Terbuka (2x/bulan / Darurat) & Kegiatan Lingkungan** lengkap dengan notulensi dan fitur bagikan ke WhatsApp.
- **Pengaturan Profil Wilayah RT Dinamis (`rt_profile`)** & manajemen PIN 6 digit Pengurus RT.

---

## 🧭 Detail Alur Pengguna (End-to-End)

### A. Matriks Navigasi & Hak Akses per Peran

| Aspek | Pengunjung / Tamu (Belum Login) | Warga (Sudah Login) | Pengurus RT (Login 2-Tahap) |
| :--- | :--- | :--- | :--- |
| **Menu Navbar** | `Beranda`, `Laporan Publik`, `Info & Rapat RT`, `Lacak Tiket`, `Kirim Laporan`, tombol `Buat Laporan` & `Masuk` | `Laporan Publik`, `Info & Rapat RT`, `Lacak Tiket`, `Kirim Laporan`, `Portal Warga`, tombol `Buat Laporan`, Notifikasi, Profil & `Keluar` | `Laporan Publik`, `Info & Rapat RT`, `Lacak Tiket`, `Dashboard RT`, Profil & `Keluar` *(menu `Beranda`, `Portal Warga`, & `Kirim Laporan` disembunyikan agar fokus)* |
| **Klik Logo SUARASPI** | Ke Beranda (`/`) | Ke Portal Warga (`/warga`) | Ke Dashboard RT (`/admin`) |
| **Akses URL `/` atau `/login`** | Membuka Beranda (`/`) atau Login (`/login`) | Otomatis dialihkan ke `/warga` | Otomatis dialihkan ke `/admin` |
| **Akses Statistik Publik** | Langsung di `/` | Eksplisit lewat `/beranda` (tautan *Ringkasan & Statistik Publik* di Footer) | Eksplisit lewat `/beranda` (tautan *Ringkasan & Statistik Publik* di Footer) |
| **Kirim Aspirasi / Surat** | Ditolak — diarahkan masuk/daftar di `/login` | Melalui `/kirim` | Terpusat melalui tombol **Catat Laporan Masuk** di `/admin` |
| **Laporan Privat (Surat)** | Hanya via Kode Tiket di `/lacak` | Milik sendiri di `/warga` atau via Kode Tiket di `/lacak` | Seluruh laporan publik & privat di `/admin` |

---

### B. Alur 1 — Pengunjung / Tamu (Tanpa Login)

1. **Membuka Beranda (`/`)**:
   - Melihat tampilan hero berlatar foto lingkungan, statistik transparansi publik (*Total Laporan Publik*, *Diproses/Diteruskan*, *Selesai*), 4 langkah alur kerja RT, 3 laporan publik terbaru, dan jadwal rapat/kegiatan terdekat.
   - Dapat langsung mengetik **Kode Tiket** pada kotak *Lacak Progres Cepat* di Hero.
2. **Memantau Transparansi Laporan Lingkungan (`/laporan`)**:
   - Menyaring laporan publik berdasarkan kategori, saluran masuk (`Web`, `WhatsApp`, `Tatap Muka`, `Rapat Terbuka`), urgensi, status, dan pencarian kata kunci.
   - Mengklik kartu laporan untuk membuka modal detail: melihat progres 4 tahap, pihak penghubung, keputusan akhir RT, galeri perbandingan foto **Sebelum vs Sesudah**, riwayat tanggapan resmi, memberikan **Dukungan (*Upvote*)**, atau menyalin/membagikan ringkasan ke WhatsApp.
   - *(Laporan administrasi/surat privat tidak pernah tampil di daftar ini.)*
3. **Melihat Agenda Rapat & Kegiatan (`/kegiatan`)**:
   - Memantau jadwal Rapat Terbuka (2x/bulan), rapat darurat, kerja bakti, notulensi hasil rapat, serta membagikan undangan/hasil ke WhatsApp.
4. **Melacak Tiket (`/lacak`)**:
   - Memasukkan Kode Tiket (`ASP-YYYY-XXXXXX`) untuk memantau laporan lingkungan maupun surat pribadi.
   - Jika tiket surat memiliki lampiran PDF/foto surat bertanda tangan dari Ketua RT, pemegang kode tiket dapat mengklik **Lihat** atau **Unduh Surat** (menghasilkan Signed URL Supabase Storage sementara 5 menit).
5. **Mencoba Melapor (`/kirim`) atau Membuka Portal Warga (`/warga`)**:
   - Sistem menampilkan halaman gerbang autentikasi dengan tombol cepat menuju **Masuk (No. WA)** atau **Daftar Akun Warga** (membawa parameter `?redirect=submit` agar kembali ke formulir setelah login).

---

### C. Alur 2 — Registrasi, Login & Penautan Kartu Keluarga (Warga)

1. **Daftar / Masuk Akun Warga (`/login`)**:
   - **Daftar Baru**: Mengisi *Nama Lengkap*, *Nomor WhatsApp* (`08xxxxxxxxxx`), dan *Password* (min. 6 karakter) → akun otomatis aktif dan diarahkan ke **Portal Warga (`/warga`)** (atau halaman `redirect` asal).
   - **Masuk**: Memasukkan *Nomor WhatsApp* dan *Password* → token JWT tersimpan di browser (`suaraspi_token`) dan langsung masuk ke `/warga`.
2. **Penautan Akun ke Data Kartu Keluarga — Skenario A (`/warga` → Tab *Data Keluarga*)**:
   - Jika akun belum tertaut ke KK, warga mengklik **Ajukan Penautan No. KK & NIK** dan mengisi **16 digit No. KK**, **16 digit NIK**, serta **Tanggal Lahir** (plus detail alamat opsional bila data KK belum ada di master RT).
   - *Proteksi Keamanan*: Endpoint dibatasi maksimal **5 percobaan per jam per akun** (`HTTP 429`) dan respons ke warga tidak membocorkan apakah kombinasi KK/NIK ada di database (*anti-oracle*).
   - Backend mencocokkan `(no_kk, nik, tanggal_lahir)` dengan data master RT (`families` & `family_members`), lalu menempatkannya di antrean `/admin` dengan badge **"Data Cocok di Master RT"** (jika cocok) untuk persetujuan 1-klik oleh Ketua RT.
   - Setelah disetujui Ketua RT, warga menerima notifikasi di tab **Notifikasi** dan data KK-nya langsung tampil di `/warga`.
3. **Melihat & Mengelola Data KK Sendiri (`/warga`)**:
   - Secara default, No. KK dan seluruh NIK anggota keluarga ditampilkan tersamar (`357817**********`).
   - Klik **Ikon Mata (*Intip No. KK & NIK*)**:
     - **Anggota Biasa** (mis. Anak / Istri tanpa izin khusus): hanya dapat melihat **No. KK + NIK dirinya sendiri**; NIK anggota lain tetap tersamar dengan label *Terlindung*.
     - **Kepala Keluarga / Anggota Berizin (`can_manage_family`)**: dapat melihat **No. KK + seluruh NIK anggota** dalam KK-nya.
     - Tampilan otomatis tertutup kembali dalam **60 detik**, dan aksi intip tercatat pada `admin_audit_logs`.
   - **Pengajuan Perubahan Data KK**:
     - *Kepala Keluarga / Anggota Berizin*: dapat mengajukan ubah data induk KK, tambah anggota, ubah anggota, atau hapus anggota (semuanya melalui persetujuan Ketua RT).
     - *Anggota Biasa*: dapat melihat daftar anggota KK, mengajukan koreksi data dirinya sendiri, dan mengajukan surat pengantar pribadi.

---

### D. Alur 3 — Penyampaian Aspirasi & Pengajuan Surat Pengantar RT (Warga Login)

1. **Membuka Formulir (`/kirim`)**:
   - Jika akun sudah tertaut KK, halaman menampilkan badge **Warga Terverifikasi KK** serta otomatis mengisi Nama Pelapor, Nomor WA, dan Alamat Rumah (*auto-fill*).
   - Warga memilih sifat laporan:
     - **Mode 1 — Laporan Lingkungan / Umum (Publik)**:
       - Dapat mencentang **Kirim sebagai Warga Anonim** (identitas disembunyikan menjadi *Warga Anonim*, kontak WA tetap dirahasiakan dari publik).
       - Memilih kategori, urgensi (`Rendah`, `Sedang`, `Tinggi`, `Darurat`), judul, lokasi, uraian, dan usulan solusi.
       - Opsional melampirkan **1–2 Foto Kondisi Awal (*Before*)** (`JPG/PNG/WEBP`). Browser otomatis mengompresi foto sebelum dikirim agar hemat kuota warga dan ruang penyimpanan.
     - **Mode 2 — Administrasi / Surat Pribadi (Privat)**:
       - **Wajib sudah tertaut Data Induk KK** (jika belum tertaut, muncul halaman ajakan menautkan KK di `/warga` dan ditolak `HTTP 403` oleh backend; warga belum tertaut tetap bisa melapor di Mode 1 Lingkungan Publik).
       - Mode anonim dinonaktifkan; Nama, Nomor WA aktif, & alamat terisi otomatis (*auto-fill*) dengan badge **Warga Terverifikasi KK**.
       - Wajib memilih **Jenis Keperluan Surat** (1 dari 8 opsi: *KTP/KK, Domisili, SKTM, Nikah, SKU, SKCK, Kematian, Lainnya*) — judul otomatis disarankan.
       - Opsional melampirkan **1–2 Foto Berkas Pendukung** (disimpan di bucket privat `suaraspi-private` Supabase Storage).
2. **Penerbitan Kode Tiket & Pemantauan**:
   - Setelah terkirim, muncul modal **Kode Tiket Pelacakan** (`ASP-YYYY-XXXXXX`) beserta tombol salin.
   - Seluruh laporan publik maupun privat milik warga terkumpul di **Portal Warga (`/warga`) → Tab *Laporan Saya*** dan setiap pembaruan status, balasan, lampiran surat, maupun keputusan akhir memunculkan lencana notifikasi di Navbar & Tab **Notifikasi**.
3. **Mengunduh Surat Pengantar Bertandatangan**:
   - Saat Ketua RT membalas tiket surat dan mengunggah file PDF/foto surat bertanda tangan, warga cukup membuka detail laporan di `/warga` atau `/lacak` lalu mengklik **Lihat** atau **Unduh Surat** (tautan Signed URL aman aktif 5 menit).

---

### E. Alur 4 — Pengelolaan Harian oleh Pengurus RT (`/admin`)

1. **Login 2-Tahap Pengurus RT (`/login` → Tab *Pengurus RT*)**:
   - **Tahap 1**: Masukkan *Email Pengurus RT* & *Password* → backend memverifikasi peran pengurus dan menerbitkan `pinToken` sementara (berlaku 5 menit).
   - **Tahap 2**: Masukkan **PIN Keamanan 6 Digit** → backend menerbitkan JWT penuh dan langsung mengarahkan ke **Dashboard RT (`/admin`)**.
2. **Tab Laporan (Default Filter: `Perlu Tindakan / Belum Tuntas`)**:
   - Saat dibuka, tabel langsung menyaring tiket yang masih butuh tindak lanjut (`Menunggu`, `Diverifikasi`, `Diteruskan`, `Diproses`) agar Ketua RT tidak terbebani tumpukan riwayat lama. Tiket tuntas (`Selesai`, `Ditolak`) dipisahkan pada tombol **Riwayat Selesai / Ditolak**.
   - **Catat Laporan Masuk (Multi-Saluran)**: Mencatat aduan yang masuk lewat WhatsApp, tatap muka, atau rapat terbuka ke sistem terpusat sehingga langsung mendapat kode tiket resmi.
   - **Beri Tanggapan & Pembaruan Progres**:
     - Memperbarui status, mencatat pihak terkait/penghubung (saran dinamis mengikuti `rt_profile`, mis. *Pengurus RT 14 RW 13*, *Kelurahan Sidotopo Wetan*, *Dinas PU*, *PJU/PLN*, *Swadaya Warga*).
     - **Lampiran Surat (PDF/Foto)**: Mengunggah surat pengantar bertanda tangan (`type: "private"` untuk laporan privat).
     - **Foto Bukti Penyelesaian (*After*)**: Mengunggah 1–2 foto hasil perbaikan (dikompresi otomatis di browser). Apabila status diubah ke `Selesai` pada laporan lingkungan tanpa melampirkan foto, tampil *peringatan lembut* sebagai pengingat visual (tetap dapat diselesaikan untuk aduan non-fisik seperti mediasi/kebisingan).
     - **Keputusan Akhir Wajib**: Status `Selesai` / `Ditolak` mewajibkan penjelasan penutup (min. 10 karakter) yang otomatis mengirim notifikasi ke warga.
   - **Bagikan ke WhatsApp & Ekspor**: Setelah menanggapi, modal **Salin / Bagikan ke WhatsApp** langsung siap digunakan untuk diteruskan ke Grup WA warga. Tersedia juga tombol **Unduh Rekap CSV**.
3. **Tab Data KK**:
   - **Sub-tab Daftar Kartu Keluarga**:
     - Menambah/mengedit/menghapus KK & anggota, menautkan akun warga ke individu dalam KK, dan mengatur izin kelola KK (`can_manage_family`) untuk anggota non-Kepala Keluarga.
     - **Ikon Mata per Kartu KK**: Membuka No. KK & NIK asli selama 60 detik (tercatat di Audit Log). Edit data KK/anggota tetap aman tanpa membuka masking (field No. KK/NIK kosong akan mempertahankan nilai lama).
     - **Impor Massal CSV / Excel**: Klik **Impor CSV / Excel** → *Unduh Template `.xlsx`/`.csv`* → *Unggah file* → tinjau *Pratinjau Validasi* (KK baru, anggota baru, duplikat dilewati, daftar baris error + opsi centang *"Perbarui data bila sudah ada"*) → klik **Konfirmasi & Impor Data KK**.
   - **Sub-tab Verifikasi Pengajuan Warga**:
     - Meninjau antrean penautan KK (Skenario A dengan tombol **Setujui 1-Klik** bagi yang berbadge *Data Cocok di Master RT*) serta pengajuan perubahan/penambahan/penghapusan anggota oleh Kepala Keluarga.
   - **Sub-tab Log Aktivitas KK**:
     - Memantau seluruh riwayat akses daftar KK, aksi intip NIK/No. KK (baik oleh pengurus maupun warga), impor massal, serta perubahan data KK lengkap dengan aktor, peran, ringkasan tersamar, alamat IP, dan waktu.
4. **Tab Rapat & Kegiatan**:
   - Membuat/mengedit jadwal Rapat Terbuka (2x/bulan), rapat darurat, dan kerja bakti, menautkannya ke laporan warga terkait, menulis notulensi rapat, dan membagikan pengumuman ke WA.
5. **Tab Kategori & Pengaturan RT**:
   - Mengelola kategori laporan (termasuk pengaturan visibilitas default publik/privat).
   - Mengubah profil wilayah RT dinamis (`rt_profile`) yang otomatis memperbarui seluruh antarmuka, judul tab browser, copyright Footer, format pesan WA, dan notifikasi sistem.
   - Mengubah **PIN Keamanan 6 Digit** Pengurus RT (dengan konfirmasi password saat ini).

---

### F. Diagram Alur Sistem Ringkas

```mermaid
flowchart TD
    Start(["Pengguna Membuka SUARASPI"]) --> AuthCheck{"Sudah Login?"}

    AuthCheck -- "Belum" --> Public["Beranda / · Laporan Publik /laporan · Kegiatan /kegiatan · Lacak /lacak"]
    Public --> LoginPage["Masuk / Daftar di /login"]

    AuthCheck -- "Warga" --> CitizenPortal["Portal Warga /warga"]
    AuthCheck -- "Pengurus RT" --> AdminDash["Dashboard RT /admin"]

    LoginPage -- "Warga: WA + Password" --> CitizenPortal
    LoginPage -- "Pengurus: Email + Password" --> PinStep["Verifikasi PIN 6 Digit"]
    PinStep -- "Valid" --> AdminDash

    CitizenPortal --> LinkKK["Ajukan Penautan KK Skenario A (No. KK + NIK + Tgl Lahir)"]
    CitizenPortal --> SubmitForm["Kirim Aspirasi / Surat di /kirim"]
    CitizenPortal --> RevealSelf["Ikon Mata: Intip KK & NIK 60 dtk (Tercatat di Audit Log)"]

    SubmitForm -- "Lingkungan Publik" --> BeforePhoto["Opsional 1-2 Foto Before (Kompresi Klien ke Supabase Public Bucket)"]
    SubmitForm -- "Surat Privat: 8 Jenis" --> PrivateDoc["Visibilitas Privat + Foto Berkas (Supabase Private Signed URL)"]

    BeforePhoto --> QueueRT["Antrean Perlu Tindakan di /admin"]
    PrivateDoc --> QueueRT
    LinkKK --> VerifyKK["Antrean Verifikasi KK di /admin (Badge: Data Cocok di Master RT)"]

    AdminDash --> QueueRT
    AdminDash --> VerifyKK
    AdminDash --> BulkImport["Impor Massal CSV/Excel Data KK (Preview, Transaksi DB & Audit Log)"]

    QueueRT --> RespondRT["Tanggapan Resmi RT + Pihak Penghubung + Surat PDF Private + 1-2 Foto After"]
    RespondRT --> CloseTicket["Status Selesai/Ditolak + Keputusan Akhir Wajib"]
    CloseTicket --> NotifyWarga["Notifikasi Akun + Share Grup WA + Unduh Surat Signed URL 5 Menit"]
```

---

## 🛠️ Arsitektur & Struktur Proyek

```text
.
├── Backend/                        # Express 5 REST API (Layered Architecture)
│   ├── config/database.js          # Pool koneksi PostgreSQL (lokal & Supabase Transaction/Session Pooler)
│   ├── middlewares/                # Auth JWT/RBAC, familyAccess, rateLimiter, Multer RAM upload, logger, error
│   ├── routes/                     # Definisi endpoint: auth, reports, families, activities, categories, settings, notifications
│   ├── controllers/                # Handler HTTP request/response
│   ├── services/                   # Logika bisnis, Supabase Storage (public/private signed URL), ExcelJS import, audit log
│   ├── repositories/               # Query SQL terparameterisasi (anti SQL injection) & transaksi
│   ├── scripts/migrate.js          # Migrasi skema idempoten & seed data awal (mendukung DIRECT_URL Supabase)
│   ├── scripts/setupStorage.js     # Utilitas pembuatan otomatis 2 bucket Supabase Storage (public & private)
│   ├── utils/                      # Sanitasi, masking NIK/KK, cache memori, retry
│   ├── api_tests.http              # Koleksi pengujian REST API
│   └── vercel.json                 # Konfigurasi Serverless Vercel Backend
├── Frontend/                       # React 19 + Vite 6 + Tailwind CSS v4 (Feature-Based SPA)
│   ├── public/images/              # Aset statis: logo-suaraspi.png & hero-bg.webp
│   ├── src/
│   │   ├── components/             # UI design system (Button, Card, Modal, dll.), layout (Navbar, Footer), galeri Before-After
│   │   ├── context/                # AuthContext, RtProfileContext, ToastContext
│   │   ├── features/               # home, auth, reports, activities, citizen, admin
│   │   ├── services/               # apiClient & modul layanan REST API
│   │   └── utils/                  # formatters, validators, imageCompressor (Canvas), whatsapp, sanitize
│   └── vercel.json                 # SPA rewrite rule untuk Vercel Frontend
└── Database/
    ├── schema.sql                  # Skema SQL lengkap (12 tabel + index + seed)
    └── dbdiagram.dbml              # Diagram relasi entitas (DBML)
```

---

## 📡 Ringkasan Endpoint REST API

| Grup | Method & Endpoint | Akses | Fungsi |
| :--- | :--- | :--- | :--- |
| **Sistem** | `GET /api/health`, `GET /api/db-test` | Publik | Cek status server & koneksi PostgreSQL |
| **Profil RT** | `GET /api/settings/profile` | Publik | Ambil profil wilayah dinamis (`rt_profile`) |
| | `PUT /api/settings/profile` | Pengurus RT | Perbarui profil wilayah RT |
| **Autentikasi** | `POST /api/auth/register`, `POST /api/auth/login` | Publik | Daftar & masuk Warga (No. WA + Password) |
| | `POST /api/auth/admin/login`, `POST /api/auth/admin/verify-pin` | Publik | Login 2 tahap Pengurus RT (Email+Password → PIN 6 digit) |
| | `PUT /api/auth/admin/pin` | Pengurus RT | Ubah PIN keamanan 6 digit |
| | `GET /api/auth/me` | Login | Profil sesi aktif beserta status verifikasi KK |
| **Laporan & Surat** | `GET /api/reports`, `GET /api/reports/stats` | Opsional Login | Daftar laporan (publik / milik sendiri / `scope=all` pengurus + filter `Perlu Tindakan`/`Riwayat`) |
| | `GET /api/reports/:id`, `GET /api/reports/track/:code` | Opsional Login | Detail laporan & lacak via kode tiket |
| | `POST /api/reports` | Login | Kirim aspirasi/surat (+ opsional maks. 2 foto `before`) |
| | `PUT /api/reports/:id`, `DELETE /api/reports/:id` | Pemilik / Pengurus | Ubah status/data laporan atau hapus (+ cleanup Supabase Storage) |
| | `PATCH /api/reports/:id/upvote` | Publik | Dukung aspirasi lingkungan publik |
| | `POST /api/reports/:id/responses` | Pengurus RT | Kirim tanggapan resmi (+ opsional 1 lampiran surat & 2 foto `after`) |
| | `GET /api/reports/:id/responses/:responseId/attachment-url` | Pelapor / Pengurus | Signed URL sementara (5 menit) lampiran surat |
| | `GET /api/reports/track/:code/responses/:responseId/attachment-url` | Kode Tiket | Signed URL sementara lampiran via kode tiket |
| | `GET /api/reports/:id/photos/:photoId/url` & `.../track/:code/photos/:photoId/url` | Pelapor / Pengurus / Kode Tiket | Signed URL sementara foto laporan privat |
| **Data KK & Audit** | `GET /api/families/my`, `POST /api/families/my/reveal` | Warga Login | Lihat KK sendiri (masked) & intip No. KK/NIK (60 detik, sesuai peran KK) |
| | `POST /api/families/my/requests` | Warga Login | Ajukan penautan Skenario A (rate-limit 5x/jam) atau ubah data KK |
| | `GET /api/families`, `POST/PUT/DELETE /api/families/:id` | Pengurus RT | CRUD Data KK (default selalu masked + tercatat di audit log) |
| | `POST /api/families/:id/reveal` | Pengurus RT | On-demand reveal No. KK & NIK asli (60 detik + audit log) |
| | `POST/PUT/DELETE /api/families/:id/members...`, `PATCH .../permission`, `POST .../link-user` | Pengurus RT | Kelola anggota keluarga, izin `can_manage_family`, & tautan akun |
| | `GET /api/families/requests/all`, `PATCH /api/families/requests/:requestId/review` | Pengurus RT | Antrean & persetujuan pengajuan penautan/perubahan KK warga |
| | `GET /api/families/import/template`, `POST /api/families/import/preview`, `POST /api/families/import/commit` | Pengurus RT | Unduh template `.xlsx`/`.csv`, pratinjau validasi, & impor massal transaksional |
| | `GET /api/families/audit-logs` | Pengurus RT | Log aktivitas akses, intip NIK/KK, impor, & perubahan data KK |
| **Kegiatan, Kategori & Notifikasi** | `GET/POST/PUT/DELETE /api/activities`, `/api/categories` | Publik (GET) / Pengurus | Manajemen agenda rapat/kegiatan & kategori laporan |
| | `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all` | Login | Notifikasi progres laporan, keputusan akhir, & verifikasi KK |

---

## 🚀 Cara Menjalankan Secara Lokal

### Prasyarat
- **Node.js** v18+ (disarankan v20+)
- **PostgreSQL** 14+ (lokal atau **Supabase** PostgreSQL)
- Proyek **Supabase** *(opsional saat lokal bila ingin mencoba unggah lampiran surat & foto Before–After ke Supabase Storage)*

### 1. Setup Database & Backend
```bash
cd Backend
npm install
```
Salin [`Backend/.env.example`](Backend/.env.example) menjadi `Backend/.env`, lalu sesuaikan kredensial PostgreSQL, `JWT_SECRET`, `CORS_ORIGIN`, dan Supabase Storage:
```env
PORT=5000
DB_USER=postgres
DB_HOST=127.0.0.1
DB_NAME=portal_aspirasi_desa
DB_PASSWORD=password_postgres_anda
DB_PORT=5432
JWT_SECRET=ganti_dengan_secret_acak_yang_panjang
CORS_ORIGIN=http://localhost:5173

# Supabase Storage (Backend only — JANGAN kirim SERVICE_ROLE_KEY ke Frontend)
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
SUPABASE_PUBLIC_BUCKET=suaraspi-public
SUPABASE_PRIVATE_BUCKET=suaraspi-private
```
Jalankan migrasi skema & seed akun demo (aman dijalankan berulang kali / idempoten):
```bash
npm run migrate
npm run setup:storage   # opsional: membuat otomatis bucket suaraspi-public & suaraspi-private di Supabase
npm run dev
```
> **Penting:** Jika Anda menjalankan [`Database/schema.sql`](Database/schema.sql) secara manual lewat DBeaver/pgAdmin, **wajib jalankan `npm run migrate` setelahnya** agar hash `bcrypt` password & PIN 6 digit akun demo terbentuk secara valid. *(Di Windows PowerShell, gunakan `npm.cmd` bila execution policy memblokir `npm.ps1`.)*

### 2. Setup Frontend
```bash
cd Frontend
npm install
```
Salin [`Frontend/.env.example`](Frontend/.env.example) menjadi `Frontend/.env` (`VITE_API_URL=http://localhost:5000/api`), lalu jalankan:
```bash
npm run dev
```
Buka aplikasi di `http://localhost:5173`.

### Akun Demo Bawaan (Setelah `npm run migrate`)
- **Ketua RT (Login 2-Tahap)**: Email `admin@rt14.sidotopowetan.id` · Password `admin123` · PIN `141300`
- **Warga (Kepala Keluarga KK Terverifikasi)**: Nomor WA `081234567890` · Password `warga123`

---

## ☁️ Deployment Produksi (Vercel + Supabase)

> **Catatan Arsitektur:** Autentikasi tetap menggunakan **Express JWT + `bcryptjs` + PIN 6 digit** (Warga No. WA + Password, Pengurus RT 2-Tahap). Supabase digunakan untuk **PostgreSQL Database** dan **Supabase Storage (2 Bucket)**.

1. **Database & Storage (Supabase)**:
   - Buat proyek baru di [Supabase](https://supabase.com).
   - Buka **Connect → Connection String**:
     - Salin **Transaction Pooler (port `6543`, IPv4)** sebagai `DATABASE_URL` (dipakai runtime serverless Vercel).
     - Salin **Session Pooler (port `5432`, IPv4)** sebagai `DIRECT_URL` (dipakai saat menjalankan migrasi DDL `npm run migrate`).
   - Buka **Settings → API**: salin `Project URL` (`SUPABASE_URL`) dan `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`).
   - Dari terminal lokal, jalankan migrasi skema dan setup 2 bucket Storage ke proyek Supabase Anda:
     ```bash
     cd Backend
     # pastikan DATABASE_URL, DIRECT_URL, SUPABASE_URL, dan SUPABASE_SERVICE_ROLE_KEY mengarah ke proyek Supabase
     npm run migrate
     npm run setup:storage
     ```
     *(Skrip `setup:storage` akan membuat bucket publik `suaraspi-public` dan bucket privat `suaraspi-private` dengan batas 3 MB & whitelist PDF/JPG/PNG/WEBP secara otomatis.)*
2. **Backend (Vercel)**:
   - Deploy folder `Backend/` menggunakan [`Backend/vercel.json`](Backend/vercel.json).
   - Set Environment Variables di Vercel Backend:
     - `NODE_ENV=production`
     - `DATABASE_URL` *(Supabase Transaction Pooler port `6543`)*
     - `DB_POOL_MAX=5`
     - `JWT_SECRET` & `JWT_EXPIRES_IN=7d`
     - `CORS_ORIGIN=https://domain-frontend-anda.vercel.app`
     - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PUBLIC_BUCKET=suaraspi-public`, `SUPABASE_PRIVATE_BUCKET=suaraspi-private`
   - Seluruh unggahan file (surat PDF, foto *before–after*, dan file impor Excel/CSV) diproses sepenuhnya di RAM (`multer.memoryStorage()`) tanpa menulis ke disk lokal Vercel.
3. **Frontend (Vercel)**:
   - Deploy folder `Frontend/` menggunakan [`Frontend/vercel.json`](Frontend/vercel.json) (SPA rewrite fallback).
   - Set Environment Variable: `VITE_API_URL=https://domain-backend-anda.vercel.app/api`.

---

© 2026 Pengurus RT 14 RW 13 Sidotopo Wetan, Kec. Kenjeran, Surabaya. Platform SUARASPI.
