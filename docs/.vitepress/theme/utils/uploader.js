/**
 * 全站统一文件上传核心
 * ------------------------------------------------------------------
 * 一套实现适配两个后端接口：
 *   - user ：POST /api/upload       全体登录同学，key 受前缀白名单约束
 *            （wishes/ receipts/<user>/ proofs/<user>/ budgets/）
 *   - admin：POST /api/admin/upload 班委，key/类型不做前缀限制（可传 module/note/log）
 *
 * 统一能力：
 *   - 选文件即校验扩展名 / 大小（前端防呆，后端仍有兜底校验）
 *   - 可选图片压缩（各业务沿用原有压缩参数）
 *   - XHR 上传进度回调（fetch 无法获取上传进度）
 *   - 超时 + 有限重试（仅网络错误 / 网关可重试状态码；4xx 业务错误不重试）
 *   - 中文错误信息；成功统一返回 { url, key, name, size, type }
 *
 * 注意：文件先上传到 R2 拿到 url，并不代表已关联到业务单据；调用方必须在
 * 提交表单时把返回结果写入 payload，并在「上传中 / 失败」时阻止或二次确认提交，
 * 避免出现“文件已传但单据附件为空”的孤儿文件。
 */
import { reactive, computed } from 'vue'
import { API_PREFIX } from '../composables/apiConfig.js'
import { useAuth } from '../composables/useAuth.js'

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

const IMG_EXTS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'bmp', 'tif', 'tiff', 'avif']
const BUDGET_DOC_EXTS = ['pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx']

// 常见扩展名 -> MIME（部分浏览器对 doc/xls 等给出空 type 或 octet-stream，导致后端校验失败）
const MIME_BY_EXT = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif',
  tif: 'image/tiff', tiff: 'image/tiff', avif: 'image/avif',
}

// kind 预设：endpoint / key 前缀 / 是否带用户名子目录 / 允许扩展名 / 压缩策略
const KIND_PRESETS = {
  wish: {
    endpoint: 'user', prefix: 'wishes', keyScope: null, exts: IMG_EXTS,
    // 许愿池历史行为：统一压到最长边 1600、JPEG 0.85（gif 也转静态图，保持现状）
    compress: { maxEdge: 1600, quality: 0.85, skipGif: false },
  },
  budget: {
    endpoint: 'user', prefix: 'budgets', keyScope: null, exts: [...BUDGET_DOC_EXTS, ...IMG_EXTS],
    // 预算附件：>1MB 的图片才压缩，最长边 1920、JPEG 0.82；gif 保留动图
    compress: { maxEdge: 1920, quality: 0.82, onlyIfLargerThan: 1024 * 1024, skipGif: true },
  },
  receipt: {
    endpoint: 'user', prefix: 'receipts', keyScope: 'user', exts: ['pdf', ...IMG_EXTS],
    // 报销付款/发票凭证：图片统一压到 2000、JPEG 0.85；PDF / gif 原样
    compress: { maxEdge: 2000, quality: 0.85, skipGif: true },
  },
  proof: {
    endpoint: 'user', prefix: 'proofs', keyScope: 'user', exts: ['pdf', ...IMG_EXTS],
    // 薄荷币申报证明历史参数：最长边 1600、JPEG 0.82
    compress: { maxEdge: 1600, quality: 0.82, skipGif: false },
  },
  admin: {
    endpoint: 'admin', prefix: 'uploads', keyScope: null, exts: null,
    // 班委课件/相册等：历史上原样直传，不做压缩（避免透明度/清晰度/文档被误处理）
    compress: false,
  },
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 545])

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}
function backoffMs(attempt) {
  const base = 400 * Math.pow(1.7, attempt)
  return Math.round(base * (1 + (Math.random() * 0.5 - 0.25)))
}
function randomTag() {
  return Math.random().toString(36).slice(2, 8)
}
export function extFromFileName(name) {
  const m = /\.([a-zA-Z0-9]+)$/.exec(name || '')
  return m ? m[1].toLowerCase() : 'bin'
}
function safeUser(username) {
  return String(username || 'guest').replace(/[^\w-]/g, '_')
}

/**
 * 图片压缩为 JPEG；非图片 / 不满足阈值 / 压缩失败时回退原文件（由后端校验兜底）
 */
function compressImage(file, opts) {
  const { maxEdge = 1920, quality = 0.82, onlyIfLargerThan = 0, skipGif = true } = opts || {}
  if (!/^image\//.test(file.type || '')) return Promise.resolve(file)
  if (skipGif && /gif/i.test(file.type || '')) return Promise.resolve(file)
  if (onlyIfLargerThan && file.size <= onlyIfLargerThan) return Promise.resolve(file)
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    const reader = new FileReader()
    reader.onload = (e) => { img.src = e.target.result }
    img.onload = () => {
      let { width, height } = img
      const scale = Math.min(1, maxEdge / Math.max(width, height))
      width = Math.max(1, Math.round(width * scale))
      height = Math.max(1, Math.round(height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, width, height) // 透明 PNG 转 JPEG 前补白底，避免发黑
      ctx.drawImage(img, 0, 0, width, height)
      URL.revokeObjectURL(url)
      canvas.toBlob((blob) => {
        if (blob) resolve(new File([blob], String(file.name || 'image').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }))
        else resolve(file)
      }, 'image/jpeg', quality)
    }
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file) }
    reader.onerror = () => { URL.revokeObjectURL(url); resolve(file) }
    reader.readAsDataURL(file)
  })
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const s = String(reader.result || '')
      resolve(s.includes(',') ? s.slice(s.indexOf(',') + 1) : s)
    }
    reader.onerror = () => reject(new Error('文件读取失败，请重试'))
    reader.readAsDataURL(file)
  })
}

function validateFile(file, exts, maxBytes) {
  if (!file) throw new Error('未选择文件')
  if (file.size > maxBytes) {
    throw new Error(`文件过大（单个不超过 ${Math.round(maxBytes / 1048576)}MB），请压缩或拆分后再传`)
  }
  if (exts && exts.length) {
    const ext = extFromFileName(file.name)
    if (!exts.includes(ext)) {
      throw new Error(`不支持的文件类型 .${ext}，仅支持：${exts.map(e => e.toUpperCase()).join(' / ')}`)
    }
  }
}

function buildKey(kind, file, { key, prefix, username }) {
  if (key) return key // 调用方完全指定（班委业务 key / 历史命名）
  const preset = KIND_PRESETS[kind] || KIND_PRESETS.admin
  const pfx = prefix || preset.prefix
  const ext = extFromFileName(file.name)
  const base = `${Date.now()}-${randomTag()}.${ext}`
  if (preset.keyScope === 'user') return `${pfx}/${safeUser(username)}/${base}`
  return `${pfx}/${base}`
}

function resolveEndpoint(endpoint, kind) {
  const ep = endpoint || (KIND_PRESETS[kind] || KIND_PRESETS.admin).endpoint
  if (ep === 'admin') return `${API_PREFIX}/api/admin/upload`
  if (ep === 'user') return `${API_PREFIX}/api/upload`
  return `${API_PREFIX}${ep}` // 允许直接传 '/xxx/upload' 路径
}

// 单次 XHR 发送（带上传进度 / 超时 / 取消）
function xhrPost(url, body, { token, timeoutMs, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.setRequestHeader('Content-Type', 'application/json')
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.timeout = timeoutMs
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)), { loaded: e.loaded, total: e.total })
      }
    }
    xhr.onload = () => {
      let json = null
      try { json = JSON.parse(xhr.responseText) } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ json: json || {} })
        return
      }
      const err = new Error((json && json.error) || `上传失败（HTTP ${xhr.status}）`)
      err.status = xhr.status
      err.retriable = RETRYABLE_STATUS.has(xhr.status)
      reject(err)
    }
    xhr.onerror = () => {
      const err = new Error('网络异常，文件上传失败，请检查网络后重试')
      err.retriable = true
      reject(err)
    }
    xhr.ontimeout = () => {
      const err = new Error('上传超时（文件较大或网络较慢），请重试或更换网络')
      err.retriable = true
      reject(err)
    }
    xhr.onabort = () => {
      const err = new Error('已取消上传')
      err.aborted = true
      reject(err)
    }
    if (signal) {
      if (signal.aborted) xhr.abort()
      else signal.addEventListener('abort', () => xhr.abort(), { once: true })
    }
    xhr.send(body)
  })
}

/**
 * 上传单个文件
 * @param {File} file
 * @param {object} [opts]
 * @param {'wish'|'budget'|'receipt'|'proof'|'admin'} [opts.kind='budget'] 业务类型（决定接口/前缀/校验/压缩）
 * @param {'user'|'admin'|string} [opts.endpoint] 覆盖接口
 * @param {string} [opts.token] 登录 token（缺省取 useAuth().getToken()）
 * @param {string} [opts.username] 用户名（receipts/proofs 子目录）
 * @param {string} [opts.key] 完全自定义 R2 key（班委业务命名）
 * @param {string} [opts.prefix] 覆盖 key 前缀
 * @param {string[]} [opts.exts] 覆盖允许扩展名
 * @param {number} [opts.maxBytes=20MB]
 * @param {false|object} [opts.compress] 覆盖压缩策略；false 不压缩
 * @param {object} [opts.extraBody] 附加 JSON 字段（班委 module/note/log 等）
 * @param {(percent:number, info:{loaded:number,total:number})=>void} [opts.onProgress]
 * @param {number} [opts.timeoutMs=120000]
 * @param {number} [opts.retries=2]
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<{url:string,key:string,name:string,size:number,type:string}>}
 */
export async function uploadFile(file, opts = {}) {
  const {
    kind = 'budget', token, username, key, prefix, endpoint, exts, maxBytes = MAX_UPLOAD_BYTES,
    compress: compressOpt, extraBody, onProgress, timeoutMs = 120000, retries = 2, signal,
  } = opts

  const preset = KIND_PRESETS[kind] || KIND_PRESETS.admin
  const compress = compressOpt === undefined ? preset.compress : compressOpt

  // 1) 压缩（文档/非图片自动跳过）
  const prepared = compress ? await compressImage(file, compress) : file

  // 2) 校验（压缩后体积/扩展名）
  validateFile(prepared, exts || preset.exts, maxBytes)

  // 3) 组装 key / body
  const finalKey = buildKey(kind, prepared, { key, prefix, username })
  const ext = extFromFileName(prepared.name)
  const contentType = (prepared.type && prepared.type !== 'application/octet-stream')
    ? prepared.type
    : (MIME_BY_EXT[ext] || prepared.type || 'application/octet-stream')
  const dataBase64 = await fileToBase64(prepared)
  // name 为（压缩后的）原始文件名，供后端写入 Content-Disposition，让 R2 裸链下载也保留中文名
  const body = JSON.stringify({ key: finalKey, contentType, name: prepared.name, dataBase64, ...(extraBody || {}) })
  const url = resolveEndpoint(endpoint, kind)
  const auth = token || (typeof useAuth === 'function' ? (useAuth().getToken?.() || '') : '')

  // 4) 发送（有限重试；4xx 业务错误 / 取消不重试）
  let lastErr = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw new Error('已取消上传')
    try {
      const { json } = await xhrPost(url, body, { token: auth, timeoutMs, onProgress, signal })
      if (!json || !json.url) {
        const err = new Error('上传成功但服务器未返回文件地址，请重试')
        err.retriable = false
        throw err
      }
      return {
        url: json.url,
        key: json.key || finalKey,
        name: file.name,
        size: prepared.size,
        type: contentType,
      }
    } catch (err) {
      lastErr = err
      if (err.aborted || signal?.aborted) throw err
      if (!err.retriable || attempt === retries) break
      await sleep(backoffMs(attempt))
    }
  }
  throw lastErr || new Error('上传失败，请重试')
}

/**
 * 顺序批量上传（避免并发压缩/上传占用过多内存）
 * @param {FileList|File[]} files
 * @param {object} [opts] 同 uploadFile；onProgress 额外收到 fileIndex/fileCount/fileName
 * @returns {Promise<Array<{url,key,name,size,type}>>}
 */
export async function uploadFiles(files, opts = {}) {
  const list = Array.from(files || [])
  const out = []
  for (let i = 0; i < list.length; i++) {
    const result = await uploadFile(list[i], {
      ...opts,
      onProgress: (percent, info) => {
        opts.onProgress?.(percent, {
          ...info, fileIndex: i, fileCount: list.length, fileName: list[i].name,
        })
      },
    })
    out.push(result)
  }
  return out
}

/**
 * 表单型单文件上传状态机：status = idle | uploading | success | error
 * 用法：
 *   const att = useUploadTask({ kind:'budget', token })
 *   const r = await att.start(file)   // 成功返回结果；失败抛错且 state.error
 *   模板绑定 att.state.progress / msg；提交前用 att.uploading / att.state.status
 */
export function useUploadTask(defaults = {}) {
  const state = reactive({
    status: 'idle', progress: 0, msg: '', fileName: '', result: null,
  })
  let lastFile = null
  let lastOverrides = null

  async function start(file, overrides = {}) {
    lastFile = file
    lastOverrides = overrides
    state.status = 'uploading'
    state.progress = 0
    state.msg = ''
    state.fileName = file?.name || ''
    state.result = null
    try {
      const result = await uploadFile(file, {
        ...defaults,
        ...overrides,
        onProgress: (pct, info) => {
          state.progress = pct
          overrides.onProgress?.(pct, info)
        },
      })
      state.result = result
      state.progress = 100
      state.status = 'success'
      return result
    } catch (err) {
      state.status = 'error'
      state.msg = err?.message || '上传失败，请重试'
      throw err
    }
  }

  function reset() {
    state.status = 'idle'
    state.progress = 0
    state.msg = ''
    state.fileName = ''
    state.result = null
    lastFile = null
    lastOverrides = null
  }

  function retry() {
    if (!lastFile) return Promise.resolve(null)
    return start(lastFile, lastOverrides || {})
  }

  const uploading = computed(() => state.status === 'uploading')
  const failed = computed(() => state.status === 'error')

  return { state, uploading, failed, start, reset, retry }
}
