import AsyncStorage from '@react-native-async-storage/async-storage'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'

/** The sign-in token goes to the phone's encrypted storage. A browser has none, so it is for trials only. */
export const secure = Platform.OS === 'web'
  ? {
      get: async (k: string) => localStorage.getItem(k),
      set: async (k: string, v: string) => localStorage.setItem(k, v),
      remove: async (k: string) => localStorage.removeItem(k),
    }
  : { get: SecureStore.getItemAsync, set: SecureStore.setItemAsync, remove: SecureStore.deleteItemAsync }

export const saved = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try { return JSON.parse((await AsyncStorage.getItem(key)) ?? 'null') ?? fallback } catch { return fallback }
  },
  set: (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)),
  remove: (key: string) => AsyncStorage.removeItem(key),
}
