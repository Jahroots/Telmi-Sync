import * as fs from 'fs'
import crypto from 'node:crypto'

// Audiobookshelf API keys, only ever read in the main process, never written in clear.
//  - 'keychain'  : encrypted by the OS keychain (Electron safeStorage) when a real one is available.
//  - 'passphrase': otherwise (no keychain, or the weak Linux basic_text backend), encrypted with a key derived
//                  from a user passphrase (scrypt + AES-256-GCM). The passphrase is never stored: it is asked
//                  once per session, at the first use. The derived key only lives in memory.
// If the mode changes (e.g. a keychain appears) the saved keys cannot be read any more: they are asked again.
const
  FILE_VERSION = 2,
  KDF = {N: 32768, r: 8, p: 1},
  MIN_PASSPHRASE_LENGTH = 8,
  b64 = (buffer) => buffer.toString('base64'),

  deriveKey = (passphrase, salt, kdf) => crypto.scryptSync(
    passphrase.normalize('NFKC'),
    salt,
    32,
    {N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * kdf.N * kdf.r}
  ),

  // aad binds an entry to its origin: entries cannot be swapped between servers
  seal = (key, plainText, aad) => {
    const
      iv = crypto.randomBytes(12),
      cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(aad))
    const data = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
    return {iv: b64(iv), tag: b64(cipher.getAuthTag()), data: b64(data)}
  },
  open = (key, entry, aad) => {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(entry.iv, 'base64'))
    decipher.setAAD(Buffer.from(aad))
    decipher.setAuthTag(Buffer.from(entry.tag, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(entry.data, 'base64')), decipher.final()]).toString('utf8')
  },

  createAbsVault = (safeStorage, vaultPath, platform) => {
    const
      memory = {},
      originOf = (baseUrl) => new URL(baseUrl).origin,
      mode = () => {
        if (!safeStorage.isEncryptionAvailable()) {
          return 'passphrase'
        }
        return platform === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()) ? 'passphrase' : 'keychain'
      },
      read = () => {
        try {
          const file = JSON.parse(fs.readFileSync(vaultPath(), 'utf8'))
          if (file.version === FILE_VERSION && file.mode === mode()) {
            return file
          }
        } catch (ignored) {
          // missing or corrupted file: start empty
        }
        return {version: FILE_VERSION, mode: mode(), entries: {}}
      },
      write = (file) => {
        fs.writeFileSync(vaultPath(), JSON.stringify(file), {mode: 0o600})
        fs.chmodSync(vaultPath(), 0o600)
      }

    let derivedKey = null // passphrase mode: set once unlocked, memory only

    return {
      mode,
      isUnlocked: () => mode() === 'keychain' || derivedKey !== null,
      isInitialized: () => mode() === 'keychain' || read().kdf !== undefined,

      // creates the vault the first time (sets the passphrase), checks the passphrase afterwards
      unlock: (passphrase) => {
        if (mode() === 'keychain') {
          return
        }
        const file = read()
        if (file.kdf === undefined) {
          if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
            throw new Error('abs-passphrase-short')
          }
          const
            kdf = {...KDF, salt: b64(crypto.randomBytes(16))},
            key = deriveKey(passphrase, Buffer.from(kdf.salt, 'base64'), kdf)
          write({...file, kdf, check: seal(key, 'abs-vault', 'check')})
          derivedKey = key
          return
        }
        const key = deriveKey(passphrase || '', Buffer.from(file.kdf.salt, 'base64'), file.kdf)
        try {
          open(key, file.check, 'check')
        } catch (ignored) {
          throw new Error('abs-passphrase-wrong')
        }
        derivedKey = key
      },

      // locked and nothing known => 'abs-vault-locked' (unlock first)
      save: (baseUrl, token) => {
        const origin = originOf(baseUrl), file = read()
        if (mode() === 'keychain') {
          file.entries[origin] = b64(safeStorage.encryptString(token))
        } else {
          if (derivedKey === null) {
            throw new Error('abs-vault-locked')
          }
          file.entries[origin] = seal(derivedKey, token, origin)
        }
        write(file)
        memory[origin] = token
      },

      // true when a key is saved for this server (no unlock needed)
      has: (baseUrl) => {
        try {
          return read().entries[originOf(baseUrl)] !== undefined
        } catch (ignored) {
          return false // not a valid URL
        }
      },

      get: (baseUrl) => {
        const origin = originOf(baseUrl)
        if (memory[origin] !== undefined) {
          return memory[origin]
        }
        const entry = read().entries[origin]
        if (entry === undefined) {
          return null
        }
        if (mode() === 'passphrase' && derivedKey === null) {
          throw new Error('abs-vault-locked')
        }
        try {
          return (memory[origin] = mode() === 'keychain' ?
            safeStorage.decryptString(Buffer.from(entry, 'base64')) :
            open(derivedKey, entry, origin))
        } catch (ignored) {
          return null // keychain changed or entry corrupted: ask for the key again
        }
      },

      forget: (baseUrl) => {
        const origin = originOf(baseUrl), file = read()
        delete memory[origin]
        if (file.entries[origin] !== undefined) {
          delete file.entries[origin]
          write(file)
        }
      },

      // forgotten passphrase: the saved keys are unrecoverable, start over
      reset: () => {
        Object.keys(memory).forEach((origin) => delete memory[origin])
        derivedKey = null
        fs.rmSync(vaultPath(), {force: true})
      }
    }
  }

export {createAbsVault, MIN_PASSPHRASE_LENGTH}
