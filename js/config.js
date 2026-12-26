// App configuration.
// Projekt-URL und Publishable-Key sind für öffentliche Apps gedacht und dürfen hier stehen.
// Die Daten schützen Login, Row Level Security und die Verschlüsselung im Browser.
// NIE hier eintragen: geheime Keys (sb_secret_…, service_role) oder Passwörter. Dieses Repo ist öffentlich.
window.APP_CONFIG = {
  appName: 'Familienfinanzen',
  version: '0.42.1',
  // Adresse des Family Dashboards für den Knopf oben links. Leer = Knopf ausgeblendet.
  dashboardUrl: 'https://family-dashboard-pi-five.vercel.app/',
  supabaseUrl: 'https://lerxaffdxthrwhamszfd.supabase.co',
  supabaseKey: 'sb_publishable_yDqMDfzVz_MO6cgPIAj4vA_T4bS1Xp-',
  currency: 'EUR',
  locale: 'de-DE'
};
