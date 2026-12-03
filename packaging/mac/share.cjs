// Asks the running server to share a file by its path: node share.cjs <origin> <path>
const [origin, path] = process.argv.slice(2)
fetch(origin + '/share', {method:'POST', headers:{Origin:origin, 'X-File-Path':encodeURIComponent(path)}})
  .then(response => {
    if (response.ok) return
    console.error(response.status === 409 ? 'Another operation is in progress. Try again in a moment.'
      : 'Could not share this item. Drop a single file, not a folder.')
    process.exitCode = 1
  })
  .catch(() => {
    console.error('The server is not responding.')
    process.exitCode = 1
  })
