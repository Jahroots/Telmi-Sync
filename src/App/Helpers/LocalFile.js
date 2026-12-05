// Local files (story covers, audio...) reach the renderer as plain disk paths. A plain path only loads when the page
// itself is a file:// page (packaged app). Under `yarn start` the page is http://localhost:3000, and '/home/me/a.png'
// is requested from the dev server instead. A file:// URL works in both cases.
// Only absolute paths (POSIX '/...' or a Windows drive 'C:\...') are converted: URLs and relative paths are returned
// as they are. A cache suffix (?t= ?time= ?version= ?nocache=) is kept at the end.
const
  cacheQueryRegExp = /\?(?:t|time|version|nocache)=[^?#]*$/,

  localFileUrl = (filePath) => {
    if (typeof filePath !== 'string') {
      return filePath
    }

    const
      query = (filePath.match(cacheQueryRegExp) || [''])[0],
      bare = filePath.slice(0, filePath.length - query.length).replaceAll('\\', '/')

    if (!bare.startsWith('/') && !/^[A-Za-z]:\//.test(bare)) {
      return filePath
    }

    const encoded = bare
      .split('/')
      .map((segment, i) => i === 0 && /^[A-Za-z]:$/.test(segment) ? segment : encodeURIComponent(segment))
      .join('/')

    return 'file://' + (encoded.startsWith('/') ? '' : '/') + encoded + query
  }

export {localFileUrl}
