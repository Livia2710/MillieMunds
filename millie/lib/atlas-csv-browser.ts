export async function decodeAtlasCsvFile(file: File) {
  const bytes = await file.arrayBuffer()
  const view = new Uint8Array(bytes)
  if (view[0] === 0xff && view[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes).replace(/^\uFEFF/, '')
  if (view[0] === 0xfe && view[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes).replace(/^\uFEFF/, '')
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '') }
  catch { return new TextDecoder('windows-1252').decode(bytes).replace(/^\uFEFF/, '') }
}
