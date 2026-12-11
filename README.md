# M365 Analytics

Auswertung mehrerer Microsoft-365-Tenants gegen versionierte Vorgaben. Der erste Vorgabesatz ist die Conditional-Access-Baseline: dieselben JSON-Dateien wie in `Conditional-Access-Baseline` und lokal unter `CA_Policies`. Weitere Workloads hängen am selben Lauf, sind im Katalog aber noch ohne Collector.

Jeder Kundentenant bekommt eine eigene App-Registrierung. Die Webapp liest ausschließlich mit Client Credentials. Schreibrechte sind im Katalog nicht vorgesehen.

## App-Registrierung

`scripts/New-AnalyticsApp.ps1` legt die App `M365-Analytics` an (`AzureADMyOrg`) und weist zu:

- die Application Permissions aus [`catalog/permissions.json`](catalog/permissions.json), nur Status `Verfuegbar`
- `Exchange.ManageAsApp` an Office 365 Exchange Online
- die Verzeichnisrolle Global Reader

Das ist dasselbe Muster wie `New-MigrationApp` im Tenant-Migration-Tool, begrenzt auf Lesen. Danach Tenant-Id, Client-Id und Secret in der Oberfläche unter dem Mandanten speichern.

Geplante Flächen (Power Platform) stehen im Katalog, bekommen aber noch keine Rolle, damit der Bootstrap nicht an einer unbekannten Permission scheitert.

## Baseline

Die mitgelieferten Dateien liegen in [`baselines/conditional-access`](baselines/conditional-access). Ein Lauf vergleicht jede Regel über den Anzeigenamen (`CA000-…`) mit den Policies im Tenant.

- Platzhaltergruppen wie `Break-glass` und `Service-Accounts` müssen im Tenant existieren, sonst ist der Befund ein Fehler und kein bestandener Check.
- Abweichungen an State, Conditions, Grant- und Session-Controls sind Fehlbefunde.
- Policies, die in keiner Datei stehen, werden als Hinweis gelistet.

Eigene oder neuere Dateien, ohne die Kopie im Repo anzufassen:

```powershell
$env:BASELINE_DIR = 'C:\Users\c.glockner\Documents\CA_Policies'
npm start
```

Es werden alle JSON-Dateien gelesen, die `displayName` und `rules` haben, auch verschachtelt wie `Config/ConditionalAccess`.

## Start

```bash
npm test
npm start
```

Die Oberfläche liegt auf `http://127.0.0.1:4173`. Beim ersten Start gibt es den Mandanten `Beispieltenant` mit einer Fixture-Verbindung: CA000 steht auf Report-only, CA002 fehlt, `Service-Accounts` ist nicht angelegt. Damit ist der Vergleich sichtbar, ohne einen echten Tenant.

Daten und Secrets liegen unter `data/` und werden nicht eingecheckt.

## Was ein Lauf heute liest

Über Graph, mit der App-Registrierung: Organisation, Conditional-Access-Policies, Gruppen (nur zur Namensauflösung), App-Rollen und Verzeichnisrollen dieser App. Jede andere Fläche aus [`catalog/workloads.json`](catalog/workloads.json) erscheint als `noch kein Collector` und zählt nicht als bestanden.

Ein 403 auf einer Fläche wird als `verweigert` gespeichert. Der Rest des Laufs geht weiter.
