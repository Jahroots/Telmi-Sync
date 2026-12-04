// Run: node public/MainEvents/Helpers/AbsVault.check.js  (fake safeStorage, temp dir; no Electron needed)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createAbsVault} from './AbsVault.js'

const
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-vault-')),
  fake = (available, backend = 'gnome_libsecret') => ({
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (s) => Buffer.from('ENC:' + [...s].reverse().join('')),
    decryptString: (b) => [...b.toString().slice(4)].reverse().join('')
  }),
  secret = 'eyJhbGciOi.SECRET-API-KEY',
  passphrase = 'correct horse battery',
  a = 'https://abs.example.com/', b = 'https://other.example.org',
  errorOf = (fn) => {
    try {
      fn()
    } catch (e) {
      return e.message
    }
    return null
  },
  fresh = (file, safeStorage, platform = 'linux') => createAbsVault(safeStorage, () => file, platform)

// ---- keychain mode: encrypted on disk, usable without any prompt, survives restart, per origin, 0600
const kFile = path.join(dir, 'keychain.json')
let vault = fresh(kFile, fake(true))
assert.equal(vault.mode(), 'keychain')
assert.ok(vault.isUnlocked() && vault.isInitialized())
assert.equal(vault.get(a), null)
vault.save(a, secret)
assert.equal(vault.get(a), secret)
assert.equal(vault.get('https://abs.example.com/some/path'), secret, 'keyed by origin')
assert.equal(vault.get(b), null)
assert.ok(!fs.readFileSync(kFile, 'utf8').includes(secret), 'secret must not be in clear on disk')
assert.equal(fresh(kFile, fake(true)).get(a), secret, 'survives restart')
if (process.platform !== 'win32') {
  assert.equal(fs.statSync(kFile).mode & 0o777, 0o600)
}
assert.equal(fresh(kFile, fake(true), 'darwin').mode(), 'keychain')

// ---- mode selection: no keychain, or the weak Linux backend => passphrase
assert.equal(fresh(path.join(dir, 'x.json'), fake(false)).mode(), 'passphrase')
assert.equal(fresh(path.join(dir, 'x.json'), fake(true, 'basic_text')).mode(), 'passphrase')
assert.equal(fresh(path.join(dir, 'x.json'), fake(true, 'basic_text'), 'darwin').mode(), 'keychain', 'backend only matters on linux')

// ---- passphrase mode
const pFile = path.join(dir, 'passphrase.json')
const mk = () => fresh(pFile, fake(false))
vault = mk()
assert.ok(!vault.isUnlocked() && !vault.isInitialized())
assert.equal(errorOf(() => vault.save(a, secret)), 'abs-vault-locked', 'cannot save while locked')
assert.equal(errorOf(() => vault.unlock('short')), 'abs-passphrase-short')
assert.ok(!fs.existsSync(pFile), 'a rejected passphrase creates nothing')

vault.unlock(passphrase) // first time: sets the passphrase
assert.ok(vault.isUnlocked() && vault.isInitialized())
vault.save(a, secret)
vault.save(b, 'other-key')
assert.equal(vault.get(a), secret)
const onDisk = fs.readFileSync(pFile, 'utf8')
assert.ok(!onDisk.includes(secret) && !onDisk.includes('other-key'), 'no secret in clear on disk')
assert.ok(!onDisk.includes(passphrase), 'passphrase is never stored')
if (process.platform !== 'win32') {
  assert.equal(fs.statSync(pFile).mode & 0o777, 0o600)
}

// restart: locked, but we know a key is saved; wrong passphrase refused; right one unlocks
vault = mk()
assert.ok(!vault.isUnlocked() && vault.isInitialized())
assert.equal(vault.has(a), true, 'has() needs no unlock')
assert.equal(vault.has('https://nobody.example.net'), false)
assert.equal(vault.has('not a url'), false)
assert.equal(vault.get('https://nobody.example.net'), null, 'unknown server is simply missing, even locked')
assert.equal(errorOf(() => vault.get(a)), 'abs-vault-locked')
assert.equal(errorOf(() => vault.unlock('wrong passphrase')), 'abs-passphrase-wrong')
assert.ok(!vault.isUnlocked(), 'wrong passphrase must not unlock')
vault.unlock(passphrase)
assert.equal(vault.get(a), secret)
assert.equal(vault.get(b), 'other-key')

// an entry cannot be moved to another server (bound to its origin)
const file = JSON.parse(fs.readFileSync(pFile, 'utf8'))
file.entries[new URL(b).origin] = file.entries[new URL(a).origin]
fs.writeFileSync(pFile, JSON.stringify(file))
vault = mk()
vault.unlock(passphrase)
assert.equal(vault.get(b), null, 'swapped entry is rejected')
assert.equal(vault.get(a), secret)

// forget removes only that server
vault.forget(a)
assert.equal(vault.has(a), false)
assert.equal(mk().has(a), false)

// forgotten passphrase: reset starts over, old keys are gone, a new passphrase can be chosen
vault = mk()
vault.reset()
assert.ok(!fs.existsSync(pFile) && !vault.isInitialized() && !vault.isUnlocked())
vault.unlock('another passphrase')
assert.equal(vault.get(b), null)

// a corrupted file does not crash
fs.writeFileSync(pFile, '{not json')
assert.equal(mk().has(a), false)

// mode changed (a keychain shows up): old passphrase entries are unreadable, asked again
fs.writeFileSync(pFile, JSON.stringify({version: 2, mode: 'passphrase', kdf: {}, entries: {[new URL(a).origin]: {}}}))
assert.equal(fresh(pFile, fake(true)).has(a), false)

fs.rmSync(dir, {recursive: true})
console.log('AbsVault checks OK')
