// Telmi gateway entry point: configuration from the environment, StoreBuild.js as the pack builder.
// Run with HOME pointing to a persistent folder: the packs go to $HOME/.telmi/stories (like Telmi Sync).
import * as fs from 'fs'
import * as http from 'http'
import * as os from 'os'
import * as path from 'path'
import {spawn} from 'child_process'
import {fileURLToPath} from 'url'
import {createGateway} from './gateway.js'
import {removeBuildingDirs} from '../public/MainEvents/Helpers/Stories.js'

const
  env = (name, fallback) => {
    const v = process.env[name] || fallback
    if (v === undefined) {
      console.error('missing environment variable ' + name)
      process.exit(1)
    }
    return v
  },

  appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
  absUrl = env('ABS_URL'),
  absKey = env('ABS_API_KEY'),
  token = env('GATEWAY_TOKEN'),
  tag = env('TELMI_TAG', 'telmi'),
  port = parseInt(env('PORT', '8080'), 10),
  intervalMinutes = parseInt(env('SYNC_INTERVAL_MINUTES', '15'), 10),

  telmiPath = path.join(os.homedir(), '.telmi'),
  storiesPath = path.join(telmiPath, 'stories'),
  storeBuild = path.join(appRoot, 'public', 'MainEvents', 'Processes', 'Store', 'StoreBuild.js'),

  log = (message) => console.log(new Date().toISOString() + ' ' + message),

  // StoreBuild looks for ffmpeg in $HOME/.telmi/bin: point it to the system one.
  linkFFmpeg = () => {
    const link = path.join(telmiPath, 'bin', 'ffmpeg')
    if (!fs.existsSync(link)) {
      fs.mkdirSync(path.dirname(link), {recursive: true})
      fs.symlinkSync(env('FFMPEG_PATH', '/usr/bin/ffmpeg'), link)
    }
  },

  // Runs StoreBuild.js like Telmi Sync's runProcess: progress and "success" on stdout, an error on stderr.
  // The Audiobookshelf key goes through the environment, never through argv (visible in ps).
  buildPack = (audioList, stagingName) => new Promise((resolve, reject) => {
    const jsonPath = path.join(telmiPath, 'tmp', 'gateway-build.json')
    fs.mkdirSync(path.dirname(jsonPath), {recursive: true})
    fs.writeFileSync(jsonPath, JSON.stringify(audioList))

    const child = spawn(
      process.execPath,
      [storeBuild, '[electron-apppath]' + appRoot, '[electron]' + jsonPath, '[electron]' + stagingName],
      {stdio: ['ignore', 'pipe', 'pipe'], env: {...process.env, ABS_TOKENS: JSON.stringify({[new URL(absUrl).origin]: absKey})}}
    )
    let out = '', error = null, done = false
    const finish = (err) => {
      if (done) {
        return
      }
      done = true
      child.kill()
      err ? reject(err) : resolve()
    }
    child.stdout.on('data', (d) => {
      out = (out + d.toString()).slice(-64)
      out.endsWith('success') && finish(null)
    })
    child.stderr.on('data', (d) => {
      error = (error || '') + d.toString()
      finish(new Error(error.trim()))
    })
    child.on('close', (code) => finish(new Error(error ? error.trim() : 'StoreBuild exited with code ' + code)))
  })

linkFFmpeg()
fs.mkdirSync(storiesPath, {recursive: true})
removeBuildingDirs(storiesPath) // leftovers of a build interrupted by a restart

const gateway = createGateway({
  absUrl,
  absKey,
  tag,
  token,
  storiesPath,
  statePath: path.join(telmiPath, 'gateway-state.json'),
  coversPath: path.join(telmiPath, 'tmp', 'gateway-covers'),
  buildPack,
  log
})

const sync = () => gateway.syncOnce().catch((e) => log('sync failed: ' + (e instanceof Error ? e.message : String(e))))

http.createServer(gateway.handler).listen(port, () => log('listening on ' + port + ', tag "' + tag + '", every ' + intervalMinutes + ' min'))
sync()
setInterval(sync, intervalMinutes * 60 * 1000)
