// node --test gateway/
// Fake Audiobookshelf server + fake pack builder (StoreBuild needs ffmpeg and Piper: tested on the Pi).
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'fs'
import * as http from 'http'
import * as os from 'os'
import * as path from 'path'
import {createGateway} from './gateway.js'
import {generateDirNameStory} from '../public/MainEvents/Helpers/Stories.js'

const ABS_KEY = 'abs-secret-key', TOKEN = 'gateway-token'

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server))
})

const fakeAbs = () => {
  const state = {
    requests: [],
    filters: [],
    items: [
      {id: 'li_1', updatedAt: 100, media: {numAudioFiles: 2, tags: ['telmi'], metadata: {title: 'Book One'}}},
      {id: 'li_2', updatedAt: 5, media: {numAudioFiles: 1, tags: ['other'], metadata: {title: 'Not tagged'}}},
      {id: 'li_3', updatedAt: 7, media: {numAudioFiles: 0, tags: ['telmi'], metadata: {title: 'No audio'}}}
    ]
  }
  const json = (res, body) => {
    res.writeHead(200, {'Content-Type': 'application/json'})
    res.end(JSON.stringify(body))
  }
  const handler = (req, res) => {
    state.requests.push({url: req.url, auth: req.headers['authorization']})
    if (req.headers['authorization'] !== 'Bearer ' + ABS_KEY) {
      res.writeHead(401)
      return res.end()
    }
    const url = new URL(req.url, 'http://abs')
    if (url.pathname === '/api/libraries') {
      return json(res, {libraries: [{id: 'lib1', name: 'Books', mediaType: 'book'}, {id: 'pod', name: 'Podcasts', mediaType: 'podcast'}]})
    }
    if (url.pathname === '/api/libraries/lib1/items') {
      // like ABS: filter=tags.<base64> keeps the books with that exact tag; the minified list has no tags field
      const filter = url.searchParams.get('filter') || ''
      const wanted = filter.startsWith('tags.') ? Buffer.from(filter.slice(5), 'base64').toString('utf8') : null
      state.filters.push(filter)
      const strip = (i) => ({...i, media: {numAudioFiles: i.media.numAudioFiles, metadata: i.media.metadata}})
      return json(res, {results: state.items.filter((i) => wanted === null || i.media.tags.includes(wanted)).map(strip)})
    }
    if (url.pathname === '/api/items/li_1') {
      return json(res, {
        id: 'li_1',
        addedAt: 0,
        media: {
          metadata: {title: 'Book One', authorName: 'Author', description: '<p>Desc</p>'},
          audioFiles: [
            {index: 2, ino: '12', metadata: {filename: '02.mp3'}, metaTags: {tagTitle: 'Part 2'}},
            {index: 1, ino: '11', metadata: {filename: '01.mp3'}, metaTags: {}}
          ],
          chapters: []
        }
      })
    }
    if (url.pathname === '/api/items/li_1/cover') {
      res.writeHead(200, {'Content-Type': 'image/jpeg', 'Content-Length': 4})
      return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    }
    res.writeHead(404)
    res.end()
  }
  return {state, handler}
}

const setup = async ({failures = 0} = {}) => {
  const abs = fakeAbs()
  const absServer = await listen(abs.handler)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'telmi-gateway-'))
  const storiesPath = path.join(dir, 'stories')
  fs.mkdirSync(storiesPath)
  const builds = [], logs = []
  // writes a pack the way StoreBuild does: staging folder, then renamed to its final name
  const buildPack = async (audioList, stagingName) => {
    builds.push({audioList, stagingName})
    const staging = path.join(storiesPath, stagingName)
    fs.mkdirSync(path.join(staging, 'audios'), {recursive: true})
    fs.writeFileSync(path.join(staging, 'metadata.json'), JSON.stringify({title: audioList.title}))
    if (failures > 0) {
      failures--
      throw new Error('ffmpeg failed') // half-written staging folder left behind
    }
    fs.writeFileSync(path.join(staging, 'audios', 'a.mp3'), '0123456789')
    const final = path.join(storiesPath, generateDirNameStory(audioList.title, audioList.uuid, audioList.age, audioList.category))
    fs.rmSync(final, {recursive: true, force: true})
    fs.renameSync(staging, final)
  }
  const gateway = createGateway({
    absUrl: 'http://127.0.0.1:' + absServer.address().port,
    absKey: ABS_KEY,
    tag: 'telmi',
    token: TOKEN,
    storiesPath,
    statePath: path.join(dir, 'state.json'),
    coversPath: path.join(dir, 'covers'),
    buildPack,
    log: (message) => logs.push(message)
  })
  const gwServer = await listen(gateway.handler)
  const base = 'http://127.0.0.1:' + gwServer.address().port
  const get = (p, headers = {authorization: 'Bearer ' + TOKEN}) => fetch(base + p, {headers})
  const close = () => {
    absServer.close()
    gwServer.close()
    fs.rmSync(dir, {recursive: true, force: true})
  }
  return {abs, gateway, builds, logs, storiesPath, get, close}
}

test('builds only the tagged books that have audio, with a stable uuid', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    assert.equal(t.builds.length, 1)
    const {audioList, stagingName} = t.builds[0]
    assert.equal(stagingName, '.building-li_1')
    assert.equal(audioList.title, 'Book One')
    assert.equal(audioList.uuid, 'li_1')
    assert.equal(audioList.category, 'Author')
    assert.deepEqual(audioList.audio.map((a) => a.title), ['01', 'Part 2']) // ABS file order
    assert.ok(audioList.audio.every((a) => !a.download.includes(ABS_KEY)))
  } finally {
    t.close()
  }
})

test('says so when a tagged book has no audio file (an ebook)', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    assert.ok(t.logs.includes('ignored, tagged but no audio file: No audio'))
    assert.ok(t.logs.some((l) => l.startsWith('pass done: 1 book(s)')))
  } finally {
    t.close()
  }
})

test('asks Audiobookshelf to filter by tag (base64 filter, exact match)', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    // "telmi" encoded as in the URL that works against a real ABS: tags.dGVsbWk=
    assert.deepEqual(t.abs.state.filters, ['tags.dGVsbWk='])
    assert.ok(t.abs.state.requests.some((r) => r.url.endsWith('&filter=tags.dGVsbWk%3D')))
  } finally {
    t.close()
  }
})

test('the Audiobookshelf key only travels in the Authorization header', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    assert.ok(t.abs.state.requests.length > 0)
    assert.ok(t.abs.state.requests.every((r) => r.auth === 'Bearer ' + ABS_KEY && !r.url.includes(ABS_KEY)))
  } finally {
    t.close()
  }
})

test('API: health is open, everything else needs the token', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    assert.equal((await t.get('/health', {})).status, 200)
    assert.equal((await t.get('/packs', {})).status, 401)
    assert.equal((await t.get('/packs', {authorization: 'Bearer wrong'})).status, 401)
    const res = await t.get('/packs')
    assert.equal(res.status, 200)
    const [uuid, version, bytes, folder, title] = (await res.text()).trim().split('\t')
    assert.deepEqual([uuid, version, title], ['li_1', '100', 'Book One'])
    assert.equal(folder, generateDirNameStory('Book One', 'li_1', 0, 'Author'))
    assert.equal(Number(bytes), fs.readFileSync(path.join(t.storiesPath, folder, 'metadata.json')).length + 10)
  } finally {
    t.close()
  }
})

test('API: manifest and resumable file download', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    const manifest = (await (await t.get('/packs/li_1/manifest')).text()).trim().split('\n').map((l) => l.split('\t'))
    assert.deepEqual(manifest.map((m) => m[2]), ['audios/a.mp3', 'metadata.json'])
    const index = manifest.find((m) => m[2] === 'audios/a.mp3')[0]

    assert.equal(await (await t.get('/packs/li_1/files/' + index)).text(), '0123456789')
    const partial = await t.get('/packs/li_1/files/' + index, {authorization: 'Bearer ' + TOKEN, range: 'bytes=4-'})
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('content-range'), 'bytes 4-9/10')
    assert.equal(await partial.text(), '456789')
    const past = await t.get('/packs/li_1/files/' + index, {authorization: 'Bearer ' + TOKEN, range: 'bytes=10-'})
    assert.equal(past.status, 416)

    assert.equal((await t.get('/packs/li_1/files/99')).status, 404)
    assert.equal((await t.get('/packs/unknown/manifest')).status, 404)
    assert.equal((await t.get('/packs/..%2F..%2Fetc/manifest')).status, 404)
  } finally {
    t.close()
  }
})

test('rebuilds only when the book changes, and drops the pack when the tag is removed', async () => {
  const t = await setup()
  try {
    await t.gateway.syncOnce()
    await t.gateway.syncOnce()
    assert.equal(t.builds.length, 1)

    t.abs.state.items[0].updatedAt = 200
    await t.gateway.syncOnce()
    assert.equal(t.builds.length, 2)
    assert.equal((await (await t.get('/packs')).text()).split('\t')[1], '200')

    t.abs.state.items[0].media.tags = []
    await t.gateway.syncOnce()
    assert.equal(await (await t.get('/packs')).text(), '')
    assert.deepEqual(fs.readdirSync(t.storiesPath), [])
  } finally {
    t.close()
  }
})

test('a failed build leaves no staging folder and is retried on the next pass', async () => {
  const t = await setup({failures: 1})
  try {
    await t.gateway.syncOnce()
    assert.deepEqual(fs.readdirSync(t.storiesPath), [])
    assert.equal(await (await t.get('/packs')).text(), '')

    await t.gateway.syncOnce()
    assert.equal(t.builds.length, 2)
    assert.equal((await (await t.get('/packs')).text()).split('\t')[0], 'li_1')
  } finally {
    t.close()
  }
})
