// Run: node src/App/Helpers/LocalFile.check.js
import assert from 'node:assert/strict'
import {localFileUrl} from './LocalFile.js'

// POSIX
assert.equal(localFileUrl('/home/me/.telmi/stories/a/cover.png'), 'file:///home/me/.telmi/stories/a/cover.png')
assert.equal(localFileUrl('/home/me/My Stories/é à.png'), 'file:///home/me/My%20Stories/%C3%A9%20%C3%A0.png')
assert.equal(localFileUrl('/tmp/a#b/c?d.png'), 'file:///tmp/a%23b/c%3Fd.png', '# and ? in a name must not start a fragment/query')
assert.equal(localFileUrl('/tmp/100%/x.png'), 'file:///tmp/100%25/x.png')

// Windows (drive letter, backslashes)
assert.equal(localFileUrl('C:\\Users\\Me\\My Stories\\cover.png'), 'file:///C:/Users/Me/My%20Stories/cover.png')
assert.equal(localFileUrl('c:/Users/x/a.png'), 'file:///c:/Users/x/a.png')

// cache suffixes are kept, not encoded
assert.equal(localFileUrl('/home/me/music/a b.png?t=171234'), 'file:///home/me/music/a%20b.png?t=171234')
assert.equal(localFileUrl('/x/y.mp3?nocache=5'), 'file:///x/y.mp3?nocache=5')
assert.equal(localFileUrl('C:\\x\\y.png?version=2'), 'file:///C:/x/y.png?version=2')

// everything else is returned untouched
for (const value of [
  'https://raw.githubusercontent.com/o/r/main/thumbnail.jpg',
  'http://localhost:3000/static/media/logo.svg',
  'file:///already/ok.png',
  'data:image/png;base64,AAAA',
  'blob:http://localhost:3000/uuid',
  'images/relative.png',
  '',
  undefined,
  null
]) {
  assert.equal(localFileUrl(value), value)
}

// the result is a valid URL that decodes back to the original path
const path = '/home/me/My Stories/é à #1.png'
assert.equal(decodeURIComponent(new URL(localFileUrl(path)).pathname), path)

console.log('LocalFile checks OK')
