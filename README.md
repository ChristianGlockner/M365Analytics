# M365 Analytics

Admin-Portal über die Portale von Microsoft 365. Eine Oberfläche für Microsoft 365 Admin Center, Entra, Exchange, SharePoint, Teams, Intune, Purview, Defender, Power Platform und die Microsoft 365 Apps. Azure ist die nächste Fläche.

Prüfen liest die Konfiguration des Tenants über eine App-Registrierung. Benutzer, Gruppen, Lizenzen, Domänen, Geräte, Conditional Access, SharePoint-Sites, Teams, Intune, Sensitivity Labels und Secure Score werden abgefragt. Flächen ohne Collector bleiben im Portal sichtbar und zählen nicht als bestanden. Postfach-, Datei- und Chat-Inhalte werden nicht gelesen.

Die Oberfläche übernimmt die Vorlage aus Blueprint-Websites: volle Breite und Höhe, Tabellen mit Suche, Filter und Spaltenbreite, Policy-Flow, Pulldown und Dialoge. Ein Klick auf eine Zeile klappt die Karte des Datensatzes von rechts auf. Beim Benutzer stehen Stammdaten, Kontakt, Lizenzen samt Gruppenzuweisung und Diensten, Gruppen, Geräte, Anmeldemethoden und die Rollen aus Entra, Azure, Exchange Online, Purview und Intune. Was eine Fläche nicht lesen kann, steht unter „Nicht gelesen“. Namen in der Karte sind Links: vom Benutzer zur Gruppe, Lizenz, zum Gerät und zur Rolle, und zurück. Power Platform liest Umgebungen, Apps, Flows und Datenrichtlinien, sobald die App als Management-App registriert ist. Microsoft 365 Admin Center und Entra bleiben getrennte Portale. Rechts oben sind Sprache (DE/EN), Hell/Dunkel sowie Farben, Logo, Standards und Zugang. Der Zugang ist eine App mit Secret oder Zertifikat, oder eine Anmeldung als Global Admin im Browser per Autorisierungscode. Ein Gerätecode wird nicht verwendet. Der Global Admin kann die App dabei mit einem Secret anlegen. Das Secret wird einmal angezeigt und danach mit AES-256-GCM gespeichert, ebenso Zertifikate, Token, Mandantennamen, Befunde, Einstellungen und die abgerufenen Läufe. Jeder Lauf liegt zusätzlich im Archiv. Das Protokoll hält Vorgänge fest, die Seite Änderungen vergleicht den Lauf mit dem vorherigen. Unter Zugang steht, welches Recht wofür verwendet wird und welche Verzeichnisrolle die App braucht.

Die persönliche Conditional-Access-Baseline ist eine Prüfung unter Entra und liest dieselbe JSON wie `Conditional-Access-Baseline` und `CA_Policies`.

## Start

```bash
npm test
npm start
```

Die Oberfläche hört nur auf `http://127.0.0.1:4173`.

```powershell
$env:BASELINE_DIR = 'C:\Users\c.glockner\Documents\CA_Policies'
npm start
```

Der Beispieltenant füllt die lesbaren Flächen mit Beispieldaten. Exchange-Mailflow, Power Platform und Azure bleiben ohne Collector.
