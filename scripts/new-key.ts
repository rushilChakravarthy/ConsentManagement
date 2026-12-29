import { exportJWK, generateKeyPair } from 'jose'
console.log(JSON.stringify(await exportJWK((await generateKeyPair('EdDSA', { extractable: true })).privateKey)))
