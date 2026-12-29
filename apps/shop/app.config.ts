import type { ExpoConfig } from 'expo/config'

const linkHost = process.env.APP_LINK_HOST // the verified web address of the shop's server
const allowHttp = process.env.ALLOW_HTTP === '1' // only for demonstrations on local Wi-Fi

const config: ExpoConfig = {
  name: 'Corner Shop', slug: 'corner-shop', scheme: 'consentshop', version: '1.0.0', orientation: 'default', icon: './assets/icon.png', userInterfaceStyle: 'light',
  ios: { bundleIdentifier: 'org.consentkeeper.shop', ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}) },
  android: {
    package: 'org.consentkeeper.shop', allowBackup: false,
    blockedPermissions: ['SYSTEM_ALERT_WINDOW', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'VIBRATE'].map((p) => `android.permission.${p}`), adaptiveIcon: { foregroundImage: './assets/icon-foreground.png', backgroundColor: '#7A1F4B' },
    ...(linkHost ? { intentFilters: [{ action: 'VIEW', autoVerify: true, category: ['BROWSABLE', 'DEFAULT'], data: [{ scheme: 'https', host: linkHost, path: '/return' }] }] } : {}),
  },
  web: { output: 'single', favicon: './assets/icon.png' },
  plugins: ['expo-router', ['expo-splash-screen', { backgroundColor: '#7A1F4B', image: './assets/icon-foreground.png', imageWidth: 180 }], ['expo-build-properties', { android: { usesCleartextTraffic: allowHttp } }]],
}
export default config
