import * as fs from 'fs'
import {pathToFileURL} from 'node:url'
import {downloadFile, requestJson} from './Request.js'
import {stripHtmlTags} from './Strings.js'

// A chapter of a single-file audiobook is addressed as "<file url>#t=<start>,<end>" (seconds).
// The fragment is never sent over HTTP: StoreBuild downloads the file once and cuts it with ffmpeg.
const
  segmentRegExp = /#t=([0-9.]+),([0-9.]+)$/,

  stripSlash = (url) => url.trim().replace(/\/+$/, ''),

  parseSegment = (url) => {
    const match = typeof url === 'string' ? url.match(segmentRegExp) : null
    return match === null ? null : {start: parseFloat(match[1]), end: parseFloat(match[2])}
  },
  stripSegment = (url) => url.replace(segmentRegExp, ''),

  absRequest = (baseUrl, token, apiPath) => requestJson(
    stripSlash(baseUrl) + '/api' + apiPath,
    {'Authorization': 'Bearer ' + token}
  ),

  absGetLibraries = (baseUrl, token) => absRequest(baseUrl, token, '/libraries')
    .then((res) => res.libraries
      .filter((l) => l.mediaType === 'book')
      .map((l) => ({id: l.id, name: l.name}))
    ),

  absGetItems = (baseUrl, token, libraryId) => absRequest(
    baseUrl,
    token,
    '/libraries/' + encodeURIComponent(libraryId) + '/items?limit=0&minified=1&sort=media.metadata.title'
  )
    .then((res) => res.results
      .filter((i) => i.media.numAudioFiles > 0)
      .map((i) => ({
        id: i.id,
        title: i.media.metadata.title || '',
        author: i.media.metadata.authorName || '',
        tracks: i.media.numAudioFiles,
        chapters: i.media.numChapters || 0,
        duration: i.media.duration || 0
      }))
    ),

  absGetItem = (baseUrl, token, itemId) => absRequest(baseUrl, token, '/items/' + encodeURIComponent(itemId)),

  absCoverUrl = (baseUrl, itemId) => stripSlash(baseUrl) + '/api/items/' + itemId + '/cover',

  // The renderer cannot send an Authorization header from an <img>, and the key must not be in a URL:
  // download the cover here (Bearer) and hand a local file:// URL to the renderer.
  // An existing file is reused: a queued pack build may still read it (downloadFile would delete it first).
  absDownloadCover = (baseUrl, token, itemId, dstPath) => {
    if (fs.existsSync(dstPath)) {
      return Promise.resolve(pathToFileURL(dstPath).href)
    }
    return downloadFile(absCoverUrl(baseUrl, itemId), dstPath, () => {}, {'Authorization': 'Bearer ' + token})
      .then(() => pathToFileURL(dstPath).href)
      .catch((e) => {
        fs.rmSync(dstPath, {force: true}) // never keep a partial file: it would be reused
        throw e
      })
  },

  fileTitle = (audioFile) => {
    const tags = audioFile.metaTags || {}
    return tags.tagTitle || (audioFile.metadata.filename || '').replace(/\.[^.]+$/, '')
  },

  // ABS library item (GET /api/items/:id) -> same payload as an RSS feed in `store-remote-get`.
  // No credential in any URL: audio files are downloaded with an Authorization header (see StoreBuild).
  absItemToStorePayload = (item, baseUrl, cover) => {
    const
      base = stripSlash(baseUrl),
      meta = item.media.metadata,
      files = [...item.media.audioFiles].sort((a, b) => a.index - b.index),
      chapters = item.media.chapters || [],
      author = meta.authorName || '',
      fileUrl = (f) => base + '/api/items/' + item.id + '/file/' + f.ino,

      // one file + several chapters (m4b) -> one entry per chapter, otherwise one entry per file
      parts = files.length === 1 && chapters.length > 1 ?
        chapters.map((c) => ({
          title: c.title,
          download: fileUrl(files[0]) + '#t=' + Number(c.start).toFixed(3) + ',' + Number(c.end).toFixed(3)
        })) :
        files.map((f) => ({title: fileTitle(f), download: fileUrl(f)}))

    return {
      audioList: true,
      store: {
        title: meta.title || 'Unknow title',
        copyright: author,
        description: stripHtmlTags(meta.description || ''),
        cover
      },
      banner: {
        image: cover,
        background: '#2e144b',
        link: base + '/item/' + item.id
      },
      data: parts.map((p, k) => {
        // increasing dates keep "sort by date" in listening order
        const date = new Date((item.addedAt || 0) + k * 1000).toISOString()
        return {
          title: p.title,
          age: 0,
          category: '',
          description: '',
          image: cover,
          download: p.download,
          download_count: 0,
          author,
          voice: author,
          designer: author,
          publisher: meta.publisher || author,
          license: author,
          awards: [],
          created_at: date,
          updated_at: date,
          uuid: '',
          version: 0
        }
      })
    }
  }

// Whole-book audio list for StoreBuild, without the metadata form (title = book title, category = author,
// age 0, cover from Audiobookshelf, no intro question, all chapters in Audiobookshelf order).
const absPayloadToAudioList = (payload) => ({
  title: payload.store.title,
  question: '',
  category: payload.store.copyright,
  age: 0,
  description: payload.store.description,
  paginationImages: false,
  titleImages: false,
  image: payload.store.cover,
  cover: payload.store.cover,
  audio: payload.data.map((d) => ({...d, store: payload.store.title}))
})

export {
  parseSegment,
  stripSegment,
  absGetLibraries,
  absGetItems,
  absGetItem,
  absCoverUrl,
  absDownloadCover,
  absItemToStorePayload,
  absPayloadToAudioList
}
