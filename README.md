SUMOBALL ONLINE SERVER v6 — KURULUM

Bu paket, SumoBall Big Update istemcisi için çevrimiçi oda ve rekabetçi eşleştirme sunucusudur.

YENİLİKLER
- Yedi arena arasından her yeni özel oda ve rekabetçi oda için sunucu tarafında eşit olasılıklı seçim yapılır. Oda haritası maç başında tüm oyunculara aynı config içinde gönderilir.
- 1v1 rekabetçi eşleştirme iki gerçek oyuncu; 2v2 ve Herkes Tek dört gerçek oyuncu bekler.
- FFA oyuncularına ayrı takım kimlikleri verilir.
- Normal 2v2'de en az iki gerçek oyuncu ile maç başlatılabilir; boş koltukları botlar doldurur.
- 12 karakter ve seçilen yetenek, oda mesajlarında taşınır.
- Aynı odadaki oyuncular tekrar maça hazır olduğunda oda yeni maça döner.
- Kulüpler şifreli veya herkese açık oluşturulabilir. Şifreler scrypt ile tuzlanmış hash olarak saklanır; liste API'si asla şifre/hash döndürmez.
- Kulübe katılırken şifre doğrulanır. Kulübü yalnızca lideri silebilir (DELETE /api/clubs/:id).
- Kulüp listeleme, kulüp oluşturma, kapasite kontrolü ve katılma API'leri bulunur.
- GET /health sağlık kontrolü sunar.

RENDER'A DAĞITIM
1. ZIP içeriğini GitHub deposunun köküne çıkarıp yükleyin.
2. Render'da New > Blueprint ile depoyu bağlayın veya Web Service oluşturun.
3. Runtime: Node; Build Command: npm install; Start Command: npm start; Node sürümü: 20 veya üstü.
4. Dağıtım tamamlanınca https://SERVIS-ADIN.onrender.com/health adresini açın. ok:true ve version:6.0.0 görmelisiniz.
5. Oyundaki sunucu adresine wss://SERVIS-ADIN.onrender.com yazın.
6. Kulüp verilerinin kalıcı olması için Render kalıcı disk ve DATA_DIR ayarlayın.

TEKNİK NOT
Bu paket kaynak kodudur; Render/GitHub hesabına yüklenmiş veya dağıtılmış değildir. Gerçek WebSocket çok oyunculu uçtan uca testi bu ortamda yapılmamıştır. Oyun fiziği oda kurucusunun istemcisinde çalışır; bu tam otoriter veya hileye dayanıklı sunucu mimarisi değildir.
