// Run: node public/MainEvents/Helpers/Audiobookshelf.check.js  (needs `yarn` once for xml2js)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {
  absDownloadCover,
  absGetItems,
  absGetLibraries,
  absItemToStorePayload,
  absPayloadToAudioList,
  parseSegment,
  stripSegment
} from './Audiobookshelf.js'
import {downloadFile} from './Request.js'

const
  base = 'https://abs.example.com/',
  baseMeta = {title: 'Le Petit Prince', authorName: 'Saint-Exupéry', description: '<p>Un <b>conte</b></p>'},
  mp3 = (index, ino, tagTitle) => ({index, ino, metadata: {filename: 'f' + index + '.mp3'}, metaTags: {tagTitle}}),

  multi = {id: 'li_1', addedAt: 1000, media: {metadata: baseMeta, chapters: [], audioFiles: [mp3(2, 'b', 'Chap 2'), mp3(1, 'a', 'Chap 1')]}},
  m4b = {
    id: 'li_2', addedAt: 0,
    media: {
      metadata: baseMeta,
      audioFiles: [{index: 1, ino: 'z', metadata: {filename: 'book.m4b'}}],
      chapters: [{start: 0, end: 60.5, title: 'Un'}, {start: 60.5, end: 120, title: 'Deux'}]
    }
  }

// multi-file: sorted by index, one entry per file, trailing slash handled, no credential in any URL
const cover = 'file:///tmp/abs-covers/li_1.jpg'
const p1 = absItemToStorePayload(multi, base, cover)
assert.equal(p1.audioList, true)
assert.deepEqual(p1.data.map((d) => d.title), ['Chap 1', 'Chap 2'])
assert.equal(p1.data[0].download, 'https://abs.example.com/api/items/li_1/file/a')
assert.equal(p1.data[0].image, cover)
assert.equal(p1.store.description.trim(), 'Un conte')
assert.ok(p1.data[0].updated_at < p1.data[1].updated_at)

// m4b: one entry per chapter, same file url, segment in fragment
const p2 = absItemToStorePayload(m4b, base, cover)
assert.deepEqual(p2.data.map((d) => d.title), ['Un', 'Deux'])
assert.deepEqual(parseSegment(p2.data[1].download), {start: 60.5, end: 120})
assert.equal(stripSegment(p2.data[0].download), stripSegment(p2.data[1].download))
assert.equal(parseSegment(p1.data[0].download), null)

assert.ok(!/token/i.test(JSON.stringify([p1, p2])), 'no token anywhere in the payload')

// whole-book audio list (batch creation, no metadata form)
const list = absPayloadToAudioList(p1)
assert.equal(list.title, 'Le Petit Prince')
assert.equal(list.category, 'Saint-Exupéry')
assert.equal(list.question, '', 'no intro question')
assert.equal(list.age, 0)
assert.deepEqual([list.paginationImages, list.titleImages], [false, false])
assert.equal(list.image, cover)
assert.equal(list.cover, cover)
assert.deepEqual(list.audio.map((a) => a.title), ['Chap 1', 'Chap 2'], 'source order kept')
assert.ok(list.audio.every((a) => a.store === 'Le Petit Prince' && a.download.startsWith('https://abs.example.com/api/items/li_1/file/')))
assert.ok(!/token/i.test(JSON.stringify(list)))
const list2 = absPayloadToAudioList(p2)
assert.deepEqual(list2.audio.map((a) => a.title), ['Un', 'Deux'])
assert.ok(list2.audio.every((a) => parseSegment(a.download) !== null), 'm4b chapters keep their segment')

// client: Bearer header + response parsing against a fake ABS
const server = http.createServer((req, res) => {
  assert.equal(req.headers.authorization, 'Bearer TOK')
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/api/libraries') {
    return res.end(JSON.stringify({libraries: [{id: 'l1', name: 'Livres', mediaType: 'book'}, {id: 'l2', name: 'Pods', mediaType: 'podcast'}]}))
  }
  assert.ok(req.url.startsWith('/api/libraries/l1/items?'))
  res.end(JSON.stringify({
    results: [
      {id: 'a', media: {metadata: {title: 'A', authorName: 'X'}, numAudioFiles: 3, numChapters: 0, duration: 10}},
      {id: 'e', media: {metadata: {title: 'Ebook'}, numAudioFiles: 0}}
    ]
  }))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const url = 'http://127.0.0.1:' + server.address().port + '/'
assert.deepEqual(await absGetLibraries(url, 'TOK'), [{id: 'l1', name: 'Livres'}])
assert.deepEqual((await absGetItems(url, 'TOK', 'l1')).map((i) => i.id), ['a'])
server.close()

// downloads: Authorization header is sent to the server, but never forwarded to another origin on redirect
const seen = {}
const listen = (name, handler) => new Promise((resolve) => {
  const s = http.createServer((req, res) => {
    seen[name] = req.headers.authorization
    handler(req, res)
  })
  s.listen(0, '127.0.0.1', () => resolve(s))
})
const other = await listen('other', (req, res) => res.end('FINAL'))
const origin = await listen('origin', (req, res) => {
  if (req.url === '/redirect') {
    res.writeHead(302, {Location: 'http://127.0.0.1:' + other.address().port + '/file'})
    return res.end()
  }
  res.end('DIRECT')
})
const originUrl = 'http://127.0.0.1:' + origin.address().port
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-check-'))
const bearer = {'Authorization': 'Bearer TOK'}

await downloadFile(originUrl + '/file', path.join(dir, 'a'), () => {}, bearer)
assert.equal(seen.origin, 'Bearer TOK')
assert.equal(fs.readFileSync(path.join(dir, 'a'), 'utf8'), 'DIRECT')

await downloadFile(originUrl + '/redirect', path.join(dir, 'b'), () => {}, bearer)
assert.equal(seen.origin, 'Bearer TOK')
assert.equal(seen.other, undefined, 'Authorization must not follow a cross-origin redirect')
assert.equal(fs.readFileSync(path.join(dir, 'b'), 'utf8'), 'FINAL')

// cover: downloaded with the header, returned as a local file:// URL
const coverUrl = await absDownloadCover(originUrl, 'TOK', 'li_9', path.join(dir, 'li_9.jpg'))
assert.equal(coverUrl, 'file://' + path.join(dir, 'li_9.jpg'))
assert.equal(seen.origin, 'Bearer TOK')

// an existing cover is reused, not downloaded again (a queued pack build may still read it)
seen.origin = undefined
fs.writeFileSync(path.join(dir, 'li_9.jpg'), 'KEEP')
assert.equal(await absDownloadCover(originUrl, 'TOK', 'li_9', path.join(dir, 'li_9.jpg')), coverUrl)
assert.equal(seen.origin, undefined, 'no request for an existing cover')
assert.equal(fs.readFileSync(path.join(dir, 'li_9.jpg'), 'utf8'), 'KEEP')

// a failed download leaves no partial file behind
const failing = http.createServer((req, res) => {
  res.writeHead(500)
  res.end()
})
await new Promise((r) => failing.listen(0, '127.0.0.1', r))
await assert.rejects(absDownloadCover('http://127.0.0.1:' + failing.address().port, 'TOK', 'li_x', path.join(dir, 'li_x.jpg')))
assert.ok(!fs.existsSync(path.join(dir, 'li_x.jpg')))
failing.close()

origin.close()
other.close()
fs.rmSync(dir, {recursive: true})
console.log('Audiobookshelf checks OK')
