/**
 * 全站统一文件链接处理
 * ------------------------------------------------------------------
 * R2 对象 key 是随机名，直链下载会丢失中文原名。凡“点击打开/下载”的附件链接，
 * 用 fileHref(url, name) 包一层，改走同源 /api/file 代理，由响应头下发原始文件名。
 *
 * 约定：
 *   - 仅代理本站文件域名（files.mint4.cn）的绝对 http(s) 链接；
 *   - 外部链接、页面链接、相对路径原样返回（可安全用于任意 :href）；
 *   - 只改 <a href>，不要用它替换 <img src>/背景图（图片仍走 R2/CDN 直链，点击才经代理）；
 *   - opts.download=true 时强制 attachment 下载（默认 inline：图片/PDF 可预览，文档直接下载）。
 */
import { API_PREFIX } from '../composables/apiConfig.js'

const FILE_HOSTS = ['files.mint4.cn']

export function isProxiedFileUrl(url) {
  if (!url) return false
  let u
  try { u = new URL(String(url)) } catch { return false }
  return /^https?:$/.test(u.protocol) && FILE_HOSTS.includes(u.hostname.toLowerCase())
}

export function fileHref(url, name, opts = {}) {
  if (!url) return ''
  let u
  try { u = new URL(String(url)) } catch { return url } // 相对路径等：原样返回
  if (!/^https?:$/.test(u.protocol)) return url
  if (!FILE_HOSTS.includes(u.hostname.toLowerCase())) return url

  const q = new URLSearchParams()
  q.set('u', u.toString())
  if (name) q.set('n', String(name))
  if (opts.download) q.set('dl', '1')
  return `${API_PREFIX}/api/file?${q.toString()}`
}
