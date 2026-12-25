SUMOBALL ONLINE SERVER v6 — KURULUM

Bu paket, SumoBall Admin Big Update v23 istemcisinin çevrimiçi oda, rekabetçi eşleştirme ve kulüp sunucusudur.

YENİLİKLER
- Her yeni özel oda ve rekabetçi oda için yedi SumoBall arenasından biri sunucu tarafında eşit olasılıkla seçilir.
- Oda haritası maç yapılandırmasıyla bütün oyunculara aynı şekilde bildirilir; istemcilerin farklı haritalar seçmesi önlenir.
- 1v1 rekabetçi eşleştirme iki gerçek oyuncu bekler.
- 2v2 ve Herkes Tek rekabetçi eşleştirmeleri dört gerçek oyuncu bekler.
- Herkes Tek modunda dört oyuncunun her birine ayrı takım kimliği verilir.
- Normal 2v2 odası, boş koltukları botlarla doldurarak iki gerçek oyuncuyla başlayabilir.
- 12 karakter ve seçilmiş yetenek, oda/karakter seçim mesajlarında taşınır.
- Aynı odadaki oyuncular tekrar maça hazır olduğunda yeniden aynı odaya dönebilir.
- Kulüp listeleme, kulüp oluşturma, üye kapasitesi kontrolü ve katılma API'leri bulunur.
- Kulüpler isteğe bağlı parola ile korunabilir. Parolalar rastgele salt ile scrypt kullanılarak saklanır; listeleme API'si parola özeti ve salt döndürmez.
- DELETE /api/clubs/:id üzerinden kulübü yalnızca liderin adıyla eşleşen silme isteği kabul edilir.
- GET /health sağlık kontrolü sunar; sürüm 6.0.0 döndürür.

RENDER'A DAĞITIM
1. ZIP içeriğini GitHub deposunun köküne çıkarıp yükleyin.
2. Render'da New > Blueprint ile depoyu bağlayın veya Web Service oluşturun.
3. Runtime: Node; Build Command: npm install; Start Command: npm start; Node sürümü: 20 veya üstü.
4. Health Check Path: /health
5. Dağıtım tamamlanınca https://SERVIS-ADIN.onrender.com/health adresini açın. ok:true ve version:6.0.0 görmelisiniz.
6. Oyundaki çevrimiçi sunucu adresinde wss://SERVIS-ADIN.onrender.com kullanın.
7. Kulüp verilerinin kalıcı olması için Render kalıcı disk ve DATA_DIR ayarlayın.

TEKNİK NOTLAR
Bu paket kaynak kodudur; Render/GitHub hesabına yüklenmiş veya dağıtılmış değildir. Gerçek WebSocket çok oyunculu uçtan uca testi yapılmamıştır. Oyun fiziği oda kurucusunun istemcisinde çalışır; bu, hileye dayanıklı otoriter sunucu mimarisi değildir.
