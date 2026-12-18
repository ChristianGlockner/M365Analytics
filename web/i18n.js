const en = {
  'Admin-Portal': 'Admin portal',
  'Alle Microsoft-365-Portale in einer Oberfläche.': 'Every Microsoft 365 portal in one surface.',
  'Startseite': 'Home',
  'Portale': 'Portals',
  'Überblick': 'Overview',
  'Stammdaten': 'Basic info',
  'Zurück': 'Back',
  'Vorheriger': 'Previous',
  'Nächster': 'Next',
  'Zahlen': 'Figures',
  'Flächen gelesen': 'Areas read',
  'ohne Collector': 'No collector',
  'verweigert': 'Denied',
  'Prüfung': 'Assessment',
  'Policy Flow': 'Policy flow',
  'CIS Microsoft 365': 'CIS Microsoft 365',
  'Persönliche CA-Baseline': 'Personal CA baseline',
  'Archiv': 'Archive',
  'Änderungen': 'Changes',
  'Protokoll': 'Log',
  'Sprache': 'Language',
  'Hell': 'Light',
  'Dunkel': 'Dark',
  'Zentrale Einstellungen': 'Settings',
  'Zugang': 'Access',
  'Rechte der App': 'App permissions',
  'Alle Module': 'All modules',
  'Modul': 'Module',
  'Standards': 'Standards',
  'Farben und Logo': 'Colors and logo',
  'Prüfen': 'Scan',
  'Verbindung': 'Connection',
  'Suche': 'Search',
  'Spalten': 'Columns',
  'Alle einblenden': 'Show all',
  'Alle': 'All',
  'Filter': 'Filter',
  'Aufsteigend': 'Ascending',
  'Absteigend': 'Descending',
  'Alle Werte': 'All values',
  'Eingabe grenzt die Liste ein.': 'Type to narrow the list.',
  'Schließen': 'Close',
  'Speichern': 'Save',
  'Bewegung': 'Motion',
  'Grafik': 'Diagram',
  'Wer': 'Who',
  'Wo': 'Where',
  'Wann': 'When',
  'Dann': 'Then',
  'Keine Einträge.': 'Nothing to show.',
  'Angemeldet als Administrator': 'Signed in as administrator',
  'App anlegen': 'Create app',
  'Secret': 'Secret',
  'Zertifikat': 'Certificate',
  'Als Administrator anmelden': 'Sign in as administrator',
  'Noch kein Lauf.': 'No scan yet.',
  'Lokal, nur Lesen': 'Local, read only',
  'Collector fehlt': 'No collector',
  'gelesen': 'read',
  'noch nicht geprüft': 'not scanned',
  'Flächen gelesen': 'areas read',
  'ohne Collector': 'without a collector',
  'Ein Admin-Portal über die Portale von Microsoft 365.': 'One admin portal across the Microsoft 365 portals.',
}

let current = localStorage.getItem('m365.lang') === 'en' ? 'en' : 'de'
const listeners = new Set()

export function t(text) {
  if (current === 'en' && en[text]) return en[text]
  return text
}

export function getLang() {
  return current
}

export function setLang(lang) {
  current = lang === 'en' ? 'en' : 'de'
  localStorage.setItem('m365.lang', current)
  document.documentElement.lang = current
  for (const listener of listeners) listener()
}

export function onLang(listener) {
  listeners.add(listener)
}

document.documentElement.lang = current
