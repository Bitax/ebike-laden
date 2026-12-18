# E-Bike Laden für Home Assistant

[![Tests](https://github.com/Bitax/ebike-laden/actions/workflows/tests.yml/badge.svg)](https://github.com/Bitax/ebike-laden/actions/workflows/tests.yml) [![Prüfung](https://github.com/Bitax/ebike-laden/actions/workflows/validate.yml/badge.svg)](https://github.com/Bitax/ebike-laden/actions/workflows/validate.yml) [![Version](https://img.shields.io/github/v/release/Bitax/ebike-laden)](https://github.com/Bitax/ebike-laden/releases)

Lädt E-Bike-Akkus über eine messende Steckdose genau bis zu dem Stand, den du willst, zum Beispiel 80 %. Du trägst den aktuellen Akkustand ein, wählst das Ziel und startest. Den Rest macht Home Assistant.

| Laden | Ladekurve | Bilder und Farben |
|---|---|---|
| ![Laden](docs/laden.png) | ![Ladekurve](docs/ladekurve.png) | ![Bilder](docs/bilder.png) |

![Karte im Dashboard](docs/karte.png)

## Was es kann

- **Ladeziel:** 80 %, 90 %, 100 % oder ein eigener Wert, auch während des Ladens änderbar
- **Mehrere Akkus und Steckdosen:** jeder Akku mit eigenem Namen, Bild und eigener Farbe, mehrere laden gleichzeitig
- **Eigenes Fahrradbild:** ein Foto oder PNG von deinem Rad, auf dem sich der Akku beim Laden füllt (Einstellungen → Erweiterte Anzeige)
- **Akku-Position:** bei den Zeichnungen Unterrohr, im Rahmen, Gepäckträger, Sitzrohr oder Doppelakku
- **Restzeit, die dazulernt:** aus den letzten fünf Ladungen jedes Akkus
- **Ladekurve:** Leistung und Akkustand mit Vorhersage (Einstellungen → Erweiterte Anzeige)
- **Verlauf und Statistik:** kWh, Kosten, Dauer, volle Zyklen
- **Dashboard-Karte:** groß zum Bedienen oder klein zum Ansehen
- **Nachricht aufs Handy**, wenn der Akku fertig ist oder etwas nicht stimmt

## Installation

Du brauchst Home Assistant 2024.11 oder neuer, HACS und eine schaltbare Steckdose, die in Home Assistant die Leistung in Watt anzeigt. Ein kWh-Zähler macht die Messung genauer, ist aber nicht nötig.

1. **HACS** öffnen, oben rechts auf **⋮** und dann **Benutzerdefinierte Repositories**.
2. Bei Repository `https://github.com/Bitax/ebike-laden` eintragen, als Typ **Integration** wählen und hinzufügen.
3. In HACS nach **E-Bike Laden** suchen und **Herunterladen**.
4. Home Assistant neu starten (Einstellungen → System → oben rechts).
5. **Einstellungen → Geräte & Dienste → Integration hinzufügen → E-Bike Laden**.
6. Die Seite einmal neu laden. Links steht jetzt **E-Bike Laden**.

### Updates

Neue Versionen zeigt HACS von selbst an. Was sich geändert hat, steht in den [Änderungen](CHANGELOG.md). Nach einem Update Home Assistant neu starten. Akkus, Steckdosen, Verlauf, Einstellungen und Bilder bleiben dabei erhalten.

### Einrichten

1. Akku anlegen: Name, Kapazität in Wh (steht auf dem Akku), Bild und Farbe.
2. In den Einstellungen die Steckdose hinzufügen und Schalter, Watt-Sensor und kWh-Zähler auswählen.
3. Strompreis, Höchstzeit und das Handy für die Nachricht einstellen.

### Eigenes Fahrradbild

1. **Einstellungen → Erweiterte Anzeige** einschalten. Darunter muss **Eigene Fahrradbilder** an sein.
2. Den Akku bearbeiten und unter „Fahrradbild“ auf **Eigenes Bild** tippen.
3. Ein Bild wählen. Am besten ist ein PNG ohne Hintergrund. Am iPhone geht das so: Foto in der Fotos-App öffnen, lange auf das Rad drücken und „Kopieren“ oder „Teilen“ wählen. Bei einem JPG mit weißem Hintergrund schaltest du **Weißen Hintergrund ausblenden** ein.
4. Die vier Punkte auf die Ecken vom Akku ziehen, Größe und Deckkraft einstellen, **Übernehmen** und den Akku speichern.

Das Bild wird verkleinert und nur in deinem Home Assistant gespeichert (im Ordner `.storage/ebike_laden_bilder`, also auch in jeder Sicherung). Ist die Erweiterte Anzeige aus, zeigt die App wieder die Zeichnung.

![Akku-Positionen](docs/akku-position.png)

### Karte ins Dashboard

Dashboard bearbeiten → **Karte hinzufügen** → nach **E-Bike Laden** suchen. Im Editor stellst du Größe, Aussehen und bei Bedarf einen festen Akku ein. Oder als YAML:

```yaml
type: custom:ebike-laden-card
groesse: gross   # oder klein
stil: glas       # oder auto
akku: Hauptakku  # optional
```

## So rechnet es

Strom aus der Steckdose = (Ziel − Akkustand) ÷ 100 × Kapazität ÷ Wirkungsgrad

Der Wirkungsgrad startet bei 88 %. Genauer wird er, wenn du nach dem Laden unter „Letzte Ladung“ einträgst, was das Bike wirklich anzeigt, oder wenn du einmal ganz voll lädst. Bei 100 % schaltet die App erst ab, wenn das Ladegerät selbst fertig ist.

## Wann die Steckdose ausgeht

| Grund | Was passiert |
|---|---|
| Ladeziel erreicht oder Akku voll | aus, Nachricht |
| 5 Minuten kein Ladestrom | aus, Nachricht |
| Höchstzeit erreicht | aus, Nachricht |
| Steckdose 10 Minuten nicht erreichbar | Nachricht, aus sobald sie wieder da ist |
| Steckdose schaltet nicht | wird wiederholt, nach 3 Minuten Nachricht |
| Home Assistant startet neu | die Ladung läuft danach weiter |
| Integration deaktiviert oder gelöscht | aus |

**Wichtig:** Solange Home Assistant oder die Steckdose ausfällt, kann niemand abschalten. Der Akku lädt dann bis voll, dort stoppt das Ladegerät selbst. Nutze nur das Originalladegerät und beachte die Hinweise des Herstellers.

Alle Daten bleiben in deinem Home Assistant.
