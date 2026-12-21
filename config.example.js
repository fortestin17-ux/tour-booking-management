// Copy to config.js (git-ignored). Every value is optional; features that need
// a missing value are simply unavailable.
window.APP_CONFIG = {
  // Google sign-in / Drive / Sheets / Calendar integrations
  googleClientId: '',          // OAuth client id (Web)
  driveFolderId: '',           // Drive folder used for attachments
  driveApiKey: '',             // browser API key restricted to your domain
  driverSheetId: '',           // Google Sheet with the driver list
  driverDbFileId: '',          // Drive file holding the driver database
  taxiTourDbFileId: '',        // Drive file holding the taxi-tour database
  // Calendar name -> Google Calendar id
  calendars: {
    // 'Airport': 'xxxx@group.calendar.google.com',
  },
  // Firebase web config, only if you use the optional rate-table sync
  firebase: {
    // apiKey: '', authDomain: '', projectId: '', appId: '',
  },
};
