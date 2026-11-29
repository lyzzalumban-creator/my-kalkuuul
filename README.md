# Kalkuuul

Kalkulator dengan dua mode, tanpa build step (HTML/CSS/JS biasa):

- **Kalkulator** — gaya Google Calculator (`AC`, `( )`, `%`, `÷ × − +`, hapus, `=`), pratinjau hasil langsung, riwayat.
- **Konverter mata uang** — buka lewat tombol `^ Konverter` di bawah layar hasil (atau geser layar ke atas). 5 mata uang awal AUD/SGD/MYR/IDR/USD, ketuk kolom untuk memilih mata uang aktif, ketuk kode mata uang untuk menggantinya, tombol bank untuk menambah/menghapus (2–8 mata uang).
- **Riwayat** — terpisah untuk kalkulator dan konversi, tersimpan di `localStorage`; ketuk item untuk memakainya lagi.
- Kurs dari [fawazahmed0/exchange-api](https://github.com/fawazahmed0/exchange-api) (CDN jsDelivr, cadangan Cloudflare Pages), disimpan untuk dipakai offline.

Jalankan: buka `index.html`, atau `python3 -m http.server` lalu buka `http://localhost:8000` (mode PWA/offline butuh http).

## Lisensi

Kode: [MIT](LICENSE). Font Plus Jakarta Sans memakai lisensi OFL (lihat `fonts/OFL-LICENSE.txt`).
