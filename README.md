# M365 Analytics

Admin-Portal über die Portale von Microsoft 365. Eine Oberfläche für Microsoft 365 Admin Center, Entra, Exchange, SharePoint, Teams, Intune, Purview, Defender, Power Platform und die Microsoft 365 Apps. Azure ist die nächste Fläche.

Prüfen liest die Konfiguration des Tenants über eine App-Registrierung. Benutzer, Gruppen, Lizenzen, Domänen, Geräte, Conditional Access, SharePoint-Sites, Teams, Intune, Sensitivity Labels und Secure Score werden abgefragt. Flächen ohne Collector bleiben im Portal sichtbar und zählen nicht als bestanden. Postfach-, Datei- und Chat-Inhalte werden nicht gelesen.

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
