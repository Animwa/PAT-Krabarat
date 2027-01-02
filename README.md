# PAT2026 - KRABAR (Deploy Vercel Aman dengan Proxy `/api/gas`)

Struktur resmi Vercel: **serverless function `api/gas.js`** di root + **file statis di `public/`** + **`package.json` tanpa dependencies** (deploy cepat, tanpa konflik build, dan tanpa URL `/exec` di repositori).

## Struktur Folder

```text
PAT2026-DEPLOY/
├── api/
│   └── gas.js         ← Proxy serverless Vercel (/api/gas)
├── public/            ← Seluruh file web statis & PWA (served di /)
│   ├── index.html
│   ├── config.js      (window.OS_GAS_URL = '/api/gas')
│   ├── manifest.json
│   ├── sw.js
│   ├── offline.html
│   ├── apple-touch-icon.png
│   ├── assets/
│   ├── icon/
│   └── src/assets/images/
├── package.json       ← Tanpa dependencies (agar Vercel aktifkan Node.js untuk /api)
├── vercel.json        ← Header cache (tanpa outputDirectory: ".")
└── .gitignore         ← Melindungi gas/, *.gs, dan .env*
```

## Langkah Deploy di Vercel

1. **Environment Variables** di Vercel (**Project Settings → Environment Variables**):
   - **Type:** `Secret`
   - **Key:** `GAS_WEBAPP_URL`
   - **Value:** URL Web App Google Apps Script (`https://script.google.com/macros/s/.../exec`)
   - **Environments:** centang `Production` (dan `Preview` jika diperlukan)
   - Klik **Save**.

2. **Project Settings → Build & Development Settings** di Vercel:
   - Biarkan **Framework Preset:** `Other`
   - Kosongkan / matikan override **Build Command** dan **Output Directory** (agar Vercel otomatis memakai folder `public/` untuk statis dan `api/` untuk fungsi server).

3. **Push isi folder `PAT2026-DEPLOY/` ke GitHub** (hapus dulu file/folder lama yang ada di root repo jika sebelumnya tidak di dalam `public/`, dan pastikan tidak ada `api/gas.ts` atau `gas/`):
   ```bash
   git add -A
   git commit -m "Fix Vercel /api/gas serverless layout"
   git push
   ```

4. Di Vercel, lakukan **Redeploy** (otomatis jalan jika terhubung ke GitHub). Cek `https://<domain-vercel-anda>/api/gas?action=health` — harus mengembalikan JSON (`ok: true`), bukan `404`.
