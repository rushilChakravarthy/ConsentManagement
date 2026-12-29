import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'

/** Opens the phone's own save-or-share sheet. The temporary copy is deleted afterwards. */
export async function saveFile(name: string, type: string, text: string) {
  if (Platform.OS === 'web') {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type }))
    a.href = url; a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return
  }
  const file = new File(Paths.cache, name)
  file.create({ overwrite: true })
  file.write(text)
  try { await Sharing.shareAsync(file.uri, { mimeType: type }) } finally { file.delete() }
}
