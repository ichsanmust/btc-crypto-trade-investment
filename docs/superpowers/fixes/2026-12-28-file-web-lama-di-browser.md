# Browser masih memakai tampilan lama setelah deploy

Status: Aktif di VPS sejak 2026-12-28

Ditemukan saat pemilik melaporkan perbaikan [skala harga](2026-12-28-skala-harga-sentuh.md) belum terasa sesudah deploy 2026-12-28.

- **Gejala:** Setelah versi baru dipasang, browser masih memakai file JavaScript lama. Terulang di Chromium: sesudah file di server diganti, `chart-base.js` lama tetap dipakai saat halaman dibuka lagi dan saat dimuat ulang.
- **Akar masalah:** Jawaban server tidak membawa `Cache-Control`. Browser lalu menebak sendiri berapa lama file boleh dipakai tanpa bertanya (umumnya 10% dari umur file). App bot sudah mengirim `no-cache`.
- **Perbaikan:** [`app.py`](../../../bti/web/app.py): semua jawaban membawa `Cache-Control: no-cache`. Browser selalu bertanya dulu, dan file yang sama dijawab 304 tanpa dikirim ulang.
- **Dampak:** Halaman, skrip, dan CSS selalu versi terbaru setelah dimuat ulang. Ada satu permintaan kecil per file setiap halaman dibuka. File yang sudah tersimpan sebelum perbaikan ini tetap dipakai sampai masanya habis atau data situs dihapus.
- **Verifikasi:** Test di `tests/test_web.py`, dan percobaan browser yang sama: file baru langsung dipakai. Terbukti di perangkat pemilik: menghapus cookies tidak cukup, tetapi skala harga langsung bisa digeser setelah `/static/chart-base.js` dibuka dan dimuat ulang.
- **Rollback:** `git revert 3b9019d`, lalu restart aplikasi. Struktur database tidak berubah.
- **Pelajaran:** Verifikasi deploy tampilan perlu mengecek file yang dipakai browser yang pernah membuka versi lama, bukan hanya file di server.
