# Videochat — Federico Santorsola

Progetto 29 in italiano. Il server Socket.IO incluso è avviato sul computer, al posto del vecchio indirizzo Heroku. La chiamata usa WebRTC nativo e mantiene il percorso copia ID / chiama / rispondi / termina.

Aprire http://localhost:3029 in due schede. Attivare i dispositivi, copiare l’ID di una scheda nell’altra e premere Chiama, poi Rispondi. Sono necessari videocamera e microfono disponibili e il consenso nel browser. È possibile disattivare audio e video. Il sito non registra le chiamate.

Questa anteprima ascolta solo su 127.0.0.1 e non usa server STUN/TURN esterni: serve per due schede dello stesso computer. Non è configurata per chiamate pubbliche su Internet. Nessun permesso ai dispositivi è chiesto automaticamente all’apertura.

Avvio dalla cartella principale: `npm install`, `npm run build`, `npm start`. Test della segnalazione con connessioni locali isolate: `npm test`. Non costituiscono una prova effettiva di videocamera/audio.
