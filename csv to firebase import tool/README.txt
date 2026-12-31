How to use:

1. export data lalu simpan sebagai "data_lama.csv".
	1.1. pastikan kolom-kolom serta urutannya sesuai (lihat "contoh_data_lama.csv)
	1.2. untuk part dengan lokasi lebih dari satu, pisahkan jadi baris berbeda untuk tiap lokasi
		(lihat baris 1-3 pada "contoh_data_lama.csv")
2. Buka https://console.firebase.google.com/project/component-inventory-v2/firestore/databases/-default-/security/rules
	2.1. Ubah Rules Firestore Sementara untuk Import :
		uncomment baris 5-7 pada rules:
		  
    match /{document=**} {
      allow read, write: if true;
    }
		

3. jalankan (double-click) "start_import.bat", tunggu selesai
4. kembalikan Rules Firestore seperti semula