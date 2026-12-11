# M365 Analytics

Prüfung eines Microsoft-365-Tenants gegen Vorgaben. Ein Lauf hält die gelesenen Daten gegen CIS Microsoft 365 Foundations und gegen die persönliche Conditional-Access-Baseline.

Die Oberfläche folgt dem Aufbau des M365 Tools: helle Seitenleiste, Kopfzeile, Verbindungsleiste. CIS-Abschnitte ohne Collector erscheinen als nicht abgefragt und zählen nicht als bestanden. Die persönliche Baseline ist dieselbe JSON wie `Conditional-Access-Baseline` und der lokale Ordner `CA_Policies`.

Der Tenant-Zugriff läuft über eine App-Registrierung pro Tenant. `scripts/New-AnalyticsApp.ps1` legt sie an und weist die Leserechte zu, nach dem Muster von `New-MigrationApp`. Schreibrechte sind nicht im Katalog.

## Start

```bash
npm test
npm start
```

Die Oberfläche hört nur auf `http://127.0.0.1:4173`.

Eigene Baseline, ohne die Kopie im Repo zu ändern:

```powershell
$env:BASELINE_DIR = 'C:\Users\c.glockner\Documents\CA_Policies'
npm start
```

## Workloads

Auswertbar ist Conditional Access. Gruppen, App Registration, Exchange, Teams, SharePoint, Intune, Purview und Power Platform stehen in der Navigation und im Rechtekatalog. Was noch keinen Collector hat, ist als geplant markiert und bekommt beim Anlegen der App keine Rolle.

Der Beispieltenant zeigt den Vergleich ohne echten Tenant: CA000 steht auf Report-only, CA002 fehlt, die Gruppe `Service-Accounts` ist nicht angelegt.
