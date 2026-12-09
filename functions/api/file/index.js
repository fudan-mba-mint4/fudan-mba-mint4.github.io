// 统一文件预览 / 下载代理：GET /api/file?u=<R2 文件完整 URL>&n=<原始文件名>&dl=0|1
// ------------------------------------------------------------------
// 背景：R2 对象 key 是上传时生成的“时间戳-随机串.ext”，桶响应不带 Content-Disposition，
// 浏览器直链下载会保存成随机名（如 1796657938996-4zigav.xlsx），而不是业务库里的中文名。
// 本端点从 R2 读取对象并通过 Content-Disposition 动态下发原始文件名：
//   - 默认 inline：图片/PDF 可在新标签预览，Office 文档等浏览器无法内联的类型会直接下载并命名；
//   - dl=1：强制 attachment 下载。
// 对历史已上传对象同样生效（文件名由调用方通过 n 传入，通常来自单据的 attachment.name）。
//
// 安全：仅允许代理本站文件域名（env.R2_PUBLIC_DOMAIN，默认 files.mint4.cn），且只能读同一个
// R2 桶内对象，不接受任意外部 URL（防 SSRF / 开放代理）。桶内对象当前是“持不可猜链接即可读”
// 的能力 URL 模型，因此本端点不额外要求登录，以保证公开预算页未登录也能下载附件。
import { corsResponse, optionsResponse } from '../../_utils.js'
import { contentDisposition, extOfKey, withExtIfMissing } from '../../_file.js'

const CONTENT_TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp',
  tif: 'image/tiff', tiff: 'image/tiff', avif: 'image/avif',
  txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', zip: 'application/zip',
}

export async function onRequest(context) {
  const { request, env } = context
  if (request.method === 'OPTIONS') return optionsResponse()
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return corsResponse({ error: '不支持的请求方法' }, 405)
  }

  try {
    const reqUrl = new URL(request.url)
    const rawU = reqUrl.searchParams.get('u') || ''

    let target
    try { target = new URL(rawU) } catch {
      return corsResponse({ error: '缺少或非法的文件地址（参数 u）' }, 400)
    }

    const allowHost = String(env.R2_PUBLIC_DOMAIN || 'files.mint4.cn').toLowerCase()
    if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== allowHost) {
      return corsResponse({ error: '仅支持访问本站文件域名的文件' }, 400)
    }

    const key = decodeURIComponent(target.pathname.replace(/^\/+/, ''))
    if (!key || key.includes('\0') || key.split('/').includes('..')) {
      return corsResponse({ error: '非法的文件路径' }, 400)
    }
    if (!env.R2) return corsResponse({ error: '文件存储未配置' }, 500)

    const obj = await env.R2.get(key)
    if (!obj) return corsResponse({ error: '文件不存在或已被删除' }, 404)

    const wantDownload = reqUrl.searchParams.get('dl') === '1'
    const rawName = reqUrl.searchParams.get('n') || ''
    const filename = withExtIfMissing(rawName || key.split('/').pop() || 'download', key)
    const ext = extOfKey(key)
    const contentType = reqUrl.searchParams.get('ct')
      || obj.httpMetadata?.contentType
      || CONTENT_TYPES[ext]
      || 'application/octet-stream'

    const headers = new Headers()
    headers.set('Content-Type', contentType)
    headers.set('Content-Disposition', contentDisposition(filename, wantDownload ? 'attachment' : 'inline'))
    headers.set('Cache-Control', 'public, max-age=86400')
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('X-Content-Type-Options', 'nosniff')

    if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
    return new Response(obj.body, { status: 200, headers })
  } catch (err) {
    console.error('/api/file 代理错误:', err)
    return corsResponse({ error: '文件读取失败', detail: String(err && err.message || err) }, 500)
  }
}
