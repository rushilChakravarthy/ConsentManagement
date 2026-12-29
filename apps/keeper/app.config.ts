import type { ExpoConfig } from 'expo/config'

// The verified web address that opens this app, for example consent.example.org.
const linkHost = process.env.APP_LINK_HOST
// Only for demonstrations against a laptop on the same Wi-Fi, where the server has no https address.
const allowHttp = process.env.ALLOW_HTTP === '1'

const config: ExpoConfig = {
  name: 'Consent Keeper', slug: 'consent-keeper', scheme: 'consentkeeper', version: '1.0.0', orientation: 'default',
  icon: './assets/icon.png', userInterfaceStyle: 'automatic',
  ios: { bundleIdentifier: 'org.consentkeeper.app', supportsTablet: true, ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}) },
  android: {
    package: 'org.consentkeeper.app', allowBackup: false,
    blockedPermissions: ['SYSTEM_ALERT_WINDOW', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'VIBRATE'].map((p) => `android.permission.${p}`),
    adaptiveIcon: { foregroundImage: './assets/icon-foreground.png', backgroundColor: '#0B5D47' },
    ...(linkHost ? {
      intentFilters: [{
        action: 'VIEW', autoVerify: true, category: ['BROWSABLE', 'DEFAULT'],
        data: [{ scheme: 'https', host: linkHost, pathPrefix: '/r/' }, { scheme: 'https', host: linkHost, path: '/reset' }],
      }],
    } : {}),
  },
  web: { output: 'single', favicon: './assets/icon.png' },
  plugins: [
    'expo-router', 'expo-secure-store', 'expo-localization', 'expo-sharing',
    ['expo-splash-screen', { backgroundColor: '#0B5D47', image: './assets/icon-foreground.png', imageWidth: 180 }],
    ['expo-build-properties', { android: { usesCleartextTraffic: allowHttp } }],
  ],
}
export default config
