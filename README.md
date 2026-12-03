# Feldweg

Entspanntes Ackerbau-Spiel in Pixel-Art als PWA (reines HTML/CSS/JS, kein Build-Schritt).
Fahrer arbeiten Felder Bahn für Bahn ab: Grubbern, Säen, Düngen, Ernten, Stroh pressen.

- Lokal starten: `python3 -m http.server` im Ordner, dann http://localhost:8000
- Nach Änderungen `VERSION` in `sw.js` erhöhen, damit installierte Apps aktualisieren.
- Schrift: Pixelify Sans (SIL Open Font License, siehe `fonts/OFL-LICENSE.txt`).

## Dateien
- `js/data.js` – Karte, Früchte, Maschinen, Preise
- `js/art.js` – Pixel-Art (Landschaft, Feldoberflächen, Fahrzeuge)
- `js/sim.js` – Simulation (Aufträge, Fahrer, Fahrzeuge, Wachstum, Wetter, Offline)
- `js/render.js` – Darstellung (Kamera, Tag/Nacht, Regen)
- `js/ui.js` – Oberfläche
- `js/main.js` – Start, Spielschleife, Touch-Steuerung
