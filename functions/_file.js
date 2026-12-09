// 文件下载 / 文件名相关共享工具（上传端点与 /api/file 代理复用）

// 从对象 key 或 URL 路径取小写扩展名（不含点）
export function extOfKey(key = '') {
  const path = String(key || '').split('?')[0].split('#')[0]
  const m = /\.([a-z0-9]{1,8})$/i.exec(path)
  return m ? m[1].toLowerCase() : ''
}

// 若业务侧保存的文件名缺少扩展名，则用 R2 key 的扩展名补齐
// （历史凭证名可能是“付款凭证_1”这类标签，直接下载会没有后缀）
export function withExtIfMissing(filename, key = '') {
  const name = String(filename || '').trim()
  const ext = extOfKey(key)
  if (ext && !new RegExp(`\\.${ext}$`, 'i').test(name)) return `${name}.${ext}`
  return name
}

// RFC 5987 百分号编码（filename*=UTF-8''...）；encodeURIComponent 不转义 !'()*，这里补齐
export function encodeFilenameRFC5987(name) {
  return encodeURIComponent(String(name || ''))
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

// 旧浏览器 filename="..." 的 ASCII 兜底（非 ASCII 替换为下划线）
export function asciiFilenameFallback(name) {
  const cleaned = String(name || 'download')
    .replace(/[^\x20-\x7e]+/g, '_')
    .replace(/["\\]/g, '_')
    .replace(/[\r\n]+/g, '_')
    .trim()
  return (cleaned || 'download').slice(0, 150)
}

/**
 * 生成 Content-Disposition 响应头值
 * @param {string} filename 原始文件名（可含中文/空格）
 * @param {'inline'|'attachment'} [mode] inline=可预览则在标签页打开；attachment=强制下载
 */
export function contentDisposition(filename, mode = 'inline') {
  const safe = String(filename || 'download').replace(/[\r\n]+/g, ' ').slice(0, 200) || 'download'
  const disposition = mode === 'attachment' ? 'attachment' : 'inline'
  return `${disposition}; filename="${asciiFilenameFallback(safe)}"; filename*=UTF-8''${encodeFilenameRFC5987(safe)}`
}
