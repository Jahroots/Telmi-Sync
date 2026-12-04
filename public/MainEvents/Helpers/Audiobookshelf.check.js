// Run: node public/MainEvents/Helpers/Audiobookshelf.check.js  (needs `yarn` once for xml2js)
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  absGetItems,
  absGetLibraries,
  absItemToStorePayload,
  parseSegment,
  stripSegment,
  stripToken
} from './Audiobookshelf.js'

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

// multi-file: sorted by index, one entry per file, token only in query, trailing slash handled
const p1 = absItemToStorePayload(multi, base, 'T K')
assert.equal(p1.audioList, true)
assert.deepEqual(p1.data.map((d) => d.title), ['Chap 1', 'Chap 2'])
assert.equal(p1.data[0].download, 'https://abs.example.com/api/items/li_1/file/a?token=T%20K')
assert.equal(p1.store.description.trim(), 'Un conte')
assert.ok(p1.data[0].updated_at < p1.data[1].updated_at)

// m4b: one entry per chapter, same file url, segment in fragment
const p2 = absItemToStorePayload(m4b, base, 'T')
assert.deepEqual(p2.data.map((d) => d.title), ['Un', 'Deux'])
assert.deepEqual(parseSegment(p2.data[1].download), {start: 60.5, end: 120})
assert.equal(stripSegment(p2.data[0].download), stripSegment(p2.data[1].download))
assert.equal(parseSegment(p1.data[0].download), null)

// token never leaks into text written to the pack
assert.equal(stripToken('https://x/api/items/i/cover?token=abc'), 'https://x/api/items/i/cover')
assert.equal(stripToken('https://x/a?token=abc&w=1'), 'https://x/a?w=1')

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
console.log('Audiobookshelf checks OK')
