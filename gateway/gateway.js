// Telmi gateway: builds Telmi packs for the Audiobookshelf books that carry a tag, and serves them to the
// TelmiSync Onion app on the Miyoo. The Audiobookshelf key never leaves this process: the Miyoo only holds
// the gateway token.
import * as fs from 'fs'
import * as path from 'path'
import * as crypto from 'crypto'
import {
  absCoverUrl,
  absDownloadCover,
  absGetItem,
  absGetLibraries,
  absItemToStorePayload,
  absPayloadToAudioList
} from '../public/MainEvents/Helpers/Audiobookshelf.js'
import {requestJson} from '../public/MainEvents/Helpers/Request.js'
import {BUILDING_PREFIX, generateDirNameStory} from '../public/MainEvents/Helpers/Stories.js'

const
  stripSlash = (url) => url.trim().replace(/\/+$/, ''),
  safeId = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, ''),
  // the TSV answers are read line by line by a shell script on the Miyoo
  tsvField = (v) => String(v).replace(/[\t\r\n]+/g, ' '),

  rmDir = (dirPath) => fs.rmSync(dirPath, {recursive: true, force: true}),

  listFiles = (dirPath, base = dirPath) => fs.readdirSync(dirPath, {withFileTypes: true})
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((e) => {
      const p = path.join(dirPath, e.name)
      return e.isDirectory() ? listFiles(p, base) : [{rel: path.relative(base, p).split(path.sep).join('/'), path: p, size: fs.statSync(p).size}]
    }),

  // Books of every book library that carry the tag and have audio files. Audiobookshelf does the filtering:
  // filter=tags.<base64 of the tag> (the minified list does not carry the tags). The match is exact, case included.
  absTaggedItems = async (absUrl, absKey, tag, onSkip = () => {}) => {
    const
      auth = {'Authorization': 'Bearer ' + absKey},
      filter = encodeURIComponent('tags.' + Buffer.from(tag, 'utf8').toString('base64')),
      items = []
    for (const library of await absGetLibraries(absUrl, absKey)) {
      const res = await requestJson(
        stripSlash(absUrl) + '/api/libraries/' + encodeURIComponent(library.id) + '/items?limit=0&minified=1&filter=' + filter,
        auth
      )
      for (const i of res.results) {
        if (i.media.numAudioFiles > 0) {
          items.push({id: i.id, updatedAt: i.updatedAt || 0})
        } else {
          onSkip(i.media.metadata.title || i.id) // an ebook, for instance
        }
      }
    }
    return items
  },

  // Same as loadAbsBookPayload (Helpers/AbsBook.js), which cannot be imported here: it pulls Electron in.
  // The uuid is the book id, so a rebuilt pack keeps its folder name (and the Miyoo its saved position).
  absAudioList = async (absUrl, absKey, itemId, coversPath) => {
    const
      item = await absGetItem(absUrl, absKey, itemId),
      coverPath = path.join(coversPath, safeId(item.id) + '.jpg')
    fs.mkdirSync(coversPath, {recursive: true})
    fs.rmSync(coverPath, {force: true}) // absDownloadCover reuses an existing file: refresh it on each build
    const cover = await absDownloadCover(absUrl, absKey, item.id, coverPath).catch(() => absCoverUrl(absUrl, item.id))
    return {...absPayloadToAudioList(absItemToStorePayload(item, absUrl, cover)), uuid: safeId(item.id)}
  },

  sameToken = (a, b) => crypto.timingSafeEqual(
    crypto.createHash('sha256').update(a).digest(),
    crypto.createHash('sha256').update(b).digest()
  )

// absUrl, absKey, tag: Audiobookshelf access. storiesPath: where buildPack writes the packs.
// buildPack(audioList, stagingName): builds one pack in <storiesPath>/<stagingName>, then renames it to
// generateDirNameStory(...) (StoreBuild.js does exactly this).
function createGateway({absUrl, absKey, tag, token, storiesPath, statePath, coversPath, buildPack, log = () => {}}) {
  let
    state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {items: {}},
    running = false

  const
    saveState = () => {
      fs.writeFileSync(statePath + '.tmp', JSON.stringify(state))
      fs.renameSync(statePath + '.tmp', statePath)
    },

    packs = () => Object.entries(state.items)
      .filter(([, s]) => fs.existsSync(path.join(storiesPath, s.dir)))
      .map(([id, s]) => ({uuid: safeId(id), version: s.updatedAt, dir: s.dir, title: s.title})),

    syncOnce = async () => {
      if (running) {
        return
      }
      running = true
      try {
        const
          items = await absTaggedItems(absUrl, absKey, tag, (title) => log('ignored, tagged but no audio file: ' + title)),
          wanted = new Set(items.map((i) => i.id))

        // tag removed: the pack leaves the gateway (the Miyoo keeps an installed story)
        for (const [id, s] of Object.entries(state.items)) {
          if (!wanted.has(id)) {
            rmDir(path.join(storiesPath, s.dir))
            delete state.items[id]
            saveState()
            log('removed: ' + s.title)
          }
        }

        for (const item of items) {
          const known = state.items[item.id]
          if (known && known.updatedAt === item.updatedAt && fs.existsSync(path.join(storiesPath, known.dir))) {
            continue
          }
          try {
            const
              audioList = await absAudioList(absUrl, absKey, item.id, coversPath),
              dir = generateDirNameStory(audioList.title, audioList.uuid, audioList.age, audioList.category)
            log('building: ' + audioList.title)
            await buildPack(audioList, BUILDING_PREFIX + safeId(item.id))
            if (known && known.dir !== dir) {
              rmDir(path.join(storiesPath, known.dir)) // title or author changed: the folder name did too
            }
            state.items[item.id] = {updatedAt: item.updatedAt, dir, title: audioList.title}
            saveState()
            log('ready: ' + audioList.title)
          } catch (e) {
            rmDir(path.join(storiesPath, BUILDING_PREFIX + safeId(item.id)))
            // ponytail: a failing book is retried on every pass; add a back-off if it gets noisy
            log('build failed for ' + item.id + ': ' + (e instanceof Error ? e.message : String(e)))
          }
        }
        log('pass done: ' + items.length + ' book(s) tagged "' + tag + '", ' + packs().length + ' pack(s) ready')
      } finally {
        running = false
      }
    },

    send = (res, status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, {'Content-Type': type})
      res.end(body)
    },

    // GET /health                       -> ok (no token, to test reachability)
    // GET /packs                        -> one line per pack: uuid \t version \t bytes \t folder \t title
    // GET /packs/<uuid>/manifest        -> one line per file: index \t bytes \t relative path
    // GET /packs/<uuid>/files/<index>   -> the file (Range: bytes=N- supported, for resumed downloads)
    handler = (req, res) => {
      const url = new URL(req.url, 'http://gateway')
      if (req.method !== 'GET') {
        return send(res, 405, 'method not allowed\n')
      }
      if (url.pathname === '/health') {
        return send(res, 200, 'ok\n')
      }
      if (!sameToken(req.headers['authorization'] || '', 'Bearer ' + token)) {
        return send(res, 401, 'unauthorized\n')
      }
      if (url.pathname === '/packs') {
        return send(res, 200, packs().map((p) => {
          const bytes = listFiles(path.join(storiesPath, p.dir)).reduce((acc, f) => acc + f.size, 0)
          return [p.uuid, p.version, bytes, p.dir, p.title].map(tsvField).join('\t') + '\n'
        }).join(''), 'text/tab-separated-values; charset=utf-8')
      }

      const match = url.pathname.match(/^\/packs\/([A-Za-z0-9_-]+)\/(manifest|files\/([0-9]+))$/)
      const pack = match && packs().find((p) => p.uuid === match[1])
      if (!pack) {
        return send(res, 404, 'not found\n')
      }
      const files = listFiles(path.join(storiesPath, pack.dir))

      if (match[2] === 'manifest') {
        return send(res, 200, files.map((f, k) => [k, f.size, f.rel].map(tsvField).join('\t') + '\n').join(''),
          'text/tab-separated-values; charset=utf-8')
      }

      const file = files[parseInt(match[3], 10)]
      if (!file) {
        return send(res, 404, 'not found\n')
      }
      const range = (req.headers['range'] || '').match(/^bytes=([0-9]+)-$/)
      const start = range ? parseInt(range[1], 10) : 0
      if (start > 0 && start >= file.size) {
        res.writeHead(416, {'Content-Range': 'bytes */' + file.size})
        return res.end()
      }
      res.writeHead(start > 0 ? 206 : 200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': file.size - start,
        ...(start > 0 ? {'Content-Range': 'bytes ' + start + '-' + (file.size - 1) + '/' + file.size} : {})
      })
      fs.createReadStream(file.path, {start}).pipe(res)
    }

  return {syncOnce, handler, packs}
}

export {createGateway, absTaggedItems, safeId}
